// Cloudflare Pages Function: POST /api/answers. Saves one answer at a time for
// the resident holding the key that /api/register handed out. Never returns data.
import { QUESTIONS, DECLARATION } from '../../lib/questions.js';
import { hashToken } from '../../lib/token.js';

const FAILED = 'A válasz mentése nem sikerült. Érdemes újra próbálni.';
const reply = (status, error) => Response.json(error ? { error } : { ok: true }, { status });

export async function onRequestPost({ request, env }) {
  if (Number(request.headers.get('Content-Length')) > 2_000) return reply(413, FAILED);
  const data = await request.formData().catch(() => null);
  const token = data?.get('token');
  const key = data?.get('question');
  const value = data?.get('value');
  if (typeof token !== 'string' || !token || token.length > 100) return reply(400, FAILED);

  let sql;
  let values;
  const question = QUESTIONS.find((q) => q.key === key);
  if (question && typeof value === 'string' && Object.hasOwn(question.options, value)) {
    // `question.key` comes from our own list, never from the request.
    sql = `UPDATE residents SET ${question.key} = ? WHERE answers_token_hash = ? AND declaration_accepted_at IS NULL`;
    values = [value];
  } else if (key === 'declaration' && value === 'accepted') {
    sql = `UPDATE residents SET declaration_accepted_at = CURRENT_TIMESTAMP, declaration_version = ?
      WHERE answers_token_hash = ? AND declaration_accepted_at IS NULL AND ${QUESTIONS.map((q) => `${q.key} IS NOT NULL`).join(' AND ')}`;
    values = [DECLARATION.version];
  } else {
    return reply(400, FAILED);
  }

  try {
    // An unknown key answers the same as a known one, so nobody can probe who is registered.
    await env.DB.prepare(sql).bind(...values, await hashToken(token)).run();
  } catch (err) {
    console.error('answer save failed', key, err.message);
    return reply(500, FAILED);
  }
  return reply(200);
}
