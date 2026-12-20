const { Router } = require('express');
const db = require('../db');
const { ApiError } = require('../middleware/errors');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/forbidden');

const router = Router();
const PHONE_RE = /^\+375\d{9}$/;

const ALLOWED_TRANSITIONS = {
  ACCEPTED: ['COOKING', 'CANCELLED'],
  COOKING: ['ASSEMBLED', 'CANCELLED'],
  ASSEMBLED: ['DELIVERING'],
  DELIVERING: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

async function recalculateOrder(orderId) {
  const rows = await db.query(
    `SELECT oi.quantity, oi.item_price, p.base_cook_minutes, ps.extra_minutes
     FROM order_items oi
     JOIN pizzas p ON p.id = oi.pizza_id
     JOIN pizza_sizes ps ON ps.diameter_cm = oi.size_cm
     WHERE oi.order_id = ?`,
    [orderId]
  );
  if (!rows.length) {
    await db.execute('UPDATE orders SET total_price = 0, cook_minutes = NULL WHERE id = ?', [orderId]);
    return;
  }
  let totalPrice = 0;
  let cookMinutes = 0;
  for (const r of rows) {
    totalPrice += Number(r.item_price);
    cookMinutes += (Number(r.base_cook_minutes) + Number(r.extra_minutes)) * Number(r.quantity);
  }
  await db.execute('UPDATE orders SET total_price = ?, cook_minutes = ? WHERE id = ?', [totalPrice, cookMinutes, orderId]);
}

async function getOrderFull(orderId) {
  const rows = await db.query(
    `SELECT o.*, os.title AS status_title
     FROM orders o
     JOIN order_statuses os ON os.code = o.status_code
     WHERE o.id = ?`,
    [orderId]
  );
  if (!rows.length) return null;
  const o = rows[0];
  const items = await db.query(
    `SELECT oi.*, p.name AS pizza_name
     FROM order_items oi
     JOIN pizzas p ON p.id = oi.pizza_id
     WHERE oi.order_id = ?
     ORDER BY oi.created_at ASC`,
    [orderId]
  );
  return {
    id: o.id,
    accountId: o.account_id,
    status: { code: o.status_code, title: o.status_title },
    phone: o.phone,
    deliveryAddress: o.delivery_address,
    comment: o.comment || null,
    totalPrice: Number(o.total_price),
    // По ТЗ время приготовления показывается только в статусе COOKING
    cookMinutes: o.status_code === 'COOKING' && o.cook_minutes !== null ? Number(o.cook_minutes) : null,
    items: items.map((i) => ({
      id: i.id,
      orderId: i.order_id,
      pizzaId: i.pizza_id,
      pizzaName: i.pizza_name,
      sizeCm: Number(i.size_cm),
      quantity: Number(i.quantity),
      itemPrice: Number(i.item_price),
    })),
    createdAt: o.created_at,
  };
}

function assertOrderAccess(order, user) {
  if (user.role === 'USER' && order.account_id !== user.id) {
    throw new ApiError(403, 'FORBIDDEN', 'Нет доступа к чужому заказу');
  }
}

function assertOrderEditable(order, user) {
  const allowed = user.role === 'USER' ? ['ACCEPTED'] : ['ACCEPTED', 'COOKING'];
  if (!allowed.includes(order.status_code)) {
    throw new ApiError(409, 'ORDER_NOT_EDITABLE', `Редактирование заказа в статусе ${order.status_code} запрещено`);
  }
}

// GET /api/v1/orders/statuses
router.get('/statuses', async (req, res, next) => {
  try {
    const rows = await db.query('SELECT code, title, sort_order, is_final FROM order_statuses ORDER BY sort_order ASC');
    return res.status(200).json({
      data: rows.map((r) => ({
        code: r.code,
        title: r.title,
        sortOrder: Number(r.sort_order),
        isFinal: Boolean(r.is_final),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/orders
router.get('/', authenticate, async (req, res, next) => {
  try {
    const { status } = req.query;
    const conds = [];
    const params = [];
    if (req.user.role === 'USER') {
      conds.push('o.account_id = ?');
      params.push(req.user.id);
    }
    if (status) {
      conds.push('o.status_code = ?');
      params.push(String(status).toUpperCase());
    }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const rows = await db.query(`SELECT o.id FROM orders o ${where} ORDER BY o.created_at DESC`, params);
    const list = [];
    for (const r of rows) {
      list.push(await getOrderFull(r.id));
    }
    return res.status(200).json({ data: list });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/orders/:id
router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const rows = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Заказ не найден');
    assertOrderAccess(rows[0], req.user);
    const full = await getOrderFull(rows[0].id);
    return res.status(200).json({ data: full });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/orders
router.post('/', authenticate, requireRole('USER', 'OPERATOR', 'ADMIN'), async (req, res, next) => {
  try {
    const { phone, deliveryAddress, comment, items = [], accountId } = req.body || {};
    const details = [];
    const resolvedPhone = phone || req.user.phone;
    const resolvedAddress = deliveryAddress || req.user.deliveryAddress;

    if (!resolvedPhone || !PHONE_RE.test(String(resolvedPhone))) {
      details.push({ field: 'phone', message: 'Телефон обязателен в формате +375XXXXXXXXX' });
    }
    if (!resolvedAddress || !String(resolvedAddress).trim()) {
      details.push({ field: 'deliveryAddress', message: 'Адрес доставки обязателен' });
    }
    if (!Array.isArray(items)) {
      details.push({ field: 'items', message: 'items должен быть массивом' });
    }
    if (details.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Некорректные данные заказа', details);

    const targetAccountId = req.user.role === 'USER' ? req.user.id : (accountId || req.user.id);
    const orderId = db.newId();
    await db.execute(
      'INSERT INTO orders (id, account_id, status_code, phone, delivery_address, comment, total_price, cook_minutes) VALUES (?, ?, ?, ?, ?, ?, 0, NULL)',
      [orderId, targetAccountId, 'ACCEPTED', String(resolvedPhone), String(resolvedAddress).trim(), comment ? String(comment).trim() : null]
    );

    for (const it of items) {
      const { pizzaId, sizeCm = 30, quantity = 1 } = it || {};
      const pRows = await db.query('SELECT * FROM pizzas WHERE id = ?', [pizzaId]);
      if (!pRows.length) throw new ApiError(404, 'NOT_FOUND', `Пицца ${pizzaId} не найдена`);
      if (pRows[0].status_code !== 'ON_SALE') {
        throw new ApiError(409, 'PIZZA_NOT_AVAILABLE', `Пицца «${pRows[0].name}» недоступна для заказа`);
      }
      const sRows = await db.query('SELECT * FROM pizza_sizes WHERE diameter_cm = ?', [Number(sizeCm)]);
      if (!sRows.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Размер пиццы должен быть 25, 30 или 35');
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Количество должно быть целым от 1 до 20');
      }
      const itemPrice = Math.round(Number(pRows[0].base_price) * Number(sRows[0].price_factor) * quantity);
      await db.execute(
        'INSERT INTO order_items (id, order_id, pizza_id, size_cm, quantity, item_price) VALUES (?, ?, ?, ?, ?, ?)',
        [db.newId(), orderId, pizzaId, Number(sizeCm), quantity, itemPrice]
      );
    }

    await recalculateOrder(orderId);
    const full = await getOrderFull(orderId);
    return res.status(201).json({ data: full });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/orders/:id/status (OPERATOR, ADMIN)
router.patch('/:id/status', authenticate, requireRole('OPERATOR', 'ADMIN'), async (req, res, next) => {
  try {
    const { statusCode } = req.body || {};
    if (typeof statusCode !== 'string' || !statusCode.trim()) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Поле statusCode обязательно');
    }
    const target = statusCode.trim().toUpperCase();
    const stRows = await db.query('SELECT code FROM order_statuses WHERE code = ?', [target]);
    if (!stRows.length) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Неизвестный статус заказа');
    }
    const rows = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Заказ не найден');
    const order = rows[0];

    const allowed = ALLOWED_TRANSITIONS[order.status_code] || [];
    if (!allowed.includes(target)) {
      throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Переход из ${order.status_code} в ${target} не разрешён`);
    }
    if (target === 'COOKING') {
      const cnt = await db.query('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ?', [order.id]);
      if (Number(cnt[0].c) === 0) {
        throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'Нельзя перевести пустой заказ в статус «готовится»');
      }
    }

    await db.execute('UPDATE orders SET status_code = ? WHERE id = ?', [target, order.id]);
    const full = await getOrderFull(order.id);
    return res.status(200).json({ data: full });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/orders/:id/cancel (USER own in ACCEPTED)
router.post('/:id/cancel', authenticate, requireRole('USER', 'OPERATOR', 'ADMIN'), async (req, res, next) => {
  try {
    const rows = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Заказ не найден');
    const order = rows[0];
    assertOrderAccess(order, req.user);
    if (order.status_code !== 'ACCEPTED') {
      throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'Отменить можно только заказ в статусе «принят»');
    }
    await db.execute('UPDATE orders SET status_code = ? WHERE id = ?', ['CANCELLED', order.id]);
    const full = await getOrderFull(order.id);
    return res.status(200).json({ data: full });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/orders/:id/items
router.post('/:id/items', authenticate, async (req, res, next) => {
  try {
    const rows = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Заказ не найден');
    const order = rows[0];
    assertOrderAccess(order, req.user);
    assertOrderEditable(order, req.user);

    const { pizzaId, sizeCm = 30, quantity = 1 } = req.body || {};
    const pRows = await db.query('SELECT * FROM pizzas WHERE id = ?', [pizzaId]);
    if (!pRows.length) throw new ApiError(404, 'NOT_FOUND', 'Пицца не найдена');
    if (pRows[0].status_code !== 'ON_SALE') {
      throw new ApiError(409, 'PIZZA_NOT_AVAILABLE', 'Пицца недоступна для заказа');
    }
    const sRows = await db.query('SELECT * FROM pizza_sizes WHERE diameter_cm = ?', [Number(sizeCm)]);
    if (!sRows.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Допустимые размеры: 25, 30, 35');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Количество должно быть от 1 до 20');
    }

    const itemPrice = Math.round(Number(pRows[0].base_price) * Number(sRows[0].price_factor) * quantity);
    await db.execute(
      'INSERT INTO order_items (id, order_id, pizza_id, size_cm, quantity, item_price) VALUES (?, ?, ?, ?, ?, ?)',
      [db.newId(), order.id, pizzaId, Number(sizeCm), quantity, itemPrice]
    );
    await recalculateOrder(order.id);
    const full = await getOrderFull(order.id);
    return res.status(201).json({ data: full });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/v1/orders/:id/items/:itemId
router.delete('/:id/items/:itemId', authenticate, async (req, res, next) => {
  try {
    const rows = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Заказ не найден');
    const order = rows[0];
    assertOrderAccess(order, req.user);
    assertOrderEditable(order, req.user);

    const itemRows = await db.query('SELECT id FROM order_items WHERE id = ? AND order_id = ?', [req.params.itemId, order.id]);
    if (!itemRows.length) throw new ApiError(404, 'NOT_FOUND', 'Позиция заказа не найдена');

    await db.execute('DELETE FROM order_items WHERE id = ?', [req.params.itemId]);
    await recalculateOrder(order.id);
    const full = await getOrderFull(order.id);
    return res.status(200).json({ data: full });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
