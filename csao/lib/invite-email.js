// Emails a newly registered organisation its invite link, through Sequenzy.

const SITE = 'https://csao.lilimesemuhelye.hu';
// Sequenzy's slug for the template named "szervezet-meghivo"; renaming did not change it.
const TEMPLATE = 'untitled-transactional-email';

export async function sendInvite(env, { id, name, email }) {
  if (!env.SEQUENZY_SEND_KEY) {
    console.warn('invite email skipped: no key', id);
    return;
  }
  try {
    const res = await fetch('https://api.sequenzy.com/api/v1/transactional/send', {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${env.SEQUENZY_SEND_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `csao-organisation-${id}`,
      },
      body: JSON.stringify({
        to: email,
        slug: TEMPLATE,
        variables: {
          // Anyone can submit any address, so a typed web address never reaches the greeting.
          SZERVEZET_NEV: /:\/\/|www\./i.test(name) ? 'Szervezet' : name,
          MEGHIVO_LINK: `${SITE}#${encodeURIComponent(name)}`,
        },
        // Link rewriting would replace the invite link with a tracking address.
        trackingSettings: { clickTracking: false, openTracking: false, replyTracking: false },
      }),
    });
    // shortcut: a failure is only logged, add a retry or an admin marker if emails get lost.
    if (!res.ok) console.error('invite email rejected', id, res.status);
  } catch (err) {
    console.error('invite email failed', id, err.message);
  }
}
