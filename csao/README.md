# csao.lilimesemuhelye.hu

Separate Astro app for shelter organisations and the women living there.
No tracking scripts here, on purpose.

| Page | Who signs up |
|---|---|
| `/` | women living in the shelters |
| `/szervezetregisztracio` | organisations |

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

`src/styles/global.css` is a copy of the marketing site's tokens.

## Not done yet

- Organisation approval and shelter invite links.
- No page to view signups yet (use `wrangler d1 execute csao --remote`).
- Videos and the terms (Feltételek) are placeholders.
