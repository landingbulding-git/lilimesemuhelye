import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost } from '../functions/api/register.js';

let verdict;
let inserts;
beforeEach(() => {
  verdict = { success: true, action: 'resident', hostname: 'good.example' };
  inserts = [];
  globalThis.fetch = async () => Response.json(verdict);
});

const env = {
  TURNSTILE_SECRET: 's',
  TURNSTILE_HOSTNAMES: 'good.example',
  DB: { prepare: (sql) => ({ bind: (...values) => ({ run: async () => inserts.push({ sql, values }) }) }) },
};
const valid = { form: 'resident', name: ' Teszt Anna ', phone: '+36 20 123 4567', email: 'A@Example.com', terms: 'on', 'cf-turnstile-response': 't' };
const post = (over = {}, e = env) =>
  onRequestPost({ env: e, request: new Request('https://x/api/register', { method: 'POST', body: new URLSearchParams({ ...valid, ...over }) }) });

test('stores a valid signup, trimmed, with the email lowercased', async () => {
  assert.equal((await post()).status, 200);
  assert.match(inserts[0].sql, /INSERT INTO residents \(name, phone, email, organisation_name, terms_version\)/);
  assert.deepEqual(inserts[0].values.slice(0, 3), ['Teszt Anna', '+36 20 123 4567', 'a@example.com']);
});

test('rejects bad input without storing', async () => {
  for (const over of [{ form: 'toString' }, { terms: '' }, { name: '   ' }, { phone: 'abc' }, { email: 'a@b' }, { name: 'x'.repeat(201) }]) {
    assert.equal((await post(over)).status, 400, JSON.stringify(over));
  }
  assert.equal(inserts.length, 0);
});

test('rejects a failed, mismatched or unconfigured bot check', async () => {
  for (const bad of [{ success: false }, { action: 'organisation' }, { hostname: 'evil.example' }]) {
    verdict = { success: true, action: 'resident', hostname: 'good.example', ...bad };
    assert.equal((await post()).status, 403, JSON.stringify(bad));
  }
  assert.equal((await post({ 'cf-turnstile-response': '' })).status, 403);
  assert.equal((await post({}, { ...env, TURNSTILE_SECRET: undefined })).status, 403);
  assert.equal(inserts.length, 0);
});

test('reports a database failure instead of claiming success', async () => {
  const broken = { ...env, DB: { prepare: () => { throw new Error('down'); } } };
  assert.equal((await post({}, broken)).status, 500);
});

test('both forms write to the real schema, and only an exact repeat is ignored', async () => {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  const real = { ...env, DB: { prepare: (sql) => ({ bind: (...v) => ({ run: async () => db.prepare(sql).run(...v) }) }) } };
  const count = (t) => db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n;

  for (const over of [{}, {}, { name: 'Másik Név' }]) assert.equal((await post(over, real)).status, 200);
  assert.equal(count('residents'), 2);

  // The shelter fills in once and a later link cannot overwrite it.
  const shelter = () => db.prepare("SELECT organisation_name AS o FROM residents WHERE name = 'Teszt Anna'").get().o;
  assert.equal(shelter(), null);
  for (const name of [' Árvíz Otthon ', 'Másik Otthon', '']) assert.equal((await post({ shelter: name }, real)).status, 200);
  assert.equal(shelter(), 'Árvíz Otthon');
  assert.equal(count('residents'), 2);
  assert.equal((await post({ shelter: 'x'.repeat(201) }, real)).status, 400);

  verdict = { ...verdict, action: 'organisation' };
  const org = { form: 'organisation', organisation: 'Teszt Otthon', contactName: 'Teszt Elek', contactPhone: '+36201234567' };
  assert.equal((await post(org, real)).status, 200);
  assert.deepEqual({ ...db.prepare('SELECT name, status FROM organisations').get() }, { name: 'Teszt Otthon', status: 'pending' });
});

