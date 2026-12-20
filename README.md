# ChangeWatch

**Know the moment a page changes — line by line.**
Change detection and briefing for grant notices, policy pages, hackathon rules, and competitor pricing.
Built for **Build Break — Virtual Hackathon, Week 1** with **Convex** + **Firecrawl**.

![ChangeWatch home](docs/screenshots/home-desktop.png)

## Run in 3 commands

```bash
npm install
npm run dev
# → open http://localhost:3000 — zero config, no login, no API keys needed
```

The three pre-crawled real public pages render immediately with their before/after line diffs. Click a card →
read the red/green lines → hit **Scan now**.

### Optional: live Convex + Firecrawl mode

```bash
cp .env.example .env.local   # fill NEXT_PUBLIC_CONVEX_URL and FIRECRAWL_API_KEY
npx convex dev               # pushes convex/schema.ts + functions, generates types, deploys to your dev deployment
npm run dev                  # the same UI now reads/writes Convex and runs the scanUrl action
```

When `NEXT_PUBLIC_CONVEX_URL` is set, the app switches to Convex automatically. Opening the page on an empty
deployment auto-seeds the same three demo monitors (idempotent, skips existing URLs). The UI, diff engine, and
fallback behavior are identical in both modes.

## What you get (Week 1)

| Screen | What it does |
| --- | --- |
| **Monitor feed** | Cards for every watched page: severity badge (`HIGH / MEDIUM / LOW`), change score, summary, mini diff preview, last check time, `Scan now`. |
| **Diff Inspector** | Three tabs — **Line diff** (unified diff with context, removed/added line lists, plain-language summary), **Pre-crawled snapshots** (before/after markdown side by side with provenance), **Version history** (every snapshot with sha256 + score). |
| **Add & Run log** | Add any public URL (SSRF-guarded validation, one-click sample URLs) and see a timestamped log of every seed load, add, live scan, and fallback. |

Dual-path reliability on purpose:

- **Live path** — `Scan now` → Firecrawl v2 scrape (markdown) → sha256 hash → deterministic line diff vs the latest
  snapshot → stored in Convex (`snapshots`, `diffs`) → reactive `useQuery` refreshes the UI without a reload.
- **Fallback path** — missing key, 402 credits, 429 rate limit, timeout, or a blocked target returns a typed
  fallback message instead of an error screen. Nothing in state is overwritten; the bundled **pre-crawled
  snapshots** stay fully usable. (`Saved to localStorage` in demo mode, `Browser storage` pill in the header.)

## Architecture

```
app/
  page.tsx                 ConvexApp when NEXT_PUBLIC_CONVEX_URL is set, otherwise LocalApp (browser demo)
  monitor/[id]/page.tsx    deep link into the Diff Inspector
  api/scan/route.ts        POST /api/scan — live Firecrawl scan for demo mode (never 500s on upstream failure)
  error.tsx, not-found.tsx error boundary + 404
components/
  ChangeWatchApp.tsx       shared dashboard UI (feed, inspector, add form, run log)
  ConvexApp.tsx            ConvexProvider + useQuery(api.monitors.listFull) + useAction(api.scans.scanUrl)
  LocalApp.tsx             localStorage store backed by the same pure reducers (lib/storeReducer.ts)
  DiffInspector.tsx, DiffView.tsx, MonitorCard.tsx, AddMonitorForm.tsx, RunLog.tsx
convex/
  schema.ts                watchedUrls · snapshots · diffs (3 tables + indexes)
  monitors.ts              listFull query, addMonitor mutation, seedDemo mutation, internal saveScan
  scans.ts                 "use node" action scanUrl → Firecrawl → saveScan
lib/
  diff.ts                  pure-TS sha256 + LCS line diff + change score + deterministic summary + unified hunks
  url.ts                   URL normalization/validation, blocks localhost / private / link-local / metadata hosts
  fallback.ts              failure classification → user-facing fallback messages
  scanCore.ts              shared Firecrawl v2 client (never throws; used by both the action and /api/scan)
  storeReducer.ts          pure state transitions (live ok / unchanged / fallback / error, add monitor)
  seed.ts + seed/snapshots.json   bundled pre-crawled snapshots
scripts/mock-firecrawl.mjs local stand-in for Firecrawl to exercise the live path without credits
```

### Convex schema (`convex/schema.ts`)

| Table | Fields |
| --- | --- |
| `watchedUrls` | `url`, `title`, `status` (`active`/`pending`/`paused`/`error`), `lastCheckedAt`, `lastHash`, `createdAt`, `category?`, `provenance?` — index `by_url` |
| `snapshots` | `monitorId`, `contentMd`, `contentHash` (sha256), `fetchedAt`, `changeScore` (0–100), `label?`, `source?` — index `by_monitor` |
| `diffs` | `monitorId`, `fromSnapshotId`, `toSnapshotId`, `addedLines[]`, `removedLines[]`, `summary`, `createdAt` — index `by_monitor` |

### Change score (deterministic, no LLM)

`score = min(100, round(changedLines / totalLines × 100 + min(40, 10 × criticalLineHits)))`, minimum 5 when
anything changed. Critical lines match deadline / eligibility / prize / budget / pricing / 마감 / 신청기간 / 연장 /
변경 / 지원대상 / 금액 / 일정 … Severity: `high ≥ 50`, `medium ≥ 20`, `low > 0`. The summary is generated from
the diff itself (heading change, date delta in days, line counts) so the same inputs always give the same result
in the browser, the API route, and the Convex action.

## Environment variables

Copy `.env.example` → `.env.local`. Nothing is required for the demo.

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | client + server | Convex deployment URL. When set, the app uses live Convex queries/actions. |
| `FIRECRAWL_API_KEY` | server only | Firecrawl key for live scans (Convex action env or Next.js route). Never sent to the browser. |
| `FIRECRAWL_API_URL` | server only | Optional endpoint override (default `https://api.firecrawl.dev/v2/scrape`). |

## Scripts

```bash
npm run dev          # next dev
npm run build        # next build (production)
npm run start        # next start
npm run typecheck    # tsc --noEmit
npm test             # vitest run (80 tests)
npm run convex:dev   # npx convex dev
npm run convex:deploy# npx convex deploy
node scripts/mock-firecrawl.mjs   # local Firecrawl stand-in for live-path testing (port 3999)
```

To exercise the live path locally without spending Firecrawl credits:

```bash
node scripts/mock-firecrawl.mjs &
FIRECRAWL_API_KEY=mock-key FIRECRAWL_API_URL=http://127.0.0.1:3999/scrape npm run dev
```

## Verification (run on 2026-12-20, local)

| Check | Command | Result |
| --- | --- | --- |
| Install | `npm install` | ok (80 packages) |
| Typecheck | `npm run typecheck` | **PASS** — 0 errors |
| Unit tests | `npm test` | **PASS** — 7 files, 80 tests (diff, sha256, URL/SSRF, fallback classification, Firecrawl scan core, scan route, store reducers, seed data) |
| Production build | `npm run build` | **PASS** — Next.js 16.5.3, routes `/`, `/monitor/[id]`, `/api/scan` |
| SSR render | `curl http://127.0.0.1:3011/` | 200, ~45 KB HTML in ~95 ms, first diff text already in HTML |
| Browser E2E (headless Chromium) | Playwright flow | first diff visible in ~0.5 s; 0 console errors; 0 horizontal overflow at 390 px; fallback banner rendered with no API key; add monitor + validation + run log verified |
| Live path E2E | mock Firecrawl | scan ok → version history 2 → 3, banner `LIVE SCAN COMPLETE · CHANGE SCORE 100 (HIGH)`, new snapshot + diff saved |
| Secret scan | `grep` / `git log -p` scan | no keys, tokens, or `.env` files committed; `.env.example` only |

> Deployment (Vercel + Convex) and public GitHub push are intentionally **not** done yet — pending approval.

## Snapshot provenance (honest labels)

All three seed monitors are public pages captured on **2026-12-20 (UTC)**; each monitor carries a `provenance`
note and each snapshot is tagged in the UI:

| Monitor | After snapshot | Before snapshot |
| --- | --- | --- |
| 기업마당 — 2025년 국산 양자기술 소부장 보급ㆍ활용 지원 사업 수요처 모집 연장 공고 | live capture (bizinfo.go.kr) | **illustrative** pre-extension state (deadline 2025.10.10 vs 2025.10.20, title without "연장") |
| 기업마당 — 2027년 1차 국가신약개발사업 신규지원 대상과제 통합 공고 | live capture (bizinfo.go.kr) | **illustrative** earlier state (deadline 2027.01.12 vs 2027.01.14, no inquiry section) |
| Build Break — Rules, Schedule & Week 1 Prizes | distilled from `buildbreak.sh/index.md` (updated 2026-12-20) | **illustrative** earlier capture (no Firecrawl prize line, Daytona-only credits, updated 2026-12-18) |

"Before" snapshots are clearly marked *illustrative reconstruction* in the UI (violet badge + provenance line);
contact emails/phone numbers were omitted from the captured notices.

## Roadmap — Week 2–5 (not built yet)

- **Week 2 · Sentry** — error and latency tracking around scans and actions.
- **Week 3 · Supermemory** — memory over change history for "when did this deadline last move?" questions.
- **Week 4 · Mastra** — agent-generated briefings and change classification on top of the deterministic score.
- **Week 5 · WorkOS** — sign-in and team-shared monitors, digests, and notification rules.

## Security notes

- No secrets in source; the Firecrawl key is read from server-side env only (Convex action or Next.js route).
- `lib/url.ts` blocks non-http(s) schemes, embedded credentials, `localhost`, `.local`/`.internal`, RFC1918,
  CGNAT, link-local/cloud-metadata (`169.254.169.254`), multicast/reserved ranges, and IPv6 loopback/ULA.
- Page content is rendered as plain text inside `<pre>` — no `dangerouslySetInnerHTML`, so crawled markdown
  cannot inject HTML/scripts.
- Markdown payloads are truncated at 200,000 characters before storage.
