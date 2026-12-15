const express = require("express");
const cors = require("cors");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

function runAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function allAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function getAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

app.get("/api/health", async (req, res) => {
  try {
    await getAsync("SELECT 1");
    res.json({ status: "OK", database: "SQLite", port: PORT });
  } catch (err) {
    res.status(500).json({ status: "ERROR", error: err.message });
  }
});

app.get("/api/state", async (req, res) => {
  try {
    const user = await getAsync("SELECT * FROM users ORDER BY id ASC LIMIT 1");
    const categories = await allAsync("SELECT * FROM categories ORDER BY id ASC");
    const transactions = await allAsync("SELECT * FROM transactions ORDER BY id ASC");
    res.json({ user, categories, transactions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/sync", async (req, res) => {
  try {
    const {
      user = {},
      availableBalance = 0,
      categories = [],
      transactions = []
    } = req.body;

    const now = new Date().toLocaleString("vi-VN");

    await runAsync(
      `UPDATE users
       SET name = ?, provider = ?, linked = ?, is_premium = ?, available_balance = ?, updated_at = ?
       WHERE id = (SELECT id FROM users ORDER BY id ASC LIMIT 1)`,
      [
        user.name || "Tài khoản của tôi",
        user.provider || null,
        user.linked ? 1 : 0,
        user.isPremium ? 1 : 0,
        Number(availableBalance) || 0,
        now
      ]
    );

    for (const cat of categories) {
      if (!cat?.name) continue;
      await runAsync(
        `INSERT INTO categories (name, allocated, spent)
         VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           allocated = excluded.allocated,
           spent = excluded.spent`,
        [cat.name.trim(), Number(cat.allocated) || 0, Number(cat.spent) || 0]
      );
    }

    await runAsync(
      `INSERT INTO sync_logs (user_name, available_balance, category_count, transaction_count, synced_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        user.name || "Tài khoản của tôi",
        Number(availableBalance) || 0,
        categories.length,
        transactions.length,
        now
      ]
    );

    res.json({
      message: "Đồng bộ SQLite trên Backend thành công",
      data: {
        syncedAt: now,
        categoryCount: categories.length,
        transactionCount: transactions.length
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/premium/checkout", async (req, res) => {
  try {
    const { user = {}, gateway = "VNPAY", amount = 99000 } = req.body;
    const txId = "TX_" + Date.now();
    const createdAt = new Date().toLocaleString("vi-VN");

    await runAsync(
      `INSERT INTO payments (transaction_id, gateway, amount, status, user_name, created_at)
       VALUES (?, ?, ?, 'SUCCESS', ?, ?)`,
      [txId, gateway, Number(amount) || 99000, user.name || "Tài khoản của tôi", createdAt]
    );

    await runAsync(
      `UPDATE users SET is_premium = 1, updated_at = ?
       WHERE id = (SELECT id FROM users ORDER BY id ASC LIMIT 1)`,
      [createdAt]
    );

    res.json({
      message: "Thanh toán gói Premium thành công",
      payment: {
        transactionId: txId,
        gateway,
        amount: Number(amount) || 99000,
        status: "SUCCESS",
        createdAt
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/summary", async (req, res) => {
  try {
    const payments = await allAsync("SELECT * FROM payments ORDER BY id DESC LIMIT 10");
    const syncLogs = await allAsync("SELECT * FROM sync_logs ORDER BY id DESC LIMIT 10");
    const revRow = await getAsync("SELECT COALESCE(SUM(amount), 0) AS total FROM payments");

    res.json({
      gatewayRevenue: revRow?.total || 0,
      recentPayments: payments,
      syncLogs
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Backend SQLite đang chạy tại http://localhost:${PORT}`);
});