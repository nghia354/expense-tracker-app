const path = require("node:path");
const express = require("express");
const cors = require("cors");
const crypto = require("node:crypto");
const db = require("./db");

const app = express();
app.disable("x-powered-by");

const PORT = process.env.PORT || 4000;
const ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || "expense_tracker_admin_secret_2026";

app.use(
  cors({
    origin: [
      "http://localhost:4000",
      "http://127.0.0.1:4000",
      "http://localhost:8081",
      "http://localhost:19006",
    ],
  })
);
app.use(express.json());

// Phục vụ trang Web Admin từ thư mục web-admin có sẵn
app.use("/admin", express.static(path.join(__dirname, "../web-admin")));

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
  const [salt, key] = String(storedHash || "").split(":");
  if (!salt || !key) return false;
  const derivedKey = crypto.scryptSync(password, salt, 64);
  const keyBuffer = Buffer.from(key, "hex");
  return keyBuffer.length === derivedKey.length && crypto.timingSafeEqual(keyBuffer, derivedKey);
}

// Tạo và kiểm tra token đăng nhập Admin (HMAC-SHA256)
function createAdminToken(adminRow) {
  const payload = Buffer.from(
    JSON.stringify({
      id: adminRow.id,
      email: adminRow.email,
      name: adminRow.full_name,
      role: adminRow.role,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    })
  ).toString("base64url");

  const sig = crypto
    .createHmac("sha256", ADMIN_TOKEN_SECRET)
    .update(payload)
    .digest("base64url");

  return `${payload}.${sig}`;
}

function verifyAdminToken(token) {
  if (!token?.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expectedSig = crypto
    .createHmac("sha256", ADMIN_TOKEN_SECRET)
    .update(payload)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!decoded?.id || decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const admin = verifyAdminToken(token);
  if (!admin) {
    return res.status(401).json({ error: "Phiên quản trị không hợp lệ hoặc đã hết hạn." });
  }
  req.admin = admin;
  next();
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
    isLocked: Boolean(row.is_locked),
    availableBalance: row.available_balance || 0,
  };
}

// Khởi tạo các bảng mở rộng cho UC_13 – UC_17
async function initExtendedSchema() {
  await runAsync(`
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

  await runAsync(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT DEFAULT 'SUPER_ADMIN',
      created_at TEXT NOT NULL
    )
  `);

  await runAsync(`
    CREATE TABLE IF NOT EXISTS premium_packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      duration_days INTEGER NOT NULL,
      description TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      updated_at TEXT NOT NULL
    )
  `);

  await runAsync(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT NOT NULL,
      user_email TEXT DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT DEFAULT 'OPEN',
      admin_reply TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  try {
    await runAsync("ALTER TABLE users ADD COLUMN is_locked INTEGER DEFAULT 0");
  } catch (err) {
    if (!String(err.message).toLowerCase().includes("duplicate column")) {
      console.error("Lỗi nâng cấp cột is_locked:", err.message);
    }
  }

  const now = new Date().toLocaleString("vi-VN");

  const adminCount = await getAsync("SELECT COUNT(*) AS total FROM admins");
  if ((adminCount?.total || 0) === 0) {
    await runAsync(
      `INSERT INTO admins (email, password_hash, full_name, role, created_at)
       VALUES (?, ?, ?, 'SUPER_ADMIN', ?)`,
      ["admin@gmail.com", hashPassword("admin123"), "Quản trị viên hệ thống", now]
    );
  }

  const pkgCount = await getAsync("SELECT COUNT(*) AS total FROM premium_packages");
  if ((pkgCount?.total || 0) === 0) {
    await runAsync(
      `INSERT INTO premium_packages (name, price, duration_days, description, is_active, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [
        "Premium Tháng",
        99000,
        30,
        "Đồng bộ đám mây tự động không giới hạn, xuất báo cáo chi tiết và cảnh báo thông minh.",
        now,
      ]
    );
    await runAsync(
      `INSERT INTO premium_packages (name, price, duration_days, description, is_active, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [
        "Premium Năm",
        890000,
        365,
        "Tiết kiệm 25%, mở khóa toàn bộ tính năng quản lý tài chính nâng cao trong 12 tháng.",
        now,
      ]
    );
  }
}

initExtendedSchema().catch((err) => {
  console.error("Lỗi khởi tạo schema mở rộng:", err);
});

app.get("/api/health", async (req, res) => {
  try {
    await getAsync("SELECT 1");
    res.json({ status: "OK", database: "SQLite", port: PORT });
  } catch (err) {
    res.status(500).json({ status: "ERROR", error: err.message });
  }
});

// ======================== AUTH & USER API ========================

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
      `INSERT INTO users (name, email, password_hash, provider, linked, is_premium, is_locked, available_balance, updated_at)
       VALUES (?, ?, ?, 'local', 1, 0, 0, 0, ?)`,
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

    if (userRow.is_locked) {
      return res.status(403).json({
        error: "Tài khoản này đã bị quản trị viên khóa. Vui lòng liên hệ hỗ trợ.",
      });
    }

    res.json({
      message: "Đăng nhập thành công",
      user: formatSafeUser(userRow),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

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

    if (userRow.is_locked) {
      return res.status(403).json({ error: "Tài khoản đã bị khóa bởi quản trị viên." });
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

    const existingUser = await getAsync("SELECT * FROM users WHERE id = ?", [targetId]);
    if (!existingUser) {
      return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    }
    if (existingUser.is_locked) {
      return res.status(403).json({ error: "Tài khoản đã bị khóa, không thể đồng bộ." });
    }

    const now = new Date().toLocaleString("vi-VN");
    const todayIso = new Date().toISOString().slice(0, 10);

    await runAsync(
      `UPDATE users
       SET name = ?, available_balance = ?, updated_at = ?
       WHERE id = ?`,
      [user.name || existingUser.name || "Người dùng", Number(availableBalance) || 0, now, targetId]
    );

    await runAsync("DELETE FROM categories WHERE user_id = ?", [targetId]);
    await Promise.all(
      categories
        .filter((cat) => Boolean(cat?.name))
        .map((cat) =>
          runAsync(
            `INSERT INTO categories (user_id, name, allocated, spent)
             VALUES (?, ?, ?, ?)`,
            [targetId, cat.name.trim(), Number(cat.allocated) || 0, Number(cat.spent) || 0]
          )
        )
    );

    await runAsync("DELETE FROM transactions WHERE user_id = ?", [targetId]);
    await Promise.all(
      transactions.map((tx) =>
        runAsync(
          `INSERT INTO transactions (user_id, kind, category, amount, note, tx_date)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            targetId,
            tx.kind || "expense",
            tx.category || "Khác",
            Number(tx.amount) || 0,
            tx.note || "",
            tx.tx_date || todayIso,
          ]
        )
      )
    );

    await runAsync("DELETE FROM savings_goals WHERE user_id = ?", [targetId]);
    await Promise.all(
      savingsGoals
        .filter((goal) => Boolean(goal?.title))
        .map((goal) =>
          runAsync(
            `INSERT INTO savings_goals (user_id, title, target_amount, current_amount, deadline)
             VALUES (?, ?, ?, ?, ?)`,
            [
              targetId,
              String(goal.title).trim(),
              Number(goal.target_amount) || 0,
              Number(goal.current_amount) || 0,
              goal.deadline || null,
            ]
          )
        )
    );

    await runAsync(
      `INSERT INTO sync_logs (user_id, user_name, available_balance, category_count, transaction_count, synced_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        targetId,
        user.name || existingUser.name || "Người dùng",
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

app.get("/api/premium/packages", async (req, res) => {
  try {
    const packages = await allAsync(
      "SELECT * FROM premium_packages WHERE is_active = 1 ORDER BY price ASC"
    );
    res.json({ packages });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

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

app.post("/api/support", async (req, res) => {
  try {
    const userId = Number(req.body?.userId) || null;
    const userName = String(req.body?.userName || "Người dùng").trim();
    const userEmail = String(req.body?.userEmail || "").trim();
    const subject = String(req.body?.subject || "").trim();
    const message = String(req.body?.message || "").trim();

    if (!subject || !message) {
      return res.status(400).json({ error: "Vui lòng nhập tiêu đề và nội dung sự cố." });
    }

    const now = new Date().toLocaleString("vi-VN");
    const result = await runAsync(
      `INSERT INTO support_tickets (user_id, user_name, user_email, subject, message, status, admin_reply, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', '', ?, ?)`,
      [userId, userName, userEmail, subject, message, now, now]
    );

    res.status(201).json({
      message: "Đã gửi yêu cầu hỗ trợ thành công",
      ticketId: result.lastID,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/support", async (req, res) => {
  try {
    const userId = Number(req.query.userId);
    if (!userId) {
      return res.status(400).json({ error: "Thiếu userId." });
    }
    const tickets = await allAsync(
      "SELECT * FROM support_tickets WHERE user_id = ? ORDER BY id DESC",
      [userId]
    );
    res.json({ tickets });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ======================== ADMIN API (UC_13 – UC_17) ========================

app.post("/api/admin/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Vui lòng nhập email và mật khẩu quản trị." });
    }

    const adminRow = await getAsync("SELECT * FROM admins WHERE email = ?", [email]);
    if (!adminRow || !verifyPassword(password, adminRow.password_hash)) {
      return res.status(401).json({ error: "Tài khoản hoặc mật khẩu quản trị không đúng." });
    }

    const token = createAdminToken(adminRow);
    res.json({
      message: "Đăng nhập quản trị thành công",
      token,
      admin: {
        id: adminRow.id,
        email: adminRow.email,
        fullName: adminRow.full_name,
        role: adminRow.role,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/me", requireAdmin, (req, res) => {
  res.json({ admin: req.admin });
});

app.get("/api/admin/summary", requireAdmin, async (req, res) => {
  try {
    const users = await allAsync(`
      SELECT
        u.id,
        u.name,
        u.email,
        u.is_premium,
        COALESCE(u.is_locked, 0) AS is_locked,
        u.available_balance,
        u.updated_at,
        (SELECT COUNT(*) FROM transactions t WHERE t.user_id = u.id) AS transaction_count,
        (SELECT COUNT(*) FROM savings_goals s WHERE s.user_id = u.id) AS savings_goal_count
      FROM users u
      ORDER BY u.id DESC
    `);

    const payments = await allAsync("SELECT * FROM payments ORDER BY id DESC LIMIT 30");
    const syncLogs = await allAsync("SELECT * FROM sync_logs ORDER BY id DESC LIMIT 20");
    const packages = await allAsync("SELECT * FROM premium_packages ORDER BY id ASC");
    const tickets = await allAsync("SELECT * FROM support_tickets ORDER BY id DESC LIMIT 50");

    const revRow = await getAsync(
      "SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM payments WHERE status = 'SUCCESS'"
    );
    const txRow = await getAsync("SELECT COUNT(*) AS total FROM transactions");
    const goalRow = await getAsync("SELECT COUNT(*) AS total FROM savings_goals");

    const revenueByGateway = await allAsync(`
      SELECT
        COALESCE(gateway, 'KHÁC') AS gateway,
        COUNT(*) AS count,
        COALESCE(SUM(amount), 0) AS total
      FROM payments
      WHERE status = 'SUCCESS'
      GROUP BY gateway
      ORDER BY total DESC
    `);

    const totalUsers = users.length;
    const premiumUsers = users.filter((u) => Boolean(u.is_premium)).length;
    const openTickets = tickets.filter((t) => t.status !== "RESOLVED").length;

    res.json({
      totalUsers,
      premiumUsers,
      conversionRate: totalUsers > 0 ? Math.round((premiumUsers / totalUsers) * 100) : 0,
      totalTransactions: txRow?.total || 0,
      totalSavingsGoals: goalRow?.total || 0,
      gatewayRevenue: revRow?.total || 0,
      totalPayments: revRow?.count || 0,
      openTickets,
      revenueByGateway,
      users,
      recentPayments: payments,
      syncLogs,
      packages,
      tickets,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/admin/users/:id/premium", requireAdmin, async (req, res) => {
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

app.patch("/api/admin/users/:id/lock", requireAdmin, async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const isLocked = req.body?.isLocked ? 1 : 0;
    const now = new Date().toLocaleString("vi-VN");

    const result = await runAsync(
      "UPDATE users SET is_locked = ?, updated_at = ? WHERE id = ?",
      [isLocked, now, userId]
    );
    if (result.changes === 0) {
      return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    }
    res.json({ message: isLocked ? "Đã khóa tài khoản" : "Đã mở khóa tài khoản" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/admin/users/:id", requireAdmin, async (req, res) => {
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

app.post("/api/admin/packages", requireAdmin, async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const price = Number(req.body?.price);
    const durationDays = Number(req.body?.durationDays);
    const description = String(req.body?.description || "").trim();

    if (!name || !Number.isFinite(price) || price <= 0 || !Number.isFinite(durationDays) || durationDays <= 0) {
      return res.status(400).json({ error: "Vui lòng nhập tên gói, giá và số ngày hợp lệ." });
    }

    const now = new Date().toLocaleString("vi-VN");
    const result = await runAsync(
      `INSERT INTO premium_packages (name, price, duration_days, description, is_active, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [name, price, durationDays, description, now]
    );
    res.status(201).json({ message: "Đã thêm gói Premium", id: result.lastID });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put("/api/admin/packages/:id", requireAdmin, async (req, res) => {
  try {
    const pkgId = Number(req.params.id);
    const name = String(req.body?.name || "").trim();
    const price = Number(req.body?.price);
    const durationDays = Number(req.body?.durationDays);
    const description = String(req.body?.description || "").trim();
    const isActive = req.body?.isActive === false ? 0 : 1;

    if (!name || !Number.isFinite(price) || price <= 0 || !Number.isFinite(durationDays) || durationDays <= 0) {
      return res.status(400).json({ error: "Thông tin gói Premium không hợp lệ." });
    }

    const now = new Date().toLocaleString("vi-VN");
    const result = await runAsync(
      `UPDATE premium_packages
       SET name = ?, price = ?, duration_days = ?, description = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
      [name, price, durationDays, description, isActive, now, pkgId]
    );
    if (result.changes === 0) {
      return res.status(404).json({ error: "Không tìm thấy gói Premium." });
    }
    res.json({ message: "Đã cập nhật gói Premium" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/admin/packages/:id", requireAdmin, async (req, res) => {
  try {
    const pkgId = Number(req.params.id);
    const result = await runAsync("DELETE FROM premium_packages WHERE id = ?", [pkgId]);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Không tìm thấy gói Premium." });
    }
    res.json({ message: "Đã xóa gói Premium" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/admin/support/:id", requireAdmin, async (req, res) => {
  try {
    const ticketId = Number(req.params.id);
    const status = String(req.body?.status || "RESOLVED").toUpperCase();
    const adminReply = String(req.body?.adminReply || "").trim();

    if (!["OPEN", "IN_PROGRESS", "RESOLVED"].includes(status)) {
      return res.status(400).json({ error: "Trạng thái không hợp lệ." });
    }

    const now = new Date().toLocaleString("vi-VN");
    const result = await runAsync(
      `UPDATE support_tickets
       SET status = ?, admin_reply = ?, updated_at = ?
       WHERE id = ?`,
      [status, adminReply, now, ticketId]
    );
    if (result.changes === 0) {
      return res.status(404).json({ error: "Không tìm thấy yêu cầu hỗ trợ." });
    }
    res.json({ message: "Đã cập nhật phản hồi hỗ trợ" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Backend SQLite đang chạy tại http://localhost:${PORT}`);
  console.log(`Trang Web Admin tại http://localhost:${PORT}/admin`);
  console.log("Tài khoản Admin mặc định: admin@gmail.com / admin123");
});