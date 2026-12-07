import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as admin from '../functions/admin/index.js';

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
const get = (headers, view = '') => admin.onRequestGet({ env, request: new Request(`https://x.example/admin${view}`, { headers }) });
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
  const res = await get({ Authorization: auth(PASSWORD) }, '?view=szervezetek');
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

const addResident = (name = 'Teszt Anna') =>
  db.exec(`INSERT INTO residents (name, phone, email, organisation_name, terms_version)
    VALUES ('${name}', '+36301234567', 'c@d.hu', 'Teszt <Otthon>', 'v')`);
const names = (table) => db.prepare(`SELECT name FROM ${table} ORDER BY id`).all().map((r) => r.name);
const post = (body, headers = {}) =>
  admin.onRequestPost({
    env,
    request: new Request('https://x.example/admin', {
      method: 'POST',
      headers: { Authorization: auth(PASSWORD), Origin: 'https://x.example', ...headers },
      body: new URLSearchParams(body),
    }),
  });

test('shows which shelter a woman came from, with a refresh link and a delete button', async () => {
  addResident();
  const html = await (await get({ Authorization: auth(PASSWORD) })).text();
  assert.match(html, /Teszt &#60;Otthon&#62;/);
  assert.match(html, /<a class="refresh" href="\?view=nok">/);
  assert.match(html, /<input type="hidden" name="id" value="1">\s*<button>Végleges törlés<\/button>/);
});

test('deletes only the chosen signup, and returns to the same view', async () => {
  addResident();
  addResident('Másik Nő');
  const res = await post({ view: 'nok', id: '1' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('Location'), '/admin?view=nok');
  assert.deepEqual(names('residents'), ['Másik Nő']);
  assert.equal(names('organisations').length, 1);

  assert.equal((await post({ view: 'szervezetek', id: '1' })).status, 303);
  assert.equal(names('organisations').length, 0);
  assert.deepEqual(names('residents'), ['Másik Nő']);
});

test('refuses forged, unauthenticated or malformed deletes', async () => {
  addResident();
  const body = { view: 'nok', id: '1' };
  assert.equal((await post(body, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(body, { Origin: 'null' })).status, 403);
  assert.equal((await post(body, { Authorization: auth('rossz') })).status, 401);
  for (const bad of [{ view: 'toString', id: '1' }, { view: 'nok', id: '1 OR 1=1' }, { view: 'nok', id: '0' }, { view: 'nok' }]) {
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  }
  assert.deepEqual(names('residents'), ['Teszt Anna']);
});

test('opens on the women, and an unknown view falls back to them', async () => {
  for (const view of ['', '?view=toString', '?view=nok']) {
    const res = await get({ Authorization: auth(PASSWORD) }, view);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<h1>Jelentkező nők<\/h1>/);
  }
});
