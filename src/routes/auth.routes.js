const { Router } = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const config = require('../config');
const { ApiError } = require('../middleware/errors');
const { authenticate } = require('../middleware/auth');

const router = Router();
const PHONE_RE = /^\+375\d{9}$/;

function formatAccount(row) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    phone: row.phone || null,
    deliveryAddress: row.delivery_address || null,
    emailConfirmed: Boolean(row.email_confirmed),
    isBlocked: Boolean(row.is_blocked),
    createdAt: row.created_at,
  };
}

function issueToken(acc) {
  return jwt.sign({ sub: acc.id, role: acc.role, email: acc.email }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

// POST /api/v1/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const { email, password, fullName, phone, deliveryAddress } = req.body || {};
    const details = [];
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      details.push({ field: 'email', message: 'Укажите корректный email' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      details.push({ field: 'password', message: 'Пароль должен быть не короче 8 символов' });
    }
    if (typeof fullName !== 'string' || !fullName.trim()) {
      details.push({ field: 'fullName', message: 'Укажите ФИО' });
    }
    if (phone !== undefined && phone !== null && phone !== '' && !PHONE_RE.test(String(phone))) {
      details.push({ field: 'phone', message: 'Телефон должен быть в формате +375XXXXXXXXX' });
    }
    if (details.length) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Некорректные данные регистрации', details);
    }

    const normEmail = email.trim().toLowerCase();
    const existing = await db.query('SELECT id FROM accounts WHERE email = ?', [normEmail]);
    if (existing.length) {
      throw new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'Пользователь с таким email уже существует');
    }

    const id = db.newId();
    const hash = await bcrypt.hash(password, 8);
    await db.execute(
      'INSERT INTO accounts (id, email, password_hash, full_name, role, phone, delivery_address, email_confirmed, is_logged_in, is_blocked) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 0)',
      [id, normEmail, hash, fullName.trim(), 'USER', phone || null, deliveryAddress ? String(deliveryAddress).trim() : null]
    );

    const [created] = await db.query('SELECT * FROM accounts WHERE id = ?', [id]);
    const token = issueToken(created);
    return res.status(201).json({ data: { token, user: formatAccount(created) } });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Поля email и password обязательны');
    }
    const normEmail = email.trim().toLowerCase();
    const rows = await db.query('SELECT * FROM accounts WHERE email = ?', [normEmail]);
    if (!rows.length) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Неверный email или пароль');
    }
    const acc = rows[0];
    if (acc.is_blocked) {
      throw new ApiError(403, 'ACCOUNT_BLOCKED', 'Учётная запись заблокирована администратором');
    }
    const ok = await bcrypt.compare(password, acc.password_hash);
    if (!ok) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Неверный email или пароль');
    }
    await db.execute('UPDATE accounts SET is_logged_in = 1 WHERE id = ?', [acc.id]);
    const token = issueToken(acc);
    return res.status(200).json({ data: { token, user: formatAccount(acc) } });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/auth/logout
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    await db.execute('UPDATE accounts SET is_logged_in = 0 WHERE id = ?', [req.user.id]);
    return res.status(200).json({ data: { message: 'Выход выполнен' } });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/auth/me
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const [row] = await db.query('SELECT * FROM accounts WHERE id = ?', [req.user.id]);
    return res.status(200).json({ data: formatAccount(row) });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/auth/me
router.patch('/me', authenticate, async (req, res, next) => {
  try {
    const { fullName, phone, deliveryAddress } = req.body || {};
    const details = [];
    if (fullName !== undefined && (typeof fullName !== 'string' || !fullName.trim())) {
      details.push({ field: 'fullName', message: 'ФИО не может быть пустым' });
    }
    if (phone !== undefined && phone !== null && phone !== '' && !PHONE_RE.test(String(phone))) {
      details.push({ field: 'phone', message: 'Телефон должен быть в формате +375XXXXXXXXX' });
    }
    if (details.length) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Некорректные данные профиля', details);
    }
    const [cur] = await db.query('SELECT * FROM accounts WHERE id = ?', [req.user.id]);
    const nextName = fullName !== undefined ? fullName.trim() : cur.full_name;
    const nextPhone = phone !== undefined ? (phone || null) : cur.phone;
    const nextAddr = deliveryAddress !== undefined ? (deliveryAddress ? String(deliveryAddress).trim() : null) : cur.delivery_address;
    await db.execute('UPDATE accounts SET full_name = ?, phone = ?, delivery_address = ? WHERE id = ?', [
      nextName, nextPhone, nextAddr, req.user.id,
    ]);
    const [updated] = await db.query('SELECT * FROM accounts WHERE id = ?', [req.user.id]);
    return res.status(200).json({ data: formatAccount(updated) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
