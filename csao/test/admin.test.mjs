import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestGet, onRequestPost } from '../functions/admin/index.js';

const PASSWORD = 'helyi-teszt-jelszó-123';
let db;
let env;
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  db.exec(`INSERT INTO organisations (name, email, contact_name, contact_phone, terms_version, created_at)
    VALUES ('<script>x</script>', 'a@b.hu', 'Teszt "Elek"', '+36201234567', 'v', '2026-12-01 13:14:28')`);
  env = {
    ADMIN_PASSWORD: PASSWORD,
    DB: {
      prepare: (sql) => {
        const bound = (...v) => ({
          run: async () => db.prepare(sql).run(...v),
          first: async () => db.prepare(sql).get(...v),
          all: async () => ({ results: db.prepare(sql).all(...v) }),
        });
        return { ...bound(), bind: bound };
      },
    },
  };
});

const auth = (password, user = 'admin') => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
const request = (headers = {}, body) =>
  new Request('https://x.example/admin', { method: body ? 'POST' : 'GET', headers, body });
const get = (headers) => onRequestGet({ env, request: request(headers) });
const post = (body, headers = {}) =>
  onRequestPost({ env, request: request({ Authorization: auth(PASSWORD), Origin: 'https://x.example', ...headers }, new URLSearchParams(body)) });
const status = () => db.prepare('SELECT status FROM organisations').get().status;

test('shows nothing without the right password', async () => {
  for (const headers of [{}, { Authorization: auth('rossz') }, { Authorization: auth(PASSWORD, 'más') }, { Authorization: 'Basic %%%' }]) {
    const res = await get(headers);
    assert.equal(res.status, 401);
    assert.doesNotMatch(await res.text(), /a@b\.hu/);
  }
});

test('stays closed when the password is missing or short', async () => {
  for (const ADMIN_PASSWORD of [undefined, '', 'rövid']) {
    env.ADMIN_PASSWORD = ADMIN_PASSWORD;
    assert.equal((await get({ Authorization: auth(ADMIN_PASSWORD) })).status, 503);
  }
});

test('lists signups escaped, in Hungarian time, uncached', async () => {
  const res = await get({ Authorization: auth(PASSWORD) });
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&#60;script&#62;/);
  assert.match(html, /14:14/);
});

test('locks an address after ten wrong passwords, only for that address', async () => {
  const from = (ip, password) => get({ Authorization: auth(password), 'CF-Connecting-IP': ip });
  for (let i = 0; i < 10; i++) assert.equal((await from('1.1.1.1', 'rossz')).status, 401);
  assert.equal((await from('1.1.1.1', PASSWORD)).status, 429);
  assert.equal((await from('2.2.2.2', PASSWORD)).status, 200);
});

test('approves and rejects an organisation', async () => {
  for (const next of ['approved', 'rejected']) {
    assert.equal((await post({ id: '1', status: next })).status, 303);
    assert.equal(status(), next);
  }
});

test('ignores forged, unauthenticated or malformed changes', async () => {
  const change = { id: '1', status: 'approved' };
  assert.equal((await post(change, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(change, { Authorization: auth('rossz') })).status, 401);
  assert.equal((await post({ id: '1', status: 'toString' })).status, 400);
  assert.equal((await post({ id: 'x', status: 'approved' })).status, 400);
  assert.equal(status(), 'pending');
});
