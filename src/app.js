const fs = require('fs');
const path = require('path');
const express = require('express');
const yaml = require('js-yaml');
const swaggerUi = require('swagger-ui-express');
const config = require('./config');
const db = require('./db');
const { createRateLimiter } = require('./middleware/rateLimit');
const { notFound, errorHandler } = require('./middleware/errors');

const romanRoutes = require('./routes/roman.routes');
const authRoutes = require('./routes/auth.routes');
const pizzasRoutes = require('./routes/pizzas.routes');
const ordersRoutes = require('./routes/orders.routes');
const usersRoutes = require('./routes/users.routes');

const app = express();

app.set('trust proxy', config.trustProxy);
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// ЛР5: healthcheck для Docker и Render
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1 AS ok');
    return res.status(200).json({
      status: 'ok',
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      db: db.getDbInfo(),
    });
  } catch (err) {
    return res.status(503).json({
      status: 'error',
      timestamp: new Date().toISOString(),
      message: err.message,
    });
  }
});

// Документация OpenAPI (Swagger UI на /docs и исходник на /openapi.yaml)
const openapiPath = path.join(__dirname, '..', 'openapi.yaml');
app.get('/openapi.yaml', (req, res) => {
  res.type('text/yaml; charset=utf-8').sendFile(openapiPath);
});
if (fs.existsSync(openapiPath)) {
  const openapiDoc = yaml.load(fs.readFileSync(openapiPath, 'utf8'));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDoc));
}

// Middleware 429 TOO MANY REQUESTS (ручная реализация)
const globalLimiter = createRateLimiter({ windowMs: config.rateWindowMs, max: config.rateMax, keyPrefix: 'api' });
const authLimiter = createRateLimiter({ windowMs: config.rateWindowMs, max: config.rateAuthMax, keyPrefix: 'auth' });
app.use('/api/v1', globalLimiter);

// ЛР3: вариант 27 — перевод числа в римскую запись
app.use('/api/v1/roman', romanRoutes);

// ЛР4: серверное ПО пиццерии
app.use('/api/v1/auth', authLimiter, authRoutes);
app.use('/api/v1/pizzas', pizzasRoutes);
app.use('/api/v1/orders', ordersRoutes);
app.use('/api/v1/users', usersRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
