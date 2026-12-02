<<<<<<< HEAD
# FullTime — every football match in one board

A matchday SaaS dashboard: live scores, fixtures, results, competitions and league tables for
every competition you follow, on any date, in one fast interface.

## What it does

- **Match board by date** — a date strip with the surrounding week, grouped by competition,
  with live matches surfaced first.
- **Live state** — in-play matches show the minute and pulse a live badge; the board and match
  pages refresh themselves every 30 seconds while something is live.
- **Filters and search** — filter by status (All / Live / Upcoming / Results), by competition,
  or by free-text team and competition search. Filters live in the URL, so a filtered board can
  be shared.
- **Following** — star any team on a match card to build a personal board
  (`★ Following`). Selections persist in `localStorage` when signed out, and sync to Supabase when
  signed in.
- **Accounts (Supabase)** — email/password sign up and login on `/auth`, automatically merging
  any locally starred teams into your account.
- **Match detail** — scoreboard with half-time score, venue, kickoff and a goal/card timeline.
- **Competitions** — every tracked competition with today's fixture count, linking to its table
  and fixtures.
- **League tables** — position, played, W/D/L, goals, goal difference, points and last-five form.

## Stack

| Layer    | Choice                                                          |
| -------- | --------------------------------------------------------------- |
| Server   | Node 22+, Express 5, TypeScript (ESM)                            |
| Client   | React 19, React Router 7, Vite 8                                 |
| Shared   | `shared/types.ts` — one domain model for API and UI              |
| Tests    | `node:test` via `tsx` (fixture engine + real HTTP assertions)    |
| Hosting  | Single Node process serving the built client and `/api`          |

## Data sources

The server picks a provider at startup (`server/providers/index.ts`):

1. **API-Football / api-sports.io** when `FOOTBALL_API_KEY` is set — real fixtures, live scores
   and standings, cached (20 s for live days, 5 min for other days, 30 min for tables).
2. **Demo feed** otherwise — a deterministic fixture engine (`server/providers/demo.ts`) over a
   real competition/team catalogue, so the product is fully explorable without a paid feed.

The UI always states which source it is showing: a badge in the header (`Demo data` / `Live
data`) and a notice on each page. Demo fixtures are never presented as real results.

### Enabling live data

```bash
FOOTBALL_API_KEY=your_api_sports_key     # required for live data
FOOTBALL_API_BASE_URL=https://v3.football.api-sports.io   # optional override
FOOTBALL_API_HOST=v3.football.api-sports.io               # optional override (RapidAPI)
```

Add the key in **Settings → Environment variables**. `PORT` is provided by the platform.

## Run locally

```bash
npm install
npm run dev:server     # API on http://127.0.0.1:3000
npm run dev:client     # Vite dev server on http://127.0.0.1:5173 (proxies /api)
```

Production-style run:

```bash
npm run build          # tsc -> dist/server, vite -> dist/client
npm start              # node dist/server/index.js on 0.0.0.0:$PORT
```

## Checks

```bash
npm run typecheck      # client + server TypeScript
npm run build
npm test               # 8 tests: fixture engine determinism, statuses, scores, standings, HTTP API
```

## API

| Method | Route                          | Notes                                                    |
| ------ | ------------------------------ | -------------------------------------------------------- |
| GET    | `/api/health`                  | `{ ok, provider, liveData, time }`                        |
| GET    | `/api/config`                  | `{ supabaseUrl, supabaseAnonKey }` public client config   |
| GET    | `/api/matches?date=YYYY-MM-DD` | `{ provider, date, count, matches[] }`; also `status`, `league`, `q` |
| GET    | `/api/matches/:id`             | `{ provider, match }` or 404                              |
| GET    | `/api/leagues?date=YYYY-MM-DD` | `{ provider, date, leagues[], counts }`                    |
| GET    | `/api/standings?league=ID`     | `{ provider, league, rows[] }`; optional `season`          |

Any other `/api/*` path returns a JSON 404; unknown non-API paths serve the SPA.

## Project layout

```
index.html            client entry
src/                  React app (pages, components, api client, helpers)
server/               Express app, providers (apiFootball, demo), cache, catalogue
shared/types.ts       domain types shared by server and client
test/                 node:test suite
```

## Notes

- Run [`supabase/schema.sql`](supabase/schema.sql) in your Supabase SQL Editor and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (or `SUPABASE_URL` / `SUPABASE_ANON_KEY`) to enable login, signup, and cloud sync.
- Competition/team lists in demo mode come from `server/data/catalog.ts`.
=======
# final-fooTBALL
>>>>>>> origin/main
