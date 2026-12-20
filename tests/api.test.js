const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../src/app');
const db = require('../src/db');
const { resetRateLimiter } = require('../src/middleware/rateLimit');

let server;
let baseUrl;

async function req(method, path, { body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, json, text };
}

async function login(email, password) {
  resetRateLimiter();
  const r = await req('POST', '/api/v1/auth/login', { body: { email, password } });
  assert.equal(r.status, 200);
  return r.json.data.token;
}

test.before(async () => {
  await db.initDb({ forceReset: true });
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.closeDb();
});

test.beforeEach(() => {
  resetRateLimiter();
});

test('OpenAPI YAML и Swagger UI доступны', async () => {
  const y = await req('GET', '/openapi.yaml');
  assert.equal(y.status, 200);
  assert.match(y.text, /openapi: 3.0.3/);

  const d = await req('GET', '/docs/');
  assert.equal(d.status, 200);
  assert.match(d.text, /swagger/i);
});

test('Публичное меню: справочники и список пицц', async () => {
  const st = await req('GET', '/api/v1/pizzas/statuses');
  assert.equal(st.status, 200);
  assert.equal(st.json.data.length, 3);

  const sz = await req('GET', '/api/v1/pizzas/sizes');
  assert.equal(sz.status, 200);
  assert.equal(sz.json.data.length, 3);

  const list = await req('GET', '/api/v1/pizzas?status=ON_SALE');
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 3);
});

test('Регистрация, вход, профиль и выход (JWT + сессия в БД)', async () => {
  const reg = await req('POST', '/api/v1/auth/register', {
    body: {
      email: 'newclient@pizzeria.by',
      password: 'Password123!',
      fullName: 'Сидоров Пётр',
      phone: '+375295556677',
      deliveryAddress: 'г. Минск, ул. Немига, 5',
    },
  });
  assert.equal(reg.status, 201);
  const token = reg.json.data.token;
  assert.equal(reg.json.data.user.role, 'USER');

  const me = await req('GET', '/api/v1/auth/me', { token });
  assert.equal(me.status, 200);
  assert.equal(me.json.data.email, 'newclient@pizzeria.by');

  const out = await req('POST', '/api/v1/auth/logout', { token });
  assert.equal(out.status, 200);

  // После logout токен больше не действует
  const after = await req('GET', '/api/v1/auth/me', { token });
  assert.equal(after.status, 401);
});

test('Middleware 403 FORBIDDEN: USER и OPERATOR не могут создавать пиццу, ADMIN может', async () => {
  const userTok = await login('user@pizzeria.by', 'User12345!');
  const operTok = await login('operator@pizzeria.by', 'Oper12345!');
  const adminTok = await login('admin@pizzeria.by', 'Admin12345!');

  const payload = { name: 'Диабло', description: 'Острая с халапеньо', basePrice: 26, baseCookMinutes: 10 };

  const rUser = await req('POST', '/api/v1/pizzas', { token: userTok, body: payload });
  assert.equal(rUser.status, 403);
  assert.equal(rUser.json.error.code, 'FORBIDDEN');

  const rOper = await req('POST', '/api/v1/pizzas', { token: operTok, body: payload });
  assert.equal(rOper.status, 403);
  assert.equal(rOper.json.error.code, 'FORBIDDEN');

  const rAdmin = await req('POST', '/api/v1/pizzas', { token: adminTok, body: payload });
  assert.equal(rAdmin.status, 201);
  const pizzaId = rAdmin.json.data.id;

  const rPatch = await req('PATCH', `/api/v1/pizzas/${pizzaId}`, { token: adminTok, body: { basePrice: 28 } });
  assert.equal(rPatch.status, 200);
  assert.equal(rPatch.json.data.basePrice, 28);

  const rDel = await req('DELETE', `/api/v1/pizzas/${pizzaId}`, { token: adminTok });
  assert.equal(rDel.status, 200);
});

test('Заказы: расчёт цены/времени, запрет пустого заказа в COOKING, cookMinutes только в COOKING', async () => {
  const userTok = await login('user@pizzeria.by', 'User12345!');
  const operTok = await login('operator@pizzeria.by', 'Oper12345!');

  // Создаём пустой заказ
  const emptyOrd = await req('POST', '/api/v1/orders', {
    token: userTok,
    body: { phone: '+375293333333', deliveryAddress: 'г. Минск, ул. Кирова, 1' },
  });
  assert.equal(emptyOrd.status, 201);
  assert.equal(emptyOrd.json.data.totalPrice, 0);
  assert.equal(emptyOrd.json.data.cookMinutes, null);
  const ordId = emptyOrd.json.data.id;

  // Нельзя перевести пустой заказ в COOKING
  const badMove = await req('PATCH', `/api/v1/orders/${ordId}/status`, {
    token: operTok,
    body: { statusCode: 'COOKING' },
  });
  assert.equal(badMove.status, 409);
  assert.equal(badMove.json.error.code, 'INVALID_STATUS_TRANSITION');

  // Добавляем Маргариту 30 см x 2 (20 * 1.3 * 2 = 52 руб, (8 + 4) * 2 = 24 мин)
  const addItem = await req('POST', `/api/v1/orders/${ordId}/items`, {
    token: userTok,
    body: { pizzaId: '10000000-0000-4000-8000-000000000001', sizeCm: 30, quantity: 2 },
  });
  assert.equal(addItem.status, 201);
  assert.equal(addItem.json.data.totalPrice, 52);
  // В статусе ACCEPTED cookMinutes скрыто (null)
  assert.equal(addItem.json.data.cookMinutes, null);

  // USER не может менять статус заказа (403 FORBIDDEN)
  const userStatus = await req('PATCH', `/api/v1/orders/${ordId}/status`, {
    token: userTok,
    body: { statusCode: 'COOKING' },
  });
  assert.equal(userStatus.status, 403);

  // OPERATOR переводит в COOKING -> теперь cookMinutes = 24
  const cooking = await req('PATCH', `/api/v1/orders/${ordId}/status`, {
    token: operTok,
    body: { statusCode: 'COOKING' },
  });
  assert.equal(cooking.status, 200);
  assert.equal(cooking.json.data.status.code, 'COOKING');
  assert.equal(cooking.json.data.cookMinutes, 24);
});

test('Статистика и список пользователей (роли ADMIN/OPERATOR)', async () => {
  const adminTok = await login('admin@pizzeria.by', 'Admin12345!');
  const userTok = await login('user@pizzeria.by', 'User12345!');

  const rForbid = await req('GET', '/api/v1/users/stats', { token: userTok });
  assert.equal(rForbid.status, 403);

  const rStats = await req('GET', '/api/v1/users/stats', { token: adminTok });
  assert.equal(rStats.status, 200);
  assert.ok(rStats.json.data.pizzasCount >= 4);
  assert.ok(rStats.json.data.ordersCount >= 2);
});

test('Middleware 429 TOO MANY REQUESTS: ручной лимитер на /api/v1/auth', async () => {
  resetRateLimiter();
  let last = null;
  for (let i = 0; i < 12; i += 1) {
    last = await req('POST', '/api/v1/auth/login', {
      body: { email: 'user@pizzeria.by', password: 'wrong-password' },
    });
    if (i < 10) {
      assert.equal(last.status, 401);
      assert.ok(last.headers.get('x-ratelimit-limit'));
    } else {
      assert.equal(last.status, 429);
      assert.equal(last.json.error.code, 'TOO_MANY_REQUESTS');
      assert.ok(last.headers.get('retry-after'));
    }
  }
});

test('GET /health возвращает статус ok и состояние БД', async () => {
  const h = await req('GET', '/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.status, 'ok');
  assert.equal(h.json.db.initialized, true);
});
