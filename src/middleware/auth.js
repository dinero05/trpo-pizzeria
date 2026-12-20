const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db');
const { ApiError } = require('./errors');

async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Требуется заголовок Authorization: Bearer <token>'));
    }
    const token = header.slice(7).trim();
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Недействительный или истёкший токен авторизации'));
    }
    const rows = await db.query(
      'SELECT id, email, full_name, role, phone, delivery_address, email_confirmed, is_logged_in, is_blocked FROM accounts WHERE id = ?',
      [payload.sub]
    );
    if (!rows.length) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Учётная запись не найдена'));
    }
    const acc = rows[0];
    if (acc.is_blocked) {
      return next(new ApiError(403, 'ACCOUNT_BLOCKED', 'Учётная запись заблокирована администратором'));
    }
    if (!acc.is_logged_in) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Сессия завершена, выполните повторный вход'));
    }
    req.user = {
      id: acc.id,
      email: acc.email,
      fullName: acc.full_name,
      role: acc.role,
      phone: acc.phone,
      deliveryAddress: acc.delivery_address,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { authenticate };
