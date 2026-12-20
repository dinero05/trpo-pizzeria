const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config');

let clientType = config.dbClient;
let mysqlPool = null;
let sqliteDb = null;
let initialized = false;

const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS pizza_statuses (
  code TEXT NOT NULL PRIMARY KEY,
  title TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS order_statuses (
  code TEXT NOT NULL PRIMARY KEY,
  title TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL UNIQUE,
  is_final INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pizza_sizes (
  diameter_cm INTEGER NOT NULL PRIMARY KEY,
  price_factor REAL NOT NULL,
  extra_minutes INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT NOT NULL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  phone TEXT,
  delivery_address TEXT,
  email_confirmed INTEGER NOT NULL DEFAULT 1,
  is_logged_in INTEGER NOT NULL DEFAULT 0,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS pizzas (
  id TEXT NOT NULL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  base_price REAL NOT NULL,
  base_cook_minutes INTEGER NOT NULL,
  status_code TEXT NOT NULL DEFAULT 'ON_SALE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (status_code) REFERENCES pizza_statuses(code)
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT NOT NULL PRIMARY KEY,
  account_id TEXT NOT NULL,
  status_code TEXT NOT NULL DEFAULT 'ACCEPTED',
  phone TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  comment TEXT,
  total_price REAL NOT NULL DEFAULT 0,
  cook_minutes INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (account_id) REFERENCES accounts(id),
  FOREIGN KEY (status_code) REFERENCES order_statuses(code)
);
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT NOT NULL PRIMARY KEY,
  order_id TEXT NOT NULL,
  pizza_id TEXT NOT NULL,
  size_cm INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  item_price REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (pizza_id) REFERENCES pizzas(id),
  FOREIGN KEY (size_cm) REFERENCES pizza_sizes(diameter_cm)
);
`;

function persistSqlite() {
  if (!sqliteDb || !config.sqlitePath) return;
  const dir = path.dirname(config.sqlitePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const data = sqliteDb.export();
  fs.writeFileSync(config.sqlitePath, Buffer.from(data));
}

async function seedIfEmpty() {
  const existing = await query('SELECT COUNT(*) AS cnt FROM accounts');
  if (Number(existing[0].cnt) > 0) return;

  const pizzaStatuses = [
    ['ON_SALE', 'в продаже', 1],
    ['PAUSED', 'временно недоступна', 2],
    ['ARCHIVED', 'снята с продажи', 3],
  ];
  for (const [code, title, sort] of pizzaStatuses) {
    await execute('INSERT INTO pizza_statuses (code, title, sort_order) VALUES (?, ?, ?)', [code, title, sort]);
  }

  const orderStatuses = [
    ['ACCEPTED', 'принят', 1, 0],
    ['COOKING', 'готовится', 2, 0],
    ['ASSEMBLED', 'собран', 3, 0],
    ['DELIVERING', 'в доставке', 4, 0],
    ['COMPLETED', 'доставлен', 5, 1],
    ['CANCELLED', 'отменён', 6, 1],
  ];
  for (const [code, title, sort, fin] of orderStatuses) {
    await execute('INSERT INTO order_statuses (code, title, sort_order, is_final) VALUES (?, ?, ?, ?)', [code, title, sort, fin]);
  }

  const sizes = [
    [25, 1.0, 0],
    [30, 1.3, 4],
    [35, 1.6, 8],
  ];
  for (const [d, f, m] of sizes) {
    await execute('INSERT INTO pizza_sizes (diameter_cm, price_factor, extra_minutes) VALUES (?, ?, ?)', [d, f, m]);
  }

  const adminId = '00000000-0000-4000-8000-000000000001';
  const operId  = '00000000-0000-4000-8000-000000000002';
  const userId  = '00000000-0000-4000-8000-000000000003';

  const accounts = [
    [adminId, 'admin@pizzeria.by', bcrypt.hashSync('Admin12345!', 8), 'Мороз Дмитрий Александрович', 'ADMIN', '+375291111111', 'г. Минск, ул. Казинца, д. 21/3', 1, 0, 0],
    [operId, 'operator@pizzeria.by', bcrypt.hashSync('Oper12345!', 8), 'Петрова Анна Сергеевна', 'OPERATOR', '+375292222222', null, 1, 0, 0],
    [userId, 'user@pizzeria.by', bcrypt.hashSync('User12345!', 8), 'Иванов Иван Иванович', 'USER', '+375293333333', 'г. Минск, пр. Независимости, д. 58, кв. 12', 1, 0, 0],
  ];
  for (const a of accounts) {
    await execute(
      'INSERT INTO accounts (id, email, password_hash, full_name, role, phone, delivery_address, email_confirmed, is_logged_in, is_blocked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      a
    );
  }

  const p1 = '10000000-0000-4000-8000-000000000001';
  const p2 = '10000000-0000-4000-8000-000000000002';
  const p3 = '10000000-0000-4000-8000-000000000003';
  const p4 = '10000000-0000-4000-8000-000000000004';
  const pizzas = [
    [p1, 'Маргарита', 'Томатный соус, сыр моцарелла, свежий базилик', 20.0, 8, 'ON_SALE'],
    [p2, 'Пепперони', 'Томатный соус, моцарелла, острая колбаса пепперони', 24.0, 10, 'ON_SALE'],
    [p3, 'Четыре сыра', 'Сливочный соус, моцарелла, чеддер, пармезан, дорблю', 27.0, 11, 'ON_SALE'],
    [p4, 'Гавайская', 'Томатный соус, моцарелла, куриное филе, ананасы', 23.0, 10, 'PAUSED'],
  ];
  for (const p of pizzas) {
    await execute(
      'INSERT INTO pizzas (id, name, description, base_price, base_cook_minutes, status_code) VALUES (?, ?, ?, ?, ?, ?)',
      p
    );
  }

  const ord1 = '20000000-0000-4000-8000-000000000001';
  const ord2 = '20000000-0000-4000-8000-000000000002';
  await execute(
    'INSERT INTO orders (id, account_id, status_code, phone, delivery_address, comment, total_price, cook_minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [ord1, userId, 'COOKING', '+375293333333', 'г. Минск, пр. Независимости, д. 58, кв. 12', 'Без лука, пожалуйста', 76.0, 34]
  );
  await execute(
    'INSERT INTO order_items (id, order_id, pizza_id, size_cm, quantity, item_price) VALUES (?, ?, ?, ?, ?, ?)',
    ['30000000-0000-4000-8000-000000000001', ord1, p1, 30, 2, 52.0]
  );
  await execute(
    'INSERT INTO order_items (id, order_id, pizza_id, size_cm, quantity, item_price) VALUES (?, ?, ?, ?, ?, ?)',
    ['30000000-0000-4000-8000-000000000002', ord1, p2, 25, 1, 24.0]
  );
  await execute(
    'INSERT INTO orders (id, account_id, status_code, phone, delivery_address, comment, total_price, cook_minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [ord2, userId, 'ACCEPTED', '+375293333333', 'г. Минск, ул. Притыцкого, д. 29', 'Позвонить за 5 минут', 27.0, 11]
  );
  await execute(
    'INSERT INTO order_items (id, order_id, pizza_id, size_cm, quantity, item_price) VALUES (?, ?, ?, ?, ?, ?)',
    ['30000000-0000-4000-8000-000000000003', ord2, p3, 25, 1, 27.0]
  );
  persistSqlite();
}

async function initDb({ forceReset = false } = {}) {
  if (initialized && !forceReset) return;
  if (forceReset && sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
    initialized = false;
  }

  if (clientType === 'mysql') {
    const mysql = require('mysql2/promise');
    mysqlPool = config.mysqlUrl
      ? mysql.createPool(config.mysqlUrl)
      : mysql.createPool({
          host: config.dbHost,
          port: config.dbPort,
          user: config.dbUser,
          password: config.dbPassword,
          database: config.dbName,
          waitForConnections: true,
          connectionLimit: 10,
        });
    await mysqlPool.query('SELECT 1');
    initialized = true;
    await seedIfEmpty();
    return;
  }

  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();
  if (!forceReset && config.sqlitePath && fs.existsSync(config.sqlitePath)) {
    const buf = fs.readFileSync(config.sqlitePath);
    sqliteDb = new SQL.Database(buf);
  } else {
    sqliteDb = new SQL.Database();
  }
  sqliteDb.run('PRAGMA foreign_keys = ON;');
  sqliteDb.run(SQLITE_SCHEMA);
  initialized = true;
  await seedIfEmpty();
}

async function query(sql, params = []) {
  if (!initialized) await initDb();
  if (clientType === 'mysql') {
    const [rows] = await mysqlPool.execute(sql, params);
    return rows;
  }
  const stmt = sqliteDb.prepare(sql);
  try {
    stmt.bind(params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v)));
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

async function execute(sql, params = []) {
  if (!initialized) await initDb();
  if (clientType === 'mysql') {
    const [result] = await mysqlPool.execute(sql, params);
    return { affectedRows: result.affectedRows };
  }
  const clean = params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
  sqliteDb.run(sql, clean);
  const changes = sqliteDb.getRowsModified();
  persistSqlite();
  return { affectedRows: changes };
}

function newId() {
  return crypto.randomUUID();
}

function getDbInfo() {
  return { client: clientType, initialized };
}

async function closeDb() {
  if (mysqlPool) {
    await mysqlPool.end();
    mysqlPool = null;
  }
  if (sqliteDb) {
    persistSqlite();
    sqliteDb.close();
    sqliteDb = null;
  }
  initialized = false;
}

module.exports = { initDb, query, execute, newId, getDbInfo, closeDb };
