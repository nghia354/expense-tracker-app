const path = require("path");
const sqlite3 = require("sqlite3").verbose();

const dbPath = path.join(__dirname, "finance.db");
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error("Lỗi kết nối SQLite:", err.message);
  } else {
    console.log("Đã kết nối SQLite tại:", dbPath);
  }
});

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      provider TEXT,
      linked INTEGER DEFAULT 0,
      is_premium INTEGER DEFAULT 0,
      available_balance INTEGER DEFAULT 12000000,
      updated_at TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      allocated INTEGER DEFAULT 0,
      spent INTEGER DEFAULT 0
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      category TEXT NOT NULL,
      amount INTEGER NOT NULL,
      note TEXT,
      tx_date TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id TEXT UNIQUE NOT NULL,
      gateway TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      user_name TEXT,
      created_at TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_name TEXT,
      available_balance INTEGER,
      category_count INTEGER,
      transaction_count INTEGER,
      synced_at TEXT NOT NULL
    )
  `);
  
  db.get("SELECT COUNT(*) AS cnt FROM users", (err, row) => {
    if (!err && row && row.cnt === 0) {
      db.run(
        "INSERT INTO users (name, provider, linked, is_premium, available_balance, updated_at) VALUES (?, ?, 0, 0, 12000000, ?)",
        ["Tài khoản của tôi", null, new Date().toISOString()]
      );
    }
  });
});

module.exports = db;

