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
  new Date(`${utc.replace(' ', 'T')}Z`).toLocaleString('hu-HU', { timeZone: 'Europe/Budapest', dateStyle: 'medium', timeStyle: 'short' });

const EMPTY = '<span class="empty">—</span>';
const tag = (color, text) => `<span class="tag ${color}">${esc(text)}</span>`;
const mail = (v) => `<a href="mailto:${esc(v)}">${esc(v)}</a>`;
const tel = (v) => `<a href="tel:${esc(v.replace(/[^+0-9]/g, ''))}">${esc(v)}</a>`;

// Tag colour per answer, and shorter wording where the full option is too long for a cell.
const ANSWER_TAGS = {
  smartphone: { yes: ['green', 'Van'], no: ['red', 'Nincs'] },
  days: { weekday: ['blue'], weekend: ['purple'], any: ['green'] },
  times: { morning: ['yellow'], afternoon: ['orange'], any: ['green'] },
  stay: { days: ['red'], weeks: ['yellow'], months: ['green'] },
};

function answer(question, value) {
  if (!value) return EMPTY;
  const [color, label] = ANSWER_TAGS[question.key]?.[value] ?? ['gray'];
  return tag(color, label ?? question.options[value] ?? value);
}

function state(r) {
  if (r.declaration_accepted_at) return tag('green', 'Teljes');
  return QUESTIONS.some((q) => r[q.key]) ? tag('yellow', 'Részleges') : tag('gray', 'Nincs válasz');
}

// Each view is a list of columns: [icon, heading, cell].
const VIEWS = {
  nok: {
    icon: '👩',
    title: 'Jelentkező nők',
    columns: [
      ['Aa', 'Név', (r) => esc(r.name)],
      ['◉', 'Kitöltés', state],
      ['🏠', 'Szervezet', (r) => (r.organisation_name ? tag('brown', r.organisation_name) : EMPTY)],
      ['☎', 'Telefon', (r) => tel(r.phone)],
      ['@', 'E-mail', (r) => mail(r.email)],
      ...QUESTIONS.map((q) => ['▾', q.short, (r) => answer(q, r[q.key])]),
      ['☑', 'Nyilatkozat', (r) =>
        r.declaration_accepted_at ? `<span title="${esc(r.declaration_version)}. változat">✓ ${esc(when(r.declaration_accepted_at))}</span>` : EMPTY],
      ['🕒', 'Jelentkezett', (r) => esc(when(r.created_at))],
    ],
  },
  szervezetek: {
    icon: '🏠',
    title: 'Szervezetek',
    columns: [
      ['Aa', 'Szervezet', (o) => esc(o.name)],
      ['👤', 'Kapcsolattartó', (o) => esc(o.contact_name)],
      ['☎', 'Telefon', (o) => tel(o.contact_phone)],
      ['@', 'E-mail', (o) => mail(o.email)],
      ['🕒', 'Regisztrált', (o) => esc(when(o.created_at))],
    ],
  },
};

function table(columns, rows) {
  const head = columns.map(([icon, heading]) => `<th scope="col"><span class="icon" aria-hidden="true">${icon}</span>${esc(heading)}</th>`).join('');
  const body = rows.length
    ? rows.map((row) => `<tr>${columns.map(([, , cell]) => `<td>${cell(row)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${columns.length}" class="empty">Még nincs regisztráció.</td></tr>`;
  return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
<p class="count">Összesen: <strong>${rows.length}</strong></p>`;
}

const STYLE = `
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#37352f;font:14px/1.5 ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}
.app{display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100vh}
nav{background:#f7f6f3;border-right:1px solid #ebeae7;padding:14px 8px}
.brand{margin:0 8px 14px;font-weight:600}
nav a{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;color:#5f5e5b;text-decoration:none}
nav a:hover{background:#efeeeb}
nav a[aria-current]{background:#e9e8e4;color:#37352f;font-weight:600}
nav a span:last-child{margin-left:auto;font-weight:400;font-size:12px;color:#91918e}
main{padding:48px clamp(16px,4vw,56px)}
.page-icon{font-size:52px;line-height:1}
h1{margin:10px 0 20px;font-size:32px;line-height:1.2;font-weight:700}
.view{display:inline-block;padding:6px 2px;border-bottom:2px solid #37352f;font-weight:500}
.scroll{overflow:auto;max-height:calc(100vh - 250px);border-top:1px solid #e9e9e7}
table{width:100%;border-collapse:separate;border-spacing:0;text-align:left;white-space:nowrap}
th,td{height:36px;padding:6px 10px;border-bottom:1px solid #e9e9e7;border-right:1px solid #e9e9e7;max-width:280px;overflow:hidden;text-overflow:ellipsis}
th:last-child,td:last-child{border-right:0}
th{position:sticky;top:0;z-index:1;background:#fff;color:#787774;font-weight:400}
th:first-child,td:first-child{position:sticky;left:0;background:#fff}
td:first-child{font-weight:500}
th:first-child{z-index:2}
tbody tr:hover td{background:#f7f7f5}
.icon{display:inline-block;min-width:20px;margin-right:4px;font-size:12px}
td a{color:inherit;text-decoration:underline;text-decoration-color:#c7c6c3;text-underline-offset:3px}
.tag{display:inline-block;padding:0 7px;border-radius:4px;line-height:20px}
.gray{background:#e3e2e0}.brown{background:#eee0da}.orange{background:#fadec9}.yellow{background:#fdecc8}
.green{background:#dbeddb}.blue{background:#d3e5ef}.purple{background:#e8deee}.red{background:#ffe2dd}
.empty{color:#a5a29a}
.count{margin:8px 10px;color:#91918e;font-size:12px}
@media (max-width:720px){
.app{display:block}
nav{display:flex;gap:4px;overflow-x:auto;border-right:0;border-bottom:1px solid #ebeae7;padding:8px}
.brand{display:none}
nav a{white-space:nowrap}
main{padding:24px 12px}
th:first-child,td:first-child{max-width:150px}
}`;

function page(view, rows) {
  const { icon, title, columns } = VIEWS[view];
  const links = Object.entries(VIEWS)
    .map(([key, v]) => `<a href="?view=${key}"${key === view ? ' aria-current="page"' : ''}><span aria-hidden="true">${v.icon}</span>${v.title}<span>${rows[key].length}</span></a>`)
    .join('');
  return `<!doctype html>
<html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Lili Meseműhelye</title>
<style>${STYLE}</style></head><body><div class="app">
<nav aria-label="Nézetek"><p class="brand">Lili Meseműhelye</p>${links}</nav>
<main>
<div class="page-icon" aria-hidden="true">${icon}</div>
<h1>${title}</h1>
<span class="view">▦ Táblázat</span>
${table(columns, rows[view])}
</main></div></body></html>`;
}

export async function onRequestGet({ request, env }) {
  const denied = await guard(request, env);
  if (denied) return denied;
  const [residents, organisations] = await Promise.all(
    ['residents', 'organisations'].map(async (t) => (await env.DB.prepare(`SELECT * FROM ${t} ORDER BY id DESC`).all()).results),
  );
  const requested = new URL(request.url).searchParams.get('view');
  const view = Object.hasOwn(VIEWS, requested) ? requested : 'nok';
  return new Response(page(view, { nok: residents, szervezetek: organisations }), { headers: HEADERS });
}
