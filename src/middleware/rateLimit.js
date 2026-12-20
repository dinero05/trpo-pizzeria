const config = require('../config');

// Ручная реализация middleware 429 TOO MANY REQUESTS (без сторонних библиотек)
// Алгоритм: фиксированное окно (fixed window) по IP-адресу клиента
const buckets = new Map();

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function createRateLimiter({ windowMs = config.rateWindowMs, max = config.rateMax, keyPrefix = 'global' } = {}) {
  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = `${keyPrefix}:${getClientIp(req)}`;
    let entry = buckets.get(key);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const resetSec = Math.ceil((entry.resetAt - now) / 1000);

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, resetSec)));
      return res.status(429).json({
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: `Превышен лимит запросов (${max} за ${Math.round(windowMs / 1000)} сек.). Повторите позже.`,
          details: [{ field: 'rateLimit', message: `Повторите через ${Math.max(1, resetSec)} сек.` }],
        },
      });
    }

    // Периодическая очистка устаревших записей
    if (buckets.size > 1000) {
      for (const [k, v] of buckets.entries()) {
        if (now >= v.resetAt) buckets.delete(k);
      }
    }

    return next();
  };
}

function resetRateLimiter() {
  buckets.clear();
}

module.exports = { createRateLimiter, resetRateLimiter };
