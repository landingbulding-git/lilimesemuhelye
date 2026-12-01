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

`src/styles/global.css` is a copy of the marketing site's tokens.

## Not done yet

- The signup forms do not send or store anything.
- Videos and the terms (Feltételek) are placeholders.
