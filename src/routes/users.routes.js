const { Router } = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { ApiError } = require('../middleware/errors');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/forbidden');

const router = Router();

// GET /api/v1/users (OPERATOR, ADMIN)
router.get('/', authenticate, requireRole('OPERATOR', 'ADMIN'), async (req, res, next) => {
  try {
    const { role, search } = req.query;
    const conds = [];
    const params = [];
    if (req.user.role === 'OPERATOR') {
      conds.push("role = 'USER'");
    } else if (role) {
      conds.push('role = ?');
      params.push(String(role).toUpperCase());
    }
    if (search) {
      conds.push('(LOWER(email) LIKE ? OR LOWER(full_name) LIKE ?)');
      const q = `%${String(search).toLowerCase()}%`;
      params.push(q, q);
    }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const rows = await db.query(
      `SELECT id, email, full_name, role, phone, delivery_address, email_confirmed, is_blocked, created_at FROM accounts ${where} ORDER BY created_at DESC`,
      params
    );
    return res.status(200).json({
      data: rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        role: r.role,
        phone: r.phone || null,
        deliveryAddress: r.delivery_address || null,
        emailConfirmed: Boolean(r.email_confirmed),
        isBlocked: Boolean(r.is_blocked),
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/users/operators (ADMIN)
router.post('/operators', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { email, password, fullName, phone } = req.body || {};
    if (typeof email !== 'string' || !email.includes('@') || typeof password !== 'string' || password.length < 8 || typeof fullName !== 'string' || !fullName.trim()) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Укажите корректные email, password (от 8 символов) и fullName');
    }
    const normEmail = email.trim().toLowerCase();
    const dup = await db.query('SELECT id FROM accounts WHERE email = ?', [normEmail]);
    if (dup.length) throw new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'Email уже занят');

    const id = db.newId();
    const hash = await bcrypt.hash(password, 8);
    await db.execute(
      'INSERT INTO accounts (id, email, password_hash, full_name, role, phone, email_confirmed, is_logged_in, is_blocked) VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0)',
      [id, normEmail, hash, fullName.trim(), 'OPERATOR', phone || null]
    );
    const [row] = await db.query('SELECT id, email, full_name, role, phone, email_confirmed, is_blocked, created_at FROM accounts WHERE id = ?', [id]);
    return res.status(201).json({
      data: {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        phone: row.phone || null,
        emailConfirmed: Boolean(row.email_confirmed),
        isBlocked: Boolean(row.is_blocked),
        createdAt: row.created_at,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/users/:id/block (ADMIN)
router.patch('/:id/block', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { isBlocked } = req.body || {};
    if (typeof isBlocked !== 'boolean') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Поле isBlocked должно быть boolean');
    }
    const rows = await db.query('SELECT id, role FROM accounts WHERE id = ?', [req.params.id]);
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Пользователь не найден');
    if (rows[0].role === 'ADMIN') {
      throw new ApiError(403, 'FORBIDDEN', 'Нельзя заблокировать администратора');
    }
    await db.execute('UPDATE accounts SET is_blocked = ?, is_logged_in = ? WHERE id = ?', [
      isBlocked ? 1 : 0,
      isBlocked ? 0 : 1,
      req.params.id,
    ]);
    return res.status(200).json({ data: { id: req.params.id, isBlocked } });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/users/stats (ADMIN)
router.get('/stats', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const [acc] = await db.query('SELECT COUNT(*) AS cnt FROM accounts');
    const [piz] = await db.query('SELECT COUNT(*) AS cnt FROM pizzas');
    const [ord] = await db.query('SELECT COUNT(*) AS cnt, COALESCE(SUM(total_price), 0) AS revenue FROM orders');
    const byStatus = await db.query('SELECT status_code, COUNT(*) AS cnt FROM orders GROUP BY status_code');
    return res.status(200).json({
      data: {
        accountsCount: Number(acc.cnt),
        pizzasCount: Number(piz.cnt),
        ordersCount: Number(ord.cnt),
        totalRevenue: Number(ord.revenue),
        ordersByStatus: byStatus.map((r) => ({ status: r.status_code, count: Number(r.cnt) })),
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
