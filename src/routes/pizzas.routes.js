const { Router } = require('express');
const db = require('../db');
const { ApiError } = require('../middleware/errors');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/forbidden');

const router = Router();

function formatPizza(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    basePrice: Number(row.base_price),
    baseCookMinutes: Number(row.base_cook_minutes),
    status: { code: row.status_code, title: row.status_title },
    createdAt: row.created_at,
  };
}

// GET /api/v1/pizzas/statuses
router.get('/statuses', async (req, res, next) => {
  try {
    const rows = await db.query('SELECT code, title, sort_order FROM pizza_statuses ORDER BY sort_order ASC');
    return res.status(200).json({
      data: rows.map((r) => ({ code: r.code, title: r.title, sortOrder: Number(r.sort_order) })),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/pizzas/sizes
router.get('/sizes', async (req, res, next) => {
  try {
    const rows = await db.query('SELECT diameter_cm, price_factor, extra_minutes FROM pizza_sizes ORDER BY diameter_cm ASC');
    return res.status(200).json({
      data: rows.map((r) => ({
        diameterCm: Number(r.diameter_cm),
        priceFactor: Number(r.price_factor),
        extraMinutes: Number(r.extra_minutes),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/pizzas
router.get('/', async (req, res, next) => {
  try {
    const { status, search } = req.query;
    const conds = [];
    const params = [];
    if (status) {
      conds.push('p.status_code = ?');
      params.push(String(status).toUpperCase());
    }
    if (search) {
      conds.push('(LOWER(p.name) LIKE ? OR LOWER(p.description) LIKE ?)');
      const q = `%${String(search).toLowerCase()}%`;
      params.push(q, q);
    }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const rows = await db.query(
      `SELECT p.*, ps.title AS status_title FROM pizzas p JOIN pizza_statuses ps ON ps.code = p.status_code ${where} ORDER BY p.name ASC`,
      params
    );
    return res.status(200).json({ data: rows.map(formatPizza) });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/pizzas/:id
router.get('/:id', async (req, res, next) => {
  try {
    const rows = await db.query(
      'SELECT p.*, ps.title AS status_title FROM pizzas p JOIN pizza_statuses ps ON ps.code = p.status_code WHERE p.id = ?',
      [req.params.id]
    );
    if (!rows.length) {
      throw new ApiError(404, 'NOT_FOUND', 'Пицца не найдена');
    }
    return res.status(200).json({ data: formatPizza(rows[0]) });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/pizzas (ADMIN)
router.post('/', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { name, description, basePrice, baseCookMinutes, statusCode = 'ON_SALE' } = req.body || {};
    const details = [];
    if (typeof name !== 'string' || !name.trim()) details.push({ field: 'name', message: 'Название обязательно' });
    if (typeof description !== 'string' || !description.trim()) details.push({ field: 'description', message: 'Описание обязательно' });
    if (typeof basePrice !== 'number' || !Number.isFinite(basePrice) || basePrice <= 0) {
      details.push({ field: 'basePrice', message: 'Базовая цена должна быть больше 0' });
    }
    if (!Number.isInteger(baseCookMinutes) || baseCookMinutes < 1 || baseCookMinutes > 120) {
      details.push({ field: 'baseCookMinutes', message: 'Время приготовления — целое число от 1 до 120' });
    }
    if (details.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Некорректные данные пиццы', details);

    const stRows = await db.query('SELECT code FROM pizza_statuses WHERE code = ?', [statusCode]);
    if (!stRows.length) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Неизвестный статус пиццы', [{ field: 'statusCode', message: 'Допустимо: ON_SALE, PAUSED, ARCHIVED' }]);
    }

    const dup = await db.query('SELECT id FROM pizzas WHERE name = ?', [name.trim()]);
    if (dup.length) throw new ApiError(409, 'PIZZA_NAME_EXISTS', 'Пицца с таким названием уже существует');

    const id = db.newId();
    await db.execute(
      'INSERT INTO pizzas (id, name, description, base_price, base_cook_minutes, status_code) VALUES (?, ?, ?, ?, ?, ?)',
      [id, name.trim(), description.trim(), basePrice, baseCookMinutes, statusCode]
    );
    const [created] = await db.query(
      'SELECT p.*, ps.title AS status_title FROM pizzas p JOIN pizza_statuses ps ON ps.code = p.status_code WHERE p.id = ?',
      [id]
    );
    return res.status(201).json({ data: formatPizza(created) });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/pizzas/:id (ADMIN)
router.patch('/:id', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const existing = await db.query('SELECT * FROM pizzas WHERE id = ?', [req.params.id]);
    if (!existing.length) throw new ApiError(404, 'NOT_FOUND', 'Пицца не найдена');
    const cur = existing[0];
    const { name, description, basePrice, baseCookMinutes, statusCode } = req.body || {};

    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Название не может быть пустым');
    }
    if (basePrice !== undefined && (typeof basePrice !== 'number' || !Number.isFinite(basePrice) || basePrice <= 0)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Базовая цена должна быть больше 0');
    }
    if (baseCookMinutes !== undefined && (!Number.isInteger(baseCookMinutes) || baseCookMinutes < 1 || baseCookMinutes > 120)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Время приготовления — целое число от 1 до 120');
    }
    if (statusCode !== undefined) {
      const stRows = await db.query('SELECT code FROM pizza_statuses WHERE code = ?', [statusCode]);
      if (!stRows.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Неизвестный статус пиццы');
    }
    if (name && name.trim() !== cur.name) {
      const dup = await db.query('SELECT id FROM pizzas WHERE name = ?', [name.trim()]);
      if (dup.length) throw new ApiError(409, 'PIZZA_NAME_EXISTS', 'Пицца с таким названием уже существует');
    }

    await db.execute(
      'UPDATE pizzas SET name = ?, description = ?, base_price = ?, base_cook_minutes = ?, status_code = ? WHERE id = ?',
      [
        name !== undefined ? name.trim() : cur.name,
        description !== undefined ? String(description).trim() : cur.description,
        basePrice !== undefined ? basePrice : cur.base_price,
        baseCookMinutes !== undefined ? baseCookMinutes : cur.base_cook_minutes,
        statusCode !== undefined ? statusCode : cur.status_code,
        cur.id,
      ]
    );
    const [updated] = await db.query(
      'SELECT p.*, ps.title AS status_title FROM pizzas p JOIN pizza_statuses ps ON ps.code = p.status_code WHERE p.id = ?',
      [cur.id]
    );
    return res.status(200).json({ data: formatPizza(updated) });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/v1/pizzas/:id (ADMIN)
router.delete('/:id', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const existing = await db.query('SELECT id FROM pizzas WHERE id = ?', [req.params.id]);
    if (!existing.length) throw new ApiError(404, 'NOT_FOUND', 'Пицца не найдена');
    const used = await db.query('SELECT id FROM order_items WHERE pizza_id = ? LIMIT 1', [req.params.id]);
    if (used.length) {
      throw new ApiError(409, 'PIZZA_IN_USE', 'Нельзя удалить пиццу, которая используется в заказах');
    }
    await db.execute('DELETE FROM pizzas WHERE id = ?', [req.params.id]);
    return res.status(200).json({ data: { deleted: true, id: req.params.id } });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
