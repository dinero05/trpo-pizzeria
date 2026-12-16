const path = require('path');
const express = require('express');
const romanRoutes = require('./routes/roman.routes');
const { notFound, errorHandler } = require('./middleware/errors');

const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// ЛР3: вариант 27 — перевод числа в римскую запись
app.use('/api/v1/roman', romanRoutes);

// Здесь в ЛР4 появятся маршруты пиццерии: /api/v1/auth, /api/v1/pizzas, /api/v1/orders ...

app.use(notFound);
app.use(errorHandler);

module.exports = app;
