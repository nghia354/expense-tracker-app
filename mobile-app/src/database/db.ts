import * as SQLite from 'expo-sqlite';

export const db = SQLite.openDatabaseSync('expense_tracker.db');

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