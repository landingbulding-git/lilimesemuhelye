# csao.lilimesemuhelye.hu

Separate Astro app for shelter organisations and the women living there.
No tracking scripts here, on purpose.

| Page | Who signs up |
|---|---|
| `/` | women living in the shelters |
| `/szervezetregisztracio` | organisations |
| `/szervezetregisztracio/meghivo#<name>` | invite link to share, shown after an organisation signs up |

Mothers opening `/#<name>` get that shelter name saved with their signup. It is
unverified, since anyone can edit a link.

```bash
npm install
npm run dev   # http://localhost:4322/szervezetregisztracio (from the repo root launch config)
npm run build
```

Deploy: Cloudflare Pages project `csao-lilimesemuhelye`, connected to this
repo with root directory `csao`. A push to `main` that touches `csao/` builds
and deploys it. Wrangler and API calls read the token from `csao/.env`
(ignored by git).

## Signups

`functions/api/register.js` checks Turnstile and writes to the D1 database
`csao` (EU jurisdiction). Table changes go in `migrations/` and are applied
with `wrangler d1 migrations apply csao --remote` **before** pushing.

Local test with Cloudflare's test keys: put `TURNSTILE_SECRET` and
`TURNSTILE_HOSTNAMES` in `.dev.vars`, build with
`PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA`, then
`wrangler pages dev`. `npm test` covers the endpoint.

## Admin

`/admin` lists and deletes signups, one table per view (`?view=nok`,
`?view=szervezetek`). User `admin`; the password
is the `ADMIN_PASSWORD` Pages secret (12+ characters, otherwise the page stays
closed). Set or change it, then redeploy:

```bash
npx wrangler@4.170.0 pages secret put ADMIN_PASSWORD --project-name csao-lilimesemuhelye
```

Ten wrong passwords lock that IP address for 15 minutes.

## Questions after signup

Defined in `lib/questions.js`. `/api/register` returns a one-time key to a
resident (only its hash is stored) and `/api/answers` saves each answer with it.
Once every question is answered, the answers are locked. Signing up again with
the same details resumes unfinished questions.

## Consents

Both forms require checkboxes linking to the legal pages on the main site. Bump
`TERMS_VERSION` in `functions/api/register.js` when those texts change.

## Email

A new organisation gets the Sequenzy template `szervezet-meghivo` (slug
`untitled-transactional-email`) with its invite link, and a new mother gets
`mesezo-koszontes`, greeted by the last word of her name. Both are sent by
`lib/email.js` using the `SEQUENZY_SEND_KEY` Pages secret. A failed send is only
logged; the signup is kept. Local runs send nothing, because
`.dev.vars` has no key.

## Videos

`public/videos/` holds each H.264 mp4 and its `_poster.jpg` (Pages allows 25 MiB
per file). `functions/videos/[file].js` adds the partial requests iPhones need.
The small-screen 16:9 preview is anchored on the upper part of the
frame, where the face is.

`src/styles/global.css` is a copy of the marketing site's tokens, and
`src/components/Testimonials.astro` (below both signup forms) a copy of its
testimonial section. Their media loads from the site's Vercel Blob store.

## Not done yet

- Email notification of new signups.
- No retry or admin marker for a failed email.
- No deletion after the retention periods in the privacy policy.
