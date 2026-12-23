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

export interface BudgetAlertInfo {
  level: 'WARNING' | 'EXCEEDED';
  categoryName: string;
  limitAmount: number;
  spentAmount: number;
  percent: number;
  message: string;
}

type DbChangeListener = () => void;
let dbChangeListener: DbChangeListener | null = null;

export const registerDbChangeListener = (listener: DbChangeListener | null) => {
  dbChangeListener = listener;
};

const notifyDbChanged = () => {
  dbChangeListener?.();
};

const getLocalTodayDate = () => {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${yyyy}-${mm}-${dd}`;
};

const checkBudgetAlertForCategory = (
  categoryId: number,
  monthYear: string
): BudgetAlertInfo | null => {
  const budgetRow = db.getFirstSync<{ limit_amount: number }>(
    `SELECT limit_amount
     FROM budgets
     WHERE category_id = ? AND month_year <= ?
     ORDER BY month_year DESC, id DESC
     LIMIT 1`,
    [categoryId, monthYear]
  );

  const limitAmount = budgetRow?.limit_amount ?? 0;
  if (limitAmount <= 0) return null;

  const spentRow = db.getFirstSync<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) as total
     FROM transactions
     WHERE category_id = ? AND type = 'EXPENSE' AND transaction_date LIKE ?`,
    [categoryId, `${monthYear}%`]
  );

  const catRow = db.getFirstSync<{ name: string }>(
    'SELECT name FROM categories WHERE id = ? LIMIT 1',
    [categoryId]
  );

  const spentAmount = spentRow?.total ?? 0;
  const percent = Math.round((spentAmount / limitAmount) * 100);
  const categoryName = catRow?.name || 'Danh mục này';

  if (percent >= 100) {
    return {
      level: 'EXCEEDED',
      categoryName,
      limitAmount,
      spentAmount,
      percent,
      message: `Chi tiêu "${categoryName}" tháng ${monthYear} đã vượt hạn mức (${percent}%: ${Math.round(spentAmount).toLocaleString('vi-VN')}đ / ${Math.round(limitAmount).toLocaleString('vi-VN')}đ).`,
    };
  }

  if (percent >= 80) {
    return {
      level: 'WARNING',
      categoryName,
      limitAmount,
      spentAmount,
      percent,
      message: `Chi tiêu "${categoryName}" tháng ${monthYear} đã chạm ${percent}% hạn mức (${Math.round(spentAmount).toLocaleString('vi-VN')}đ / ${Math.round(limitAmount).toLocaleString('vi-VN')}đ).`,
    };
  }

  return null;
};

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
        ('Chi khác', 'EXPENSE', 'ellipsis-horizontal-circle'),
        ('Lương', 'INCOME', 'cash'),
        ('Thưởng', 'INCOME', 'gift');
      `);
    } else {
      // Đảm bảo DB cũ cũng luôn có sẵn mục "Chi khác" cho khoản phát sinh ngoài ngân sách
      const otherCat = db.getFirstSync<{ id: number }>(
        "SELECT id FROM categories WHERE LOWER(name) = LOWER('Chi khác') AND type = 'EXPENSE' LIMIT 1"
      );
      if (!otherCat) {
        db.runSync(
          "INSERT INTO categories (name, type, icon, sync_status) VALUES ('Chi khác', 'EXPENSE', 'ellipsis-horizontal-circle', 0)"
        );
      }
    }
  } catch (error) {
    console.error('Lỗi khởi tạo SQLite:', error);
  }
};

// Lưu giao dịch mới -> kích hoạt tự đồng bộ ngầm -> kiểm tra vượt hạn mức tháng (UC_10)
export const addTransactionWithBudgetCheck = (
  categoryId: number,
  amount: number,
  type: 'INCOME' | 'EXPENSE',
  note: string,
  transactionDate: string
): BudgetAlertInfo | null => {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(transactionDate.trim())
    ? transactionDate.trim()
    : getLocalTodayDate();

  db.runSync(
    `INSERT INTO transactions (category_id, amount, type, note, transaction_date, sync_status)
     VALUES (?, ?, ?, ?, ?, 0)`,
    [categoryId, amount, type, note.trim(), safeDate]
  );

  notifyDbChanged();

  if (type !== 'EXPENSE') return null;
  return checkBudgetAlertForCategory(categoryId, safeDate.slice(0, 7));
};

// Cập nhật giao dịch đã có -> tự đồng bộ ngầm -> kiểm tra lại hạn mức tháng (UC_10)
export const updateTransactionWithBudgetCheck = (
  transactionId: number,
  categoryId: number,
  amount: number,
  type: 'INCOME' | 'EXPENSE',
  note: string,
  transactionDate: string
): BudgetAlertInfo | null => {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(transactionDate.trim())
    ? transactionDate.trim()
    : getLocalTodayDate();

  db.runSync(
    `UPDATE transactions
     SET category_id = ?, amount = ?, type = ?, note = ?, transaction_date = ?, updated_at = CURRENT_TIMESTAMP, sync_status = 0
     WHERE id = ?`,
    [categoryId, amount, type, note.trim(), safeDate, transactionId]
  );

  notifyDbChanged();

  if (type !== 'EXPENSE') return null;
  return checkBudgetAlertForCategory(categoryId, safeDate.slice(0, 7));
};

// Xóa giao dịch theo ID và tự kích hoạt đồng bộ ngầm
export const deleteTransactionById = (transactionId: number) => {
  db.runSync('DELETE FROM transactions WHERE id = ?', [transactionId]);
  notifyDbChanged();
};

// Lấy TẤT CẢ danh mục chi tiêu (cả trong ngân sách lẫn phát sinh ngoài ngân sách)
export const getAllExpenseCategoriesForMonth = (monthYear: string): BudgetCategoryItem[] => {
  const rows = db.getAllSync<BudgetCategoryItem>(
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
    ORDER BY c.id DESC
    `,
    [monthYear, `${monthYear}%`]
  );

  // Ưu tiên danh mục có đặt hạn mức lên trước, sau đó đến các mục ngoài ngân sách
  return rows.sort((a, b) => {
    const aHasBudget = a.limit_amount > 0 ? 0 : 1;
    const bHasBudget = b.limit_amount > 0 ? 0 : 1;
    if (aHasBudget !== bHasBudget) return aHasBudget - bHasBudget;
    return b.category_id - a.category_id;
  });
};

// Lấy các khoản chi phát sinh ngoài ngân sách trong tháng (hữu ích cho tab Ngân sách)
export const getUnbudgetedExpensesForMonth = (monthYear: string): BudgetCategoryItem[] => {
  return getAllExpenseCategoriesForMonth(monthYear).filter(
    (item) => item.limit_amount <= 0 && item.spent_amount > 0
  );
};

// Tự động kế thừa hạn mức gần nhất (<= tháng đang xem), chỉ tính chi tiêu trong tháng đang xem
export const getMonthlyBudgets = (monthYear: string): BudgetCategoryItem[] => {
  return getAllExpenseCategoriesForMonth(monthYear).filter((item) => item.limit_amount > 0);
};

// Thêm nhanh danh mục Thu nhập hoặc Chi tiêu (không bắt buộc đặt hạn mức)
export const quickAddCategory = (
  name: string,
  type: 'INCOME' | 'EXPENSE',
  icon: string = 'pricetag'
): number => {
  const trimmed = name.trim();
  const existing = db.getFirstSync<{ id: number }>(
    'SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND type = ? LIMIT 1',
    [trimmed, type]
  );

  if (existing) return existing.id;

  const inserted = db.runSync(
    'INSERT INTO categories (name, type, icon, sync_status) VALUES (?, ?, ?, 0)',
    [trimmed, type, icon]
  );
  notifyDbChanged();
  return inserted.lastInsertRowId;
};

// Tạo mới hoặc cập nhật hạn mức từ tháng đang chọn trở đi (nhập 0 để tắt từ tháng này)
export const upsertBudgetLimit = (
  categoryId: number,
  monthYear: string,
  limitAmount: number
) => {
const safeLimit = Math.max(limitAmount, 0);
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
  notifyDbChanged();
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
  const categoryId = quickAddCategory(name, 'EXPENSE', icon);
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
  notifyDbChanged();
};

// Nạp thêm tiền vào mục tiêu tiết kiệm
export const contributeSavingsGoal = (goalId: number, addAmount: number) => {
  db.runSync(
    'UPDATE savings_goals SET current_amount = current_amount + ?, sync_status = 0 WHERE id = ?',
    [addAmount, goalId]
  );
  notifyDbChanged();
};

// Xóa mục tiêu tiết kiệm
export const deleteSavingsGoal = (goalId: number) => {
  db.runSync('DELETE FROM savings_goals WHERE id = ?', [goalId]);
  notifyDbChanged();
};

// Kiểm tra xem có dữ liệu chưa đồng bộ ở bất kỳ bảng nào không
export const hasUnsyncedData = (): boolean => {
  const row = db.getFirstSync<{ total: number }>(`
    SELECT
      (SELECT COUNT(*) FROM categories WHERE sync_status = 0) +
      (SELECT COUNT(*) FROM transactions WHERE sync_status = 0) +
      (SELECT COUNT(*) FROM budgets WHERE sync_status = 0) +
      (SELECT COUNT(*) FROM savings_goals WHERE sync_status = 0) as total
  `);
  return (row?.total ?? 0) > 0;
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
    SELECT
      (SELECT COUNT(*) FROM categories WHERE sync_status = 0) +
      (SELECT COUNT(*) FROM transactions WHERE sync_status = 0) +
      (SELECT COUNT(*) FROM budgets WHERE sync_status = 0) +
      (SELECT COUNT(*) FROM savings_goals WHERE sync_status = 0) as count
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
      const categoryName = tx.category?.trim() || 'Chi khác';

      let cat = db.getFirstSync<{ id: number }>(
        'SELECT id FROM categories WHERE name = ? AND type = ? LIMIT 1',
        [categoryName, normalizedType]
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
          tx.tx_date || getLocalTodayDate(),
        ]
      );
    }
  });
};