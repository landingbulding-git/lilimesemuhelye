// Cloudflare Pages Function: POST /api/register. Never returns stored signups.
import { sendInvite } from '../../lib/invite-email.js';
import { hashToken } from '../../lib/token.js';

// Bump when the terms text is published or changes.
const TERMS_VERSION = 'nincs-kozzeteve';

const FORMS = {
  organisation: {
    table: 'organisations',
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
  const { table, fields } = FORMS[type];

  if (data.get('terms') !== 'on') return reply(400, 'A feltételek elfogadása szükséges.');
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
          answers_token_hash = CASE WHEN declaration_accepted_at IS NULL THEN excluded.answers_token_hash ELSE answers_token_hash END`
      : 'ON CONFLICT DO NOTHING';
  try {
    // A repeat answers like a first signup, so nobody can probe who is registered.
    const { meta } = await env.DB.prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ${onRepeat}`,
    )
      .bind(...values)
      .run();
    // Only a new organisation gets the email, so an exact repeat sends nothing.
    if (type === 'organisation' && meta.changes > 0) {
      const [name, email] = values;
      waitUntil(sendInvite(env, { id: meta.last_row_id, name, email }));
    }
  } catch (err) {
    console.error('signup insert failed', table, err.message);
    return reply(500, FAILED);
  }
  // Always returned for residents, so a repeat looks like a first signup.
  return reply(200, null, token && { token });
}
