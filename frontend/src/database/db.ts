import * as SQLite from 'expo-sqlite';
import type { SyncCategory, SyncTransaction } from '../services/syncService';

export const db = SQLite.openDatabaseSync('expense_tracker.db');

export interface BudgetCategoryItem {
  category_id: number;
  name: string;
  icon: string;
  limit_amount: number;
  spent_amount: number;
}

export interface SavingsGoalItem {
  id: number;
  title: string;
  target_amount: number;
  current_amount: number;
  deadline: string | null;
}

export const initDatabase = () => {
  try {
    db.execSync(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT CHECK(type IN ('INCOME', 'EXPENSE')) NOT NULL,
        icon TEXT,
        sync_status INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_id INTEGER NOT NULL,
        amount REAL NOT NULL,
        type TEXT CHECK(type IN ('INCOME', 'EXPENSE')) NOT NULL,
        note TEXT,
        transaction_date TEXT NOT NULL,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        sync_status INTEGER DEFAULT 0,
        FOREIGN KEY (category_id) REFERENCES categories (id)
      );

      CREATE TABLE IF NOT EXISTS budgets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_id INTEGER NOT NULL,
        limit_amount REAL NOT NULL,
        month_year TEXT NOT NULL,
        sync_status INTEGER DEFAULT 0,
        FOREIGN KEY (category_id) REFERENCES categories (id)
      );

      CREATE TABLE IF NOT EXISTS savings_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        target_amount REAL NOT NULL,
        current_amount REAL DEFAULT 0,
        deadline TEXT,
        sync_status INTEGER DEFAULT 0
      );
    `);

    const result = db.getFirstSync<{ count: number }>('SELECT COUNT(*) as count FROM categories');
    if (result?.count === 0) {
      db.execSync(`
        INSERT INTO categories (name, type, icon) VALUES
        ('Ăn uống', 'EXPENSE', 'fast-food'),
        ('Di chuyển', 'EXPENSE', 'car'),
        ('Mua sắm', 'EXPENSE', 'cart'),
        ('Hóa đơn', 'EXPENSE', 'receipt'),
        ('Lương', 'INCOME', 'cash'),
        ('Thưởng', 'INCOME', 'gift');
      `);
    }
  } catch (error) {
    console.error('Lỗi khởi tạo SQLite:', error);
  }
};

// Tự động kế thừa hạn mức gần nhất (<= tháng đang xem), chỉ tính chi tiêu trong tháng đang xem
export const getMonthlyBudgets = (monthYear: string): BudgetCategoryItem[] => {
  return db.getAllSync<BudgetCategoryItem>(
    `
    SELECT
      c.id as category_id,
      c.name as name,
      COALESCE(c.icon, 'pricetag') as icon,
      COALESCE((
        SELECT b.limit_amount
        FROM budgets b
        WHERE b.category_id = c.id AND b.month_year <= ?
        ORDER BY b.month_year DESC, b.id DESC
        LIMIT 1
      ), 0) as limit_amount,
      COALESCE((
        SELECT SUM(t.amount)
        FROM transactions t
        WHERE t.category_id = c.id
          AND t.type = 'EXPENSE'
          AND t.transaction_date LIKE ?
      ), 0) as spent_amount
    FROM categories c
    WHERE c.type = 'EXPENSE'
      AND COALESCE((
        SELECT b.limit_amount
        FROM budgets b
        WHERE b.category_id = c.id AND b.month_year <= ?
        ORDER BY b.month_year DESC, b.id DESC
        LIMIT 1
      ), 0) > 0
    ORDER BY c.id DESC
    `,
    [monthYear, `${monthYear}%`, monthYear]
  );
};

// Tạo mới hoặc cập nhật hạn mức từ tháng đang chọn trở đi (nhập 0 để tắt từ tháng này)
export const upsertBudgetLimit = (
  categoryId: number,
  monthYear: string,
  limitAmount: number
) => {
  const safeLimit = limitAmount > 0 ? limitAmount : 0;
  const existing = db.getFirstSync<{ id: number }>(
    'SELECT id FROM budgets WHERE category_id = ? AND month_year = ? LIMIT 1',
    [categoryId, monthYear]
  );

  if (existing) {
    db.runSync(
      'UPDATE budgets SET limit_amount = ?, sync_status = 0 WHERE id = ?',
      [safeLimit, existing.id]
    );
  } else {
    db.runSync(
      'INSERT INTO budgets (category_id, limit_amount, month_year, sync_status) VALUES (?, ?, ?, 0)',
      [categoryId, safeLimit, monthYear]
    );
  }
};

// Xóa (tắt) hạn mức của 1 danh mục kể từ tháng đang chọn trở đi
export const deleteBudgetLimit = (categoryId: number, monthYear: string) => {
  upsertBudgetLimit(categoryId, monthYear, 0);
};

// Tự thêm danh mục chi tiêu mới kèm hạn mức
export const addExpenseCategory = (
  name: string,
  icon: string = 'pricetag',
  monthYear?: string,
  initialLimit: number = 0
): number => {
  const trimmed = name.trim();
  const existing = db.getFirstSync<{ id: number }>(
    "SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND type = 'EXPENSE' LIMIT 1",
    [trimmed]
  );

  let categoryId: number;
  if (existing) {
    categoryId = existing.id;
  } else {
    const inserted = db.runSync(
      "INSERT INTO categories (name, type, icon, sync_status) VALUES (?, 'EXPENSE', ?, 0)",
      [trimmed, icon]
    );
    categoryId = inserted.lastInsertRowId;
  }

  if (monthYear && initialLimit > 0) {
    upsertBudgetLimit(categoryId, monthYear, initialLimit);
  }

  return categoryId;
};

// Lấy danh sách mục tiêu tiết kiệm
export const getSavingsGoals = (): SavingsGoalItem[] => {
  return db.getAllSync<SavingsGoalItem>(
    'SELECT id, title, target_amount, current_amount, deadline FROM savings_goals ORDER BY id DESC'
  );
};

// Thêm mục tiêu tiết kiệm mới
export const addSavingsGoal = (
  title: string,
  targetAmount: number,
  deadline: string = ''
) => {
  db.runSync(
    'INSERT INTO savings_goals (title, target_amount, current_amount, deadline, sync_status) VALUES (?, ?, 0, ?, 0)',
    [title.trim(), targetAmount, deadline.trim() || null]
  );
};

// Nạp thêm tiền vào mục tiêu tiết kiệm
export const contributeSavingsGoal = (goalId: number, addAmount: number) => {
  db.runSync(
    'UPDATE savings_goals SET current_amount = current_amount + ?, sync_status = 0 WHERE id = ?',
    [addAmount, goalId]
  );
};

// Xóa mục tiêu tiết kiệm
export const deleteSavingsGoal = (goalId: number) => {
  db.runSync('DELETE FROM savings_goals WHERE id = ?', [goalId]);
};

// Lấy toàn bộ dữ liệu thật từ SQLite để đồng bộ lên Backend
export const getRealSyncData = () => {
  const balanceRow = db.getFirstSync<{ balance: number }>(`
    SELECT COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount ELSE -amount END), 0) as balance
    FROM transactions
  `);

  const categories = db.getAllSync<SyncCategory>(`
    SELECT
      c.name as name,
      COALESCE((
        SELECT b.limit_amount
        FROM budgets b
        WHERE b.category_id = c.id
        ORDER BY b.month_year DESC, b.id DESC
        LIMIT 1
      ), 0) as allocated,
      COALESCE((
        SELECT SUM(t.amount)
        FROM transactions t
        WHERE t.category_id = c.id AND t.type = 'EXPENSE'
      ), 0) as spent
    FROM categories c
    WHERE c.type = 'EXPENSE'
  `);

  const transactions = db.getAllSync<SyncTransaction>(`
    SELECT
      LOWER(t.type) as kind,
      COALESCE(c.name, 'Khác') as category,
      t.amount as amount,
      COALESCE(t.note, '') as note,
      t.transaction_date as tx_date
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    ORDER BY t.transaction_date DESC, t.id DESC
  `);

  const unsyncedRow = db.getFirstSync<{ count: number }>(`
    SELECT COUNT(*) as count FROM transactions WHERE sync_status = 0
  `);

  return {
    availableBalance: balanceRow?.balance ?? 0,
    categories,
    transactions,
    savingsGoals: getSavingsGoals(),
    unsyncedCount: unsyncedRow?.count ?? 0,
  };
};

// Đánh dấu toàn bộ bản ghi đã đồng bộ lên Cloud
export const markAllAsSynced = () => {
  db.execSync(`
    UPDATE categories SET sync_status = 1 WHERE sync_status = 0;
    UPDATE transactions SET sync_status = 1 WHERE sync_status = 0;
    UPDATE budgets SET sync_status = 1 WHERE sync_status = 0;
    UPDATE savings_goals SET sync_status = 1 WHERE sync_status = 0;
  `);
};

// Khôi phục giao dịch từ Backend về SQLite trên máy
export const restoreFromCloud = (cloudTransactions: SyncTransaction[]) => {
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM transactions');

    for (const tx of cloudTransactions) {
      const normalizedType = tx.kind?.toUpperCase() === 'INCOME' ? 'INCOME' : 'EXPENSE';
      const categoryName = tx.category?.trim() || 'Khác';

      let cat = db.getFirstSync<{ id: number }>(
        'SELECT id FROM categories WHERE name = ? LIMIT 1',
        [categoryName]
      );

      if (!cat) {
        const inserted = db.runSync(
          'INSERT INTO categories (name, type, icon, sync_status) VALUES (?, ?, ?, 1)',
          [categoryName, normalizedType, 'pricetag']
        );
        cat = { id: inserted.lastInsertRowId };
      }

      db.runSync(
        `INSERT INTO transactions (category_id, amount, type, note, transaction_date, sync_status)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [
          cat.id,
          Number(tx.amount) || 0,
          normalizedType,
          tx.note || '',
          tx.tx_date || new Date().toISOString().slice(0, 10),
        ]
      );
    }
  });
};