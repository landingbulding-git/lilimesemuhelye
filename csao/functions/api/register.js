// Cloudflare Pages Function: POST /api/register. Never returns stored signups.
import { sendInvite, sendWelcome } from '../../lib/email.js';
import { hashToken } from '../../lib/token.js';
import { ALL_ANSWERED } from '../../lib/questions.js';

// Bump when the ÁSZF, privacy policy or declaration on the main site changes.
const TERMS_VERSION = '2026-12-03';

const FORMS = {
  organisation: {
    table: 'organisations',
    consents: ['terms', 'privacy'],
    // form field -> [column, type]
    fields: {
      organisation: ['name', 'text'],
      email: ['email', 'email'],
      contactName: ['contact_name', 'text'],
      contactPhone: ['contact_phone', 'tel'],
    },
  },
  resident: {
    table: 'residents',
    consents: ['age', 'terms', 'privacy', 'declaration'],
    fields: {
      name: ['name', 'text'],
      phone: ['phone', 'tel'],
      email: ['email', 'email'],
      shelter: ['organisation_name', 'optional'], // from the invite link
    },
  },
};

const VALID = {
  text: (v) => v.length > 0,
  optional: () => true,
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  tel: (v) => /^\+?[0-9 ()/-]{7,20}$/.test(v),
};

const FAILED = 'A regisztráció most nem sikerült. Érdemes kicsit később újra próbálkozni.';
const reply = (status, error, extra) => Response.json(error ? { error } : { ok: true, ...extra }, { status });

async function isHuman(token, action, request, env) {
  const hostnames = (env.TURNSTILE_HOSTNAMES ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  if (!token || token.length > 2048 || !env.TURNSTILE_SECRET || !hostnames.length) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET,
        response: token,
        remoteip: request.headers.get('CF-Connecting-IP') ?? '',
      }),
    });
    const result = await res.json();
    return result.success === true && result.action === action && hostnames.includes(result.hostname);
  } catch {
    return false;
  }
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (Number(request.headers.get('Content-Length')) > 20_000) return reply(413, FAILED);
  let data;
  try {
    data = await request.formData();
  } catch {
    return reply(400, FAILED);
  }

  const type = data.get('form');
  if (!Object.hasOwn(FORMS, type)) return reply(400, FAILED);
  const { table, consents, fields } = FORMS[type];

  if (!consents.every((c) => data.get(c) === 'on')) return reply(400, 'Minden jelölőnégyzet kipipálása szükséges.');
  const columns = [];
  const values = [];
  for (const [field, [column, kind]] of Object.entries(fields)) {
    const raw = data.get(field);
    let value = typeof raw === 'string' ? raw.trim() : '';
    if (kind === 'email') value = value.toLowerCase();
    if (value.length > 200 || !VALID[kind](value)) return reply(400, 'Valamelyik mező hiányzik vagy hibás.');
    columns.push(column);
    values.push(value || null);
  }

  if (!(await isHuman(data.get('cf-turnstile-response'), type, request, env))) {
    return reply(403, 'A biztonsági ellenőrzés nem sikerült. Érdemes újra próbálni.');
  }

  columns.push('terms_version');
  values.push(TERMS_VERSION);
  // Lets this browser, and only it, answer the questions that follow.
  const token = type === 'resident' ? crypto.randomUUID() : undefined;
  if (token) {
    columns.push('answers_token_hash');
    values.push(await hashToken(token));
  }
  // A repeat may only fill in a missing shelter (signed up first without the link),
  // and resume unfinished questions. Finished answers stay locked.
  const onRepeat =
    type === 'resident'
      ? `ON CONFLICT (email, name, phone) DO UPDATE SET
          organisation_name = COALESCE(organisation_name, excluded.organisation_name),
          answers_token_hash = CASE WHEN ${ALL_ANSWERED} THEN answers_token_hash ELSE excluded.answers_token_hash END,
          terms_accepted_at = CASE WHEN terms_version = excluded.terms_version THEN terms_accepted_at ELSE CURRENT_TIMESTAMP END,
          terms_version = excluded.terms_version`
      : 'ON CONFLICT DO NOTHING';
  try {
    // Looked up first, because the upsert reports a change for a repeat too.
    const known =
      type === 'resident' &&
      (await env.DB.prepare('SELECT 1 FROM residents WHERE name = ? AND phone = ? AND email = ?').bind(...values.slice(0, 3)).first());
    // A repeat answers like a first signup, so nobody can probe who is registered.
    const { meta } = await env.DB.prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ${onRepeat}`,
    )
      .bind(...values)
      .run();
    // Only a new signup gets an email, so a repeat sends nothing.
    if (type === 'resident' && !known) {
      const [name, , email] = values;
      waitUntil(sendWelcome(env, { id: meta.last_row_id, name, email }));
    } else if (type === 'organisation' && meta.changes > 0) {
      const [name, email] = values;
      waitUntil(sendInvite(env, { id: meta.last_row_id, name, email }));
    } else if (type === 'organisation') {
      // A repeat records acceptance of a newer version, without a second email.
      await env.DB.prepare(
        `UPDATE organisations SET terms_version = ?, terms_accepted_at = CURRENT_TIMESTAMP
          WHERE ${columns.slice(0, -1).map((c) => `${c} = ?`).join(' AND ')} AND terms_version != ?`,
      )
        .bind(TERMS_VERSION, ...values.slice(0, -1), TERMS_VERSION)
        .run();
    }
  } catch (err) {
    console.error('signup insert failed', table, err.message);
    return reply(500, FAILED);
  }
  // Always returned for residents, so a repeat looks like a first signup.
  return reply(200, null, token && { token });
}
