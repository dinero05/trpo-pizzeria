const test = require('node:test');
const assert = require('node:assert');
const app = require('../src/app');
const { toRoman } = require('../src/services/roman.service');

test('toRoman: опорные значения', () => {
  assert.strictEqual(toRoman(1), 'I');
  assert.strictEqual(toRoman(4), 'IV');
  assert.strictEqual(toRoman(9), 'IX');
  assert.strictEqual(toRoman(14), 'XIV');
  assert.strictEqual(toRoman(40), 'XL');
  assert.strictEqual(toRoman(90), 'XC');
  assert.strictEqual(toRoman(400), 'CD');
  assert.strictEqual(toRoman(1994), 'MCMXCIV');
  assert.strictEqual(toRoman(2026), 'MMXXVI');
  assert.strictEqual(toRoman(3999), 'MMMCMXCIX');
});

test('HTTP: позитивные и негативные сценарии', async (t) => {
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}/api/v1/roman`;
  t.after(() => server.close());

  const get = async (q) => { const r = await fetch(base + q); return [r.status, await r.json()]; };

  let [status, body] = await get('?number=1994');
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(body, { data: { number: 1994, roman: 'MCMXCIV' } });

  for (const [q, code] of [
    ['', 'VALIDATION_ERROR'], ['?number=', 'VALIDATION_ERROR'], ['?number=abc', 'VALIDATION_ERROR'],
    ['?number=12.5', 'VALIDATION_ERROR'], ['?number=1&number=2', 'VALIDATION_ERROR'],
    ['?number=0', 'NUMBER_OUT_OF_RANGE'], ['?number=-7', 'NUMBER_OUT_OF_RANGE'], ['?number=4000', 'NUMBER_OUT_OF_RANGE'],
  ]) {
    [status, body] = await get(q);
    assert.strictEqual(status, 400, q);
    assert.strictEqual(body.error.code, code, q);
  }

  const r = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ number: 3999 }) });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).data.roman, 'MMMCMXCIX');

  const bad = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.strictEqual(bad.status, 400);
});
