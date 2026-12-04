# Setup — running the application

## Easiest: the private preview (iPhone / Chromebook)
The latest build is published as a **private Claude artifact** — a web page only you
can open while signed in to Claude. The link is in PROGRESS.md. Data you enter there
is saved in the preview's own storage and shows on any device where you open it.
It is not a public website.

## On a computer with Node.js 20+ (developers)
```bash
npm install
npm run dev          # http://localhost:5173 (also on your local network)
npm test             # unit tests (business rules)
npm run test:e2e     # browser acceptance tests (needs Playwright + Chromium)
npm run test:db      # Postgres schema tests (needs Postgres 16 binaries)
npm run build        # production build in dist/
npm run build:single # one self-contained dist/index.html (used for the preview)
```
When run this way the data is stored in that browser only (localStorage).

## From GitHub Codespaces (works on a Chromebook)
Open the repo on github.com → Code → Codespaces → Create. In the terminal:
`npm install && npm run dev`, then open the forwarded port 5173.
(Codespaces has a free monthly allowance on personal accounts; check before use.)

## Future: Supabase + Vercel (not set up yet — needs your authorization)
1. Create a free Supabase project; run `supabase/migrations/*.sql`.
2. Put the project URL and *anon* key in `.env.local` (never commit it):
   `VITE_SUPABASE_URL=...` and `VITE_SUPABASE_ANON_KEY=...`.
   The service-role key must never be placed in the website.
3. Connect the GitHub repo to a free Vercel project; add the same two variables.
Nothing here is deployed today.
