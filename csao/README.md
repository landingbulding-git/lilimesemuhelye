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

Deploy: a second Vercel project on this repo with **Root Directory = `csao`**,
domain `csao.lilimesemuhelye.hu`.

`src/styles/global.css` is a copy of the marketing site's tokens.

## Not done yet

- The signup forms do not send or store anything.
- Home page title, videos and the terms (Feltételek) are placeholders.
