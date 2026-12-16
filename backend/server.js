const path = require("path");
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

// Phục vụ trang Web Admin từ thư mục web-admin có sẵn
app.use("/admin", express.static(path.join(__dirname, "../web-admin")));

// Đảm bảo bảng savings_goals tồn tại trên Backend SQLite
db.run(`
  CREATE TABLE IF NOT EXISTS savings_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    target_amount REAL NOT NULL,
    current_amount REAL DEFAULT 0,
    deadline TEXT,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )
`);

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

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const derivedKey = crypto.scryptSync(password, salt, 64);
  const keyBuffer = Buffer.from(key, "hex");
  return keyBuffer.length === derivedKey.length && crypto.timingSafeEqual(keyBuffer, derivedKey);
}

function formatSafeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    provider: row.provider,
    linked: Boolean(row.linked),
    isPremium: Boolean(row.is_premium),
    availableBalance: row.available_balance || 0,
  };
}

app.get("/api/health", async (req, res) => {
  try {
    await getAsync("SELECT 1");
    res.json({ status: "OK", database: "SQLite", port: PORT });
  } catch (err) {
    res.status(500).json({ status: "ERROR", error: err.message });
  }
});

// 1. Đăng ký tài khoản mới
app.post("/api/auth/register", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!name || !email || password.length < 6) {
      return res.status(400).json({
        error: "Vui lòng nhập đầy đủ tên, email và mật khẩu từ 6 ký tự trở lên.",
      });
    }

    const existing = await getAsync("SELECT id FROM users WHERE email = ?", [email]);
    if (existing) {
      return res.status(409).json({ error: "Email này đã được đăng ký." });
    }

    const now = new Date().toLocaleString("vi-VN");
    const passwordHash = hashPassword(password);
    const result = await runAsync(
      `INSERT INTO users (name, email, password_hash, provider, linked, is_premium, available_balance, updated_at)
       VALUES (?, ?, ?, 'local', 1, 0, 0, ?)`,
      [name, email, passwordHash, now]
    );

    const createdUser = await getAsync("SELECT * FROM users WHERE id = ?", [result.lastID]);
    res.status(201).json({
      message: "Đăng ký tài khoản thành công",
      user: formatSafeUser(createdUser),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Đăng nhập
app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Vui lòng nhập email và mật khẩu." });
    }

    const userRow = await getAsync("SELECT * FROM users WHERE email = ?", [email]);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: "Email hoặc mật khẩu không đúng." });
    }

    res.json({
      message: "Đăng nhập thành công",
      user: formatSafeUser(userRow),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Lấy trạng thái dữ liệu theo userId (gồm categories, transactions, savingsGoals)
app.get("/api/state", async (req, res) => {
  try {
    const userId = Number(req.query.userId);
    if (!userId) {
      return res.status(400).json({ error: "Thiếu userId, vui lòng đăng nhập lại." });
    }

    const userRow = await getAsync("SELECT * FROM users WHERE id = ?", [userId]);
    if (!userRow) {
      return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    }

    const categories = await allAsync(
      "SELECT * FROM categories WHERE user_id = ? ORDER BY id ASC",
      [userRow.id]
    );
    const transactions = await allAsync(
      "SELECT * FROM transactions WHERE user_id = ? ORDER BY tx_date DESC, id DESC",
      [userRow.id]
    );
    const savingsGoals = await allAsync(
      "SELECT id, title, target_amount, current_amount, deadline FROM savings_goals WHERE user_id = ? ORDER BY id DESC",
      [userRow.id]
    );

    res.json({
      user: formatSafeUser(userRow),
      categories,
      transactions,
      savingsGoals,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Đồng bộ toàn bộ dữ liệu theo userId
app.post("/api/sync", async (req, res) => {
  try {
    const {
      userId,
      user = {},
      availableBalance = 0,
      categories = [],
      transactions = [],
      savingsGoals = [],
    } = req.body;

    const targetId = Number(userId || user.id);
    if (!targetId) {
      return res.status(400).json({ error: "Thiếu thông tin tài khoản (userId)." });
    }

    const now = new Date().toLocaleString("vi-VN");

    await runAsync(
      `UPDATE users
       SET name = ?, is_premium = ?, available_balance = ?, updated_at = ?
       WHERE id = ?`,
      [
        user.name || "Người dùng",
        user.isPremium ? 1 : 0,
        Number(availableBalance) || 0,
        now,
        targetId,
      ]
    );

    await runAsync("DELETE FROM categories WHERE user_id = ?", [targetId]);
    for (const cat of categories) {
      if (!cat?.name) continue;
      await runAsync(
        `INSERT INTO categories (user_id, name, allocated, spent)
         VALUES (?, ?, ?, ?)`,
        [targetId, cat.name.trim(), Number(cat.allocated) || 0, Number(cat.spent) || 0]
      );
    }

    await runAsync("DELETE FROM transactions WHERE user_id = ?", [targetId]);
    for (const tx of transactions) {
      await runAsync(
        `INSERT INTO transactions (user_id, kind, category, amount, note, tx_date)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          targetId,
          tx.kind || "expense",
          tx.category || "Khác",
          Number(tx.amount) || 0,
          tx.note || "",
          tx.tx_date || new Date().toISOString().slice(0, 10),
        ]
      );
    }

    await runAsync("DELETE FROM savings_goals WHERE user_id = ?", [targetId]);
    for (const goal of savingsGoals) {
      if (!goal?.title) continue;
      await runAsync(
        `INSERT INTO savings_goals (user_id, title, target_amount, current_amount, deadline)
         VALUES (?, ?, ?, ?, ?)`,
        [
          targetId,
          String(goal.title).trim(),
          Number(goal.target_amount) || 0,
          Number(goal.current_amount) || 0,
          goal.deadline || null,
        ]
      );
    }

    await runAsync(
      `INSERT INTO sync_logs (user_id, user_name, available_balance, category_count, transaction_count, synced_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        targetId,
        user.name || "Người dùng",
        Number(availableBalance) || 0,
        categories.length,
        transactions.length,
        now,
      ]
    );

    res.json({
      message: "Đồng bộ SQLite trên Backend thành công",
      data: {
        syncedAt: now,
        categoryCount: categories.length,
        transactionCount: transactions.length,
        savingsGoalCount: savingsGoals.length,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Thanh toán nâng cấp Premium theo userId
app.post("/api/premium/checkout", async (req, res) => {
  try {
    const { userId, user = {}, gateway = "VNPAY", amount = 99000 } = req.body;
    const targetId = Number(userId || user.id);
    if (!targetId) {
      return res.status(400).json({ error: "Thiếu thông tin tài khoản (userId)." });
    }

    const txId = "TX_" + Date.now();
    const createdAt = new Date().toLocaleString("vi-VN");

    await runAsync(
      `INSERT INTO payments (user_id, transaction_id, gateway, amount, status, user_name, created_at)
       VALUES (?, ?, ?, ?, 'SUCCESS', ?, ?)`,
      [targetId, txId, gateway, Number(amount) || 99000, user.name || "Người dùng", createdAt]
    );

    await runAsync("UPDATE users SET is_premium = 1, updated_at = ? WHERE id = ?", [
      createdAt,
      targetId,
    ]);

    res.json({
      message: "Thanh toán gói Premium thành công",
      payment: {
        transactionId: txId,
        gateway,
        amount: Number(amount) || 99000,
        status: "SUCCESS",
        createdAt,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. API Quản trị (Web Admin)
app.get("/api/admin/summary", async (req, res) => {
  try {
    const users = await allAsync(`
      SELECT
        u.id,
        u.name,
        u.email,
        u.is_premium,
        u.available_balance,
        u.updated_at,
        (SELECT COUNT(*) FROM transactions t WHERE t.user_id = u.id) AS transaction_count,
        (SELECT COUNT(*) FROM savings_goals s WHERE s.user_id = u.id) AS savings_goal_count
      FROM users u
      ORDER BY u.id DESC
    `);
    const payments = await allAsync("SELECT * FROM payments ORDER BY id DESC LIMIT 15");
    const syncLogs = await allAsync("SELECT * FROM sync_logs ORDER BY id DESC LIMIT 15");
    const revRow = await getAsync("SELECT COALESCE(SUM(amount), 0) AS total FROM payments");
    const txRow = await getAsync("SELECT COUNT(*) AS total FROM transactions");

    res.json({
      totalUsers: users.length,
      premiumUsers: users.filter((u) => Boolean(u.is_premium)).length,
      totalTransactions: txRow?.total || 0,
      gatewayRevenue: revRow?.total || 0,
      users,
      recentPayments: payments,
      syncLogs,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/admin/users/:id/premium", async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const isPremium = req.body?.isPremium ? 1 : 0;
    const now = new Date().toLocaleString("vi-VN");

    const result = await runAsync(
      "UPDATE users SET is_premium = ?, updated_at = ? WHERE id = ?",
      [isPremium, now, userId]
    );
    if (result.changes === 0) {
      return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    }
    res.json({ message: "Cập nhật gói thành công" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/admin/users/:id", async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const result = await runAsync("DELETE FROM users WHERE id = ?", [userId]);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    }
    res.json({ message: "Đã xóa tài khoản và dữ liệu liên quan" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Backend SQLite đang chạy tại http://localhost:${PORT}`);
  console.log(`Trang Web Admin tại http://localhost:${PORT}/admin`);
});