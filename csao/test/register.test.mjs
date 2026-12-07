import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost } from '../functions/api/register.js';
import { givenName } from '../lib/email.js';

let verdict;
let inserts;
let emails;
let pending;
let emailStatus;
beforeEach(() => {
  verdict = { success: true, action: 'resident', hostname: 'good.example' };
  inserts = [];
  emails = [];
  pending = [];
  emailStatus = 200;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('sequenzy')) return Response.json(verdict);
    emails.push({ headers: init.headers, body: JSON.parse(init.body) });
    return new Response('{}', { status: emailStatus });
  };
});

const env = {
  TURNSTILE_SECRET: 's',
  TURNSTILE_HOSTNAMES: 'good.example',
  DB: { prepare: (sql) => ({ bind: (...values) => ({ first: async () => null, run: async () => ({ meta: { changes: 1, last_row_id: inserts.push({ sql, values }) } }) }) }) },
};
const valid = { form: 'resident', name: ' Teszt Anna ', phone: '+36 20 123 4567', email: 'A@Example.com', age: 'on', terms: 'on', privacy: 'on', declaration: 'on', 'cf-turnstile-response': 't' };
const post = (over = {}, e = env) =>
  onRequestPost({ env: e, waitUntil: (p) => pending.push(p), request: new Request('https://x/api/register', { method: 'POST', body: new URLSearchParams({ ...valid, ...over }) }) });

test('stores a valid signup, trimmed, with the email lowercased', async () => {
  assert.equal((await post()).status, 200);
  assert.match(inserts[0].sql, /INSERT INTO residents \(name, phone, email, organisation_name, terms_version, answers_token_hash\)/);
  assert.deepEqual(inserts[0].values.slice(0, 3), ['Teszt Anna', '+36 20 123 4567', 'a@example.com']);
});

test('rejects bad input without storing', async () => {
  for (const over of [{ form: 'toString' }, { age: '' }, { terms: '' }, { privacy: '' }, { declaration: '' }, { name: '   ' }, { phone: 'abc' }, { email: 'a@b' }, { name: 'x'.repeat(201) }]) {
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
  const real = { ...env, DB: { prepare: (sql) => ({ bind: (...v) => ({ first: async () => db.prepare(sql).get(...v), run: async () => {
    const r = db.prepare(sql).run(...v);
    return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
  } }) }), } };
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

const orgForm = { form: 'organisation', organisation: 'Árvíz Otthon', contactName: 'Teszt Elek', contactPhone: '+36201234567' };
const withKey = { ...env, SEQUENZY_SEND_KEY: 'k' };
const organisation = async (over = {}, e = withKey) => {
  verdict = { success: true, action: 'organisation', hostname: 'good.example' };
  const res = await post({ ...orgForm, ...over }, e);
  await Promise.all(pending);
  return res;
};

test('emails a new organisation its own invite link, untracked', async () => {
  assert.equal((await organisation()).status, 200);
  assert.equal(emails.length, 1);
  const { headers, body } = emails[0];
  assert.equal(body.to, 'a@example.com');
  assert.equal(body.slug, 'untitled-transactional-email');
  assert.deepEqual(body.variables, { SZERVEZET_NEV: 'Árvíz Otthon', MEGHIVO_LINK: 'https://csao.lilimesemuhelye.hu#%C3%81rv%C3%ADz%20Otthon' });
  assert.equal(body.trackingSettings.clickTracking, false);
  assert.equal(headers['Idempotency-Key'], 'csao-organisation-1');
});

test('does not greet with a name that carries a web address', async () => {
  await organisation({ organisation: 'Nyerj itt: https://evil.example' });
  assert.equal(emails[0].body.variables.SZERVEZET_NEV, 'Szervezet');
});

test('sends nothing on rejected input or without a key', async () => {
  await post({ terms: '' }, withKey);
  await post({}, env);
  await organisation({ terms: '' });
  await organisation({}, env);
  assert.equal(emails.length, 0);
});

test('still registers when the email fails', async () => {
  emailStatus = 500;
  assert.equal((await organisation()).status, 200);
});

test('a repeated organisation signup is not emailed twice', async () => {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  const real = { ...withKey, DB: { prepare: (sql) => ({ bind: (...v) => ({ first: async () => db.prepare(sql).get(...v), run: async () => {
    const r = db.prepare(sql).run(...v);
    return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
  } }) }) } };
  await organisation({}, real);
  await organisation({}, real);
  assert.equal(emails.length, 1);
});


test('signing up again records acceptance of a newer version, without another email', async () => {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  const real = { ...withKey, DB: { prepare: (sql) => ({ bind: (...v) => ({ first: async () => db.prepare(sql).get(...v), run: async () => {
    const r = db.prepare(sql).run(...v);
    return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
  } }) }) } };
  await post({}, real);
  await organisation({}, real);
  db.exec("UPDATE residents SET terms_version = 'old'; UPDATE organisations SET terms_version = 'old'");
  verdict = { ...verdict, action: 'resident' };
  await post({}, real);
  await organisation({}, real);
  for (const table of ['residents', 'organisations']) {
    const row = db.prepare(`SELECT * FROM ${table}`).get();
    assert.notEqual(row.terms_version, 'old', table);
    assert.ok(row.terms_accepted_at, table);
  }
  // One welcome and one invite from the first signups, nothing from the repeats.
  assert.deepEqual(emails.map((e) => e.body.slug), ['mesezo-koszontes', 'untitled-transactional-email']);
});

const memory = () => {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), 'utf8'));
  return { ...withKey, DB: { prepare: (sql) => ({ bind: (...v) => ({ first: async () => db.prepare(sql).get(...v), run: async () => {
    const r = db.prepare(sql).run(...v);
    return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
  } }) }) } };
};

test('welcomes a new mother by her given name, once, untracked', async () => {
  const real = memory();
  const signUp = async () => {
    assert.equal((await post({ name: 'Kovács Anna' }, real)).status, 200);
    await Promise.all(pending);
  };
  await signUp();
  await signUp();
  assert.equal(emails.length, 1);
  const { headers, body } = emails[0];
  assert.equal(body.slug, 'mesezo-koszontes');
  assert.equal(body.to, 'a@example.com');
  assert.deepEqual(body.variables, { FIRST_NAME: 'Anna' });
  assert.deepEqual(body.trackingSettings, { clickTracking: false, openTracking: false, replyTracking: false });
  assert.equal(headers['Idempotency-Key'], 'csao-resident-1');
});

test('never greets with anything but a plain word', () => {
  for (const [name, greeting] of [
    ['Szabó Kovács Éva', 'Éva'],
    ['Nagy Anna-Mária', 'Anna-Mária'],
    ['Zsófi', 'Zsófi'],
    ['Nyerj https://evil.example', 'Meséző'],
    ['Kattints evil.com', 'Meséző'],
    ['<b>', 'Meséző'],
  ]) {
    assert.equal(givenName(name), greeting, name);
  }
});

test('still registers a mother when her email fails', async () => {
  emailStatus = 500;
  assert.equal((await post({}, memory())).status, 200);
});

