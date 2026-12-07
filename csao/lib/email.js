// Sends the signup emails through Sequenzy.

const SITE = 'https://csao.lilimesemuhelye.hu';
// Sequenzy template slugs. The first is the template named "szervezet-meghivo"; renaming did not change it.
const INVITE = 'untitled-transactional-email';
const WELCOME = 'mesezo-koszontes';

async function send(env, { reference, to, slug, variables }) {
  if (!env.SEQUENZY_SEND_KEY) {
    console.warn('email skipped: no key', reference);
    return;
  }
  try {
    const res = await fetch('https://api.sequenzy.com/api/v1/transactional/send', {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${env.SEQUENZY_SEND_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': reference,
      },
      body: JSON.stringify({
        to,
        slug,
        variables,
        // No tracking: it would rewrite the invite link, and women's opens and clicks are not our business.
        trackingSettings: { clickTracking: false, openTracking: false, replyTracking: false },
      }),
    });
    // shortcut: a failure is only logged, add a retry or an admin marker if emails get lost.
    if (!res.ok) console.error('email rejected', reference, res.status);
  } catch (err) {
    console.error('email failed', reference, err.message);
  }
}

export const sendInvite = (env, { id, name, email }) =>
  send(env, {
    reference: `csao-organisation-${id}`,
    to: email,
    slug: INVITE,
    variables: {
      // Anyone can submit any address, so a typed web address never reaches the greeting.
      SZERVEZET_NEV: /:\/\/|www\./i.test(name) ? 'Szervezet' : name,
      MEGHIVO_LINK: `${SITE}#${encodeURIComponent(name)}`,
    },
  });

// Hungarian names put the family name first, so the last word is the given name.
// Only a plain word is used, so a stranger's text or link never reaches the greeting.
export function givenName(fullName) {
  const last = fullName.split(/\s+/).at(-1);
  return /^\p{L}[\p{L}'-]{0,39}$/u.test(last) ? last : 'Meséző';
}

export const sendWelcome = (env, { id, name, email }) =>
  send(env, { reference: `csao-resident-${id}`, to: email, slug: WELCOME, variables: { FIRST_NAME: givenName(name) } });
