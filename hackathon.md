# Hackathon log

- **Project:** ChangeWatch
- **Event:** Build Break
- **What it does:** Watches grant notices, policy pages, hackathon rules, and competitor pricing, and shows a deterministic line-by-line diff, a change score, and a plain-language summary whenever a page changes.
- **Live app:** not deployed
- **Repo:** none
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, firecrawl
- **Convex features:** schema, indexes, queries, mutations, actions, realtime queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-20T13:15:00Z
- **Last updated:** 2026-12-20T13:36:00Z

## Partner evidence

- **Convex:** 3-table schema with indexes, reactive feed query, add-monitor and seed mutations, `scanUrl` action (`convex/schema.ts`, `convex/monitors.ts`, `convex/scans.ts`, `components/ConvexApp.tsx`)
- **Firecrawl:** v2 scrape for markdown in the shared scan core, called by the Convex `scanUrl` action and the Next.js scan route (`lib/scanCore.ts`, `convex/scans.ts`, `app/api/scan/route.ts`)

## Problem & 3-Second Demo

Grant deadlines move, policy notices are amended, hackathon rules change, and competitor pricing pages get
edited — often by changing one line on a page people already read. Re-reading every page every day does not
scale, and generic "page changed" alerts do not say *what* changed.

Open the app (no login, no env vars): three pre-crawled real public pages render immediately at the top of the
home page with their before/after line diffs, severity badges, and change scores:

1. **기업마당 — 2025년 국산 양자기술 소부장 보급ㆍ활용 지원 사업 수요처 모집 연장 공고** — HIGH · score 59.
   Deadline moved `2025.10.10 → 2025.10.20 (+10 days later)` and the title gained "연장".
2. **기업마당 — 2027년 1차 국가신약개발사업 신규지원 대상과제 통합 공고** — MEDIUM · score 35.
   Deadline moved `2027.01.12 → 2027.01.14 (+2 days later)` and a 문의처 section was added.
3. **Build Break — Rules, Schedule & Week 1 Prizes** — LOW · score 9.
   Page updated date `2026-12-18 → 2026-12-20`, a Firecrawl prize line was added, and participant credits changed.

Click a card → the **Diff Inspector** shows the summary, removed/added lines, and a unified diff with context.
Click **Scan now** → a live Firecrawl scrape runs; on any failure a typed fallback banner appears and the
pre-crawled snapshots stay fully usable. Add any public URL in **Add monitor** and watch events land in the
**Run log**.

## Architecture

- **Frontend:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4). Server component chooses Convex mode when
  `NEXT_PUBLIC_CONVEX_URL` is set, otherwise the zero-config browser demo mode (`components/ConvexApp.tsx`,
  `components/LocalApp.tsx`); both render the same `components/ChangeWatchApp.tsx` dashboard.
- **Convex reactive DB (`convex/schema.ts`, `convex/monitors.ts`):** `watchedUrls`, `snapshots`, `diffs` with
  indexes `by_url` and `by_monitor(monitorId, fetchedAt|createdAt)`. `listFull` joins them into one query;
  `useQuery` updates the feed and inspector automatically after a scan.
- **`scanUrl` action (`convex/scans.ts`, Node runtime):** reads the monitor URL → Firecrawl v2 scrape (markdown)
  → internal mutation `saveScan` hashes content, diffs against the latest snapshot, stores snapshot + diff, and
  patches the monitor's `lastCheckedAt` / `lastHash`.
- **Firecrawl (`lib/scanCore.ts`):** single shared client (`POST https://api.firecrawl.dev/v2/scrape`,
  `formats: ["markdown"]`, `onlyMainContent: true`, bearer key, 25 s abort, 200k-char cap). Never throws.
- **Deterministic diff (`lib/diff.ts`):** pure-TS SHA-256, prefix/suffix-trimmed LCS line diff, 0–100 change score
  with a critical-line boost, and a summary built from the diff (title change, date delta in days, line counts) —
  no LLM needed, identical results in browser, route, and Convex action.
- **Graceful fallback (`lib/fallback.ts`):** HTTP 402 / 429 / 401 / 403 / 408 / 4xx / 5xx, aborts, network
  errors, missing key, invalid URL → `{ status: "fallback", reason, message }`. State is never mutated on
  fallback.
- **Demo mode (`components/LocalApp.tsx`, `lib/storeReducer.ts`, `app/api/scan/route.ts`):** bundled
  pre-crawled snapshots + pure reducers persisted to `localStorage`; live scans go through `POST /api/scan`,
  which uses the same `performFirecrawlScan()` core.

### Convex schema — 3 tables

| Table | Fields | Index |
| --- | --- | --- |
| `watchedUrls` | `url`, `title`, `status`, `lastCheckedAt`, `lastHash`, `createdAt`, `category?`, `provenance?` | `by_url(url)` |
| `snapshots` | `monitorId`, `contentMd`, `contentHash`, `fetchedAt`, `changeScore`, `label?`, `source?` | `by_monitor(monitorId, fetchedAt)` |
| `diffs` | `monitorId`, `fromSnapshotId`, `toSnapshotId`, `addedLines[]`, `removedLines[]`, `summary`, `createdAt` | `by_monitor(monitorId, createdAt)` |

### Where Firecrawl is used

- `lib/scanCore.ts` — `performFirecrawlScan()`: the only place that calls Firecrawl.
- `convex/scans.ts` — `scanUrl` action calls it with `process.env.FIRECRAWL_API_KEY` (Convex env var).
- `app/api/scan/route.ts` — `POST /api/scan` calls it for demo mode with `process.env.FIRECRAWL_API_KEY`
  (server-only; never exposed to the browser).
- `scripts/mock-firecrawl.mjs` — local stand-in used for E2E testing of the live path without credits.

> Reviewer note: `convex/_generated/*` was written locally from Convex's own codegen templates because this
> workspace had no deployment login at build time (`npx convex codegen` requires `CONVEX_DEPLOYMENT`). Running
> `npx convex dev` on first deploy regenerates these files automatically.

## Week 1 scope — implemented in this repository

- [x] Convex schema with the three tables, indexes, queries, mutations, and the `scanUrl` action.
- [x] Next.js App Router UI: Monitor feed, Diff Inspector (line diff / pre-crawled snapshots / version history),
      Add monitor form with validation, Run log. Deep link `/monitor/[id]`.
- [x] Pre-crawled real public page changes rendered on first paint with zero login (SSR + bundled seed).
- [x] Live "Scan now" via Firecrawl with graceful fallback (missing key, 402, 429, timeout, blocked, network).
- [x] Add Monitor URL form with SSRF-guarded validation (blocks localhost/private/link-local/credentials) and
      one-click sample URLs.
- [x] Deterministic diff, change score, severity, plain-language summary, SHA-256 content hash.
- [x] `.env.example`, `.gitignore` (`.env*` ignored), no hardcoded secrets; README with 3-line run commands.
- [x] Unit tests (80), TypeScript typecheck, production build, browser E2E (fallback + live path via mock).

## Week 2–5 roadmap — NOT built yet (no features claimed)

- **Week 2 · Sentry** — error and latency tracking around scans and actions.
- **Week 3 · Supermemory** — memory over change history for questions like "when did this deadline last move?".
- **Week 4 · Mastra** — agent-generated briefings and change classification on top of the deterministic score
  (the only planned LLM usage; Week 1 uses no AI models).
- **Week 5 · WorkOS** — sign-in, team-shared monitors, digests, and notification rules.

## Verification Checklist (Incognito)

- [x] First meaningful diff visible < 3s (no auth wall) — local: SSR HTML ~45 KB in ~95 ms, first diff painted in
      ~0.5 s in headless Chromium. *(Live URL check pending deployment.)*
- [x] Live Firecrawl scan updates the feed without reload — verified locally against `scripts/mock-firecrawl.mjs`
      (`POST /api/scan` ok → version history 2 → 3, new snapshot + diff). *(Real Firecrawl key + Convex deployment
      pending approval.)*
- [x] No API keys or secrets in client bundle / git history — `.env.example` holds names only; key is server-only.
- [ ] Live URL opens in incognito — pending Vercel + Convex deployment.
- [ ] Public GitHub repository — pending owner approval to push.

## Local verification (2026-12-20 UTC)

| Check | Command | Result |
| --- | --- | --- |
| Install | `npm install` | PASS (80 packages) |
| Typecheck | `npm run typecheck` | PASS — 0 errors |
| Unit tests | `npm test` | PASS — 7 files, 80 tests |
| Production build | `npm run build` | PASS — Next.js 16.5.3 (routes `/`, `/monitor/[id]`, `/api/scan`) |
| Fallback E2E | Playwright, no `FIRECRAWL_API_KEY` | PASS — amber fallback banner, state unchanged, run log entry, 0 console errors |
| Live-path E2E | Playwright + mock Firecrawl | PASS — `LIVE SCAN COMPLETE · CHANGE SCORE 100 (HIGH)`, version history 2 → 3 |
| Mobile | 390 × 844 | PASS — no horizontal overflow |
| Secret scan | regex scan of working tree + git history | PASS — no keys/tokens/emails committed |

## Pre-crawled snapshot provenance

Captured 2026-12-20 (UTC) from public pages; every monitor shows a provenance note and every snapshot is labeled.
"After" snapshots are live captures (`derived: false`); "Before" snapshots are **illustrative reconstructions**
(`derived: true`, violet "illustrative" badge) of an earlier state of the same notice, used to demonstrate the
diff. Contact emails and phone numbers were omitted from the captured notices.

- 기업마당 (bizinfo.go.kr) quantum grant extension notice — `PBLN_000000000115550`
- 기업마당 (bizinfo.go.kr) 2027 national drug development grant — `PBLN_000000000128404`
- BUILD BREAK rules/schedule — `https://buildbreak.sh/` (`index.md`, page updated 2026-12-20)

## Log

### 2026-12-20 - working tree

Built the ChangeWatch Week 1 MVP from scratch: Convex schema (`watchedUrls`, `snapshots`, `diffs`), reactive
`listFull` query, `addMonitor` + `seedDemo` mutations, and the `scanUrl` action calling Firecrawl
(`convex/schema.ts`, `convex/monitors.ts`, `convex/scans.ts`). Added the Next.js dashboard with a 3-card monitor
feed, Diff Inspector (line diff, pre-crawled snapshots, version history), Add Monitor form, and Run log, plus a
zero-config demo store backed by three pre-crawled real public page changes (`components/`, `lib/seed/`,
`lib/storeReducer.ts`). Added deterministic diff/scoring/summary, SSRF-guarded URL validation, graceful fallback
classification, and a shared Firecrawl scan core used by both Convex and `/api/scan` (`lib/diff.ts`, `lib/url.ts`,
`lib/fallback.ts`, `lib/scanCore.ts`, `app/api/scan/route.ts`). Verified with 80 unit tests, `tsc --noEmit`,
`next build`, and headless browser E2E for fallback and mock live scans.
