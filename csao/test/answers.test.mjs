import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost as register } from '../functions/api/register.js';
import { onRequestPost as answer } from '../functions/api/answers.js';
import { onRequestGet as admin } from '../functions/admin/index.js';

let db;
let env;
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  globalThis.fetch = async () => Response.json({ success: true, action: 'resident', hostname: 'x.example' });
  const bound = (sql, v) => ({
    run: async () => ({ meta: { changes: db.prepare(sql).run(...v).changes } }),
    first: async () => db.prepare(sql).get(...v),
    all: async () => ({ results: db.prepare(sql).all(...v) }),
  });
  env = {
    TURNSTILE_SECRET: 's',
    TURNSTILE_HOSTNAMES: 'x.example',
    ADMIN_PASSWORD: 'local-test-only-password',
    DB: { prepare: (sql) => ({ ...bound(sql, []), bind: (...v) => bound(sql, v) }) },
  };
});

const request = (body) => new Request('https://x.example/api', { method: 'POST', body: new URLSearchParams(body) });
const signUp = async (name = 'Teszt Anna') => {
  const body = { form: 'resident', name, phone: '+36201234567', email: `a@b.hu`, terms: 'on', 'cf-turnstile-response': 't' };
  const res = await register({ env, request: request(body), waitUntil() {} });
  assert.equal(res.status, 200);
  return (await res.json()).token;
};
const send = async (token, question, value) => (await answer({ env, request: request({ token, question, value }) })).status;
const row = (name = 'Teszt Anna') => db.prepare('SELECT * FROM residents WHERE name = ?').get(name);
const all = [['smartphone', 'no'], ['days', 'weekend'], ['times', 'any'], ['stay', 'weeks']];

test('saves each answer to the woman holding the key, and to nobody else', async () => {
  const anna = await signUp();
  await signUp('Másik Nő');
  for (const [q, v] of all) assert.equal(await send(anna, q, v), 200);
  assert.deepEqual([row().smartphone, row().days, row().times, row().stay], ['no', 'weekend', 'any', 'weeks']);
  assert.equal(row('Másik Nő').smartphone, null);
  assert.notEqual(row().answers_token_hash, anna);
});

test('an unknown key changes nothing but looks the same', async () => {
  await signUp();
  assert.equal(await send('nem-letezo', 'days', 'any'), 200);
  assert.equal(row().days, null);
});

test('rejects unknown questions and values', async () => {
  const token = await signUp();
  for (const [t, q, v] of [[token, 'name', 'x'], [token, 'days', 'toString'], [token, 'declaration', 'no'], ['', 'days', 'any']]) {
    assert.equal(await send(t, q, v), 400);
  }
  assert.equal(row().name, 'Teszt Anna');
});

test('accepts the declaration only after all answers, then locks them', async () => {
  const token = await signUp();
  await send(token, 'declaration', 'accepted');
  assert.equal(row().declaration_accepted_at, null);
  for (const [q, v] of all) await send(token, q, v);
  await send(token, 'days', 'any'); // going back before finishing is allowed
  await send(token, 'declaration', 'accepted');
  assert.ok(row().declaration_accepted_at);
  assert.equal(row().declaration_version, '1');
  await send(token, 'days', 'weekday');
  assert.equal(row().days, 'any');
});

test('signing up again resumes unfinished questions but never unlocks finished ones', async () => {
  const first = await signUp();
  const second = await signUp();
  await send(first, 'days', 'weekday');
  assert.equal(row().days, null);
  for (const [q, v] of all) await send(second, q, v);
  await send(second, 'declaration', 'accepted');
  const third = await signUp();
  assert.ok(third, 'a repeat still receives a key');
  await send(third, 'stay', 'months');
  assert.equal(row().stay, 'weeks');
});

test('admin shows the answers in words and never the key', async () => {
  const token = await signUp();
  await send(token, 'smartphone', 'yes');
  const headers = { Authorization: `Basic ${Buffer.from(`admin:${env.ADMIN_PASSWORD}`).toString('base64')}` };
  const html = await (await admin({ env, request: new Request('https://x.example/admin', { headers }) })).text();
  assert.match(html, /<span class="tag yellow">Részleges<\/span>/);
  assert.match(html, /<span class="tag green">Van<\/span>/);
  assert.ok(!html.includes(row().answers_token_hash));
});
