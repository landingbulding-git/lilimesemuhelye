// Cloudflare Pages Function: /admin. Read-only list of signups.
// HTTP Basic auth (user "admin", password in the ADMIN_PASSWORD secret).

import { QUESTIONS } from '../../lib/questions.js';

const MIN_PASSWORD = 12;
const MAX_FAILURES = 10;
const WINDOW_SECONDS = 15 * 60;

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

const plain = (status, text, extra = {}) =>
  new Response(text, { status, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...extra } });

const sha256 = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

// Hashing first gives equal lengths, so the comparison takes the same time for any guess.
async function same(a, b) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0;
}

function credentials(request) {
  const [scheme, encoded] = (request.headers.get('Authorization') ?? '').split(' ');
  if (scheme !== 'Basic' || !encoded) return null;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** Returns a response to send instead of the page, or null when signed in. */
async function guard(request, env) {
  if ((env.ADMIN_PASSWORD ?? '').length < MIN_PASSWORD) {
    return plain(503, `Az admin felület nincs beállítva (legalább ${MIN_PASSWORD} karakteres jelszó szükséges).`);
  }
  const challenge = () => plain(401, 'Bejelentkezés szükséges.', { 'WWW-Authenticate': 'Basic realm="csao admin", charset="UTF-8"' });
  const given = credentials(request);
  if (given === null) return challenge();

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const since = Math.floor(Date.now() / 1000) - WINDOW_SECONDS;
  const { n } = await env.DB.prepare('SELECT count(*) AS n FROM login_failures WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (n >= MAX_FAILURES) return plain(429, 'Túl sok sikertelen próbálkozás. Próbáld újra 15 perc múlva.');

  if (await same(given, `admin:${env.ADMIN_PASSWORD}`)) return null;
  await env.DB.prepare('DELETE FROM login_failures WHERE at <= ?').bind(since).run();
  await env.DB.prepare('INSERT INTO login_failures (ip, at) VALUES (?, ?)').bind(ip, since + WINDOW_SECONDS).run();
  return challenge();
}

// Every value below comes from a public form, so everything is escaped.
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The database stores UTC.
const when = (utc) =>
  new Date(`${utc.replace(' ', 'T')}Z`).toLocaleString('hu-HU', { timeZone: 'Europe/Budapest', dateStyle: 'short', timeStyle: 'short' });

const table = (headings, rows) =>
  rows.length
    ? `<div class="scroll"><table><thead><tr>${headings.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
<tbody>${rows.map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '<p>Még nincs regisztráció.</p>';

const mail = (v) => `<a href="mailto:${esc(v)}">${esc(v)}</a>`;
const tel = (v) => `<a href="tel:${esc(v.replace(/[^+0-9]/g, ''))}">${esc(v)}</a>`;

/** A resident's answers, folded away until opened. */
function answers(r) {
  const given = QUESTIONS.filter((q) => r[q.key]);
  if (!given.length && !r.declaration_accepted_at) return '—';
  const rows = QUESTIONS.map((q) => [q.short, q.options[r[q.key]] ?? '—']);
  rows.push(['Nyilatkozat', r.declaration_accepted_at ? `Elfogadva: ${when(r.declaration_accepted_at)} (${r.declaration_version}. változat)` : '—']);
  return `<details><summary>${r.declaration_accepted_at ? 'Teljes' : 'Részleges'}</summary>
<dl>${rows.map(([term, value]) => `<dt>${esc(term)}</dt><dd>${esc(value)}</dd>`).join('')}</dl></details>`;
}

function page(organisations, residents) {
  return `<!doctype html>
<html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Regisztrációk — Lili Meseműhelye</title>
<style>
body{margin:0;padding:32px 16px;background:#ecead9;color:#50565e;font:15px/1.5 -apple-system,'Segoe UI',Arial,sans-serif}
main{max-width:1200px;margin:0 auto}
h1,h2{font-family:Georgia,serif;font-weight:400;margin:0 0 16px}
h2{margin-top:40px}
.scroll{overflow-x:auto;background:#fff;border-radius:16px}
table{width:100%;border-collapse:collapse;text-align:left}
th,td{padding:12px 16px;border-bottom:1px solid rgba(80,86,94,.2);vertical-align:top}
th{font-size:13px;white-space:nowrap}
a{color:inherit}
summary{cursor:pointer;white-space:nowrap;text-decoration:underline}
dl{margin:10px 0 0;min-width:220px}
dt{font-size:12px;opacity:.75}
dd{margin:0 0 8px}
</style></head><body><main>
<h1>Regisztrációk</h1>
<h2>Szervezetek (${organisations.length})</h2>
${table(
  ['Időpont', 'Szervezet', 'Kapcsolattartó', 'E-mail', 'Telefon'],
  organisations.map((o) => [esc(when(o.created_at)), esc(o.name), esc(o.contact_name), mail(o.email), tel(o.contact_phone)]),
)}
<h2>Jelentkező nők (${residents.length})</h2>
${table(
  ['Időpont', 'Név', 'Szervezet', 'Telefon', 'E-mail', 'Válaszok'],
  residents.map((r) => [esc(when(r.created_at)), esc(r.name), esc(r.organisation_name ?? '—'), tel(r.phone), mail(r.email), answers(r)]),
)}
</main></body></html>`;
}

export async function onRequestGet({ request, env }) {
  const denied = await guard(request, env);
  if (denied) return denied;
  const [organisations, residents] = await Promise.all(
    ['organisations', 'residents'].map(async (t) => (await env.DB.prepare(`SELECT * FROM ${t} ORDER BY id DESC`).all()).results),
  );
  return new Response(page(organisations, residents), { headers: HEADERS });
}
