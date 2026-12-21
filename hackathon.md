# Hackathon log

**Architecture:** Firecrawl v2 → SSRF 가드 → 결정론 라인 Diff → Convex 3테이블 실시간 구독
**Keyless 10-second demo:** 앱 열기 → 첫 화면 상단 **▶ Live Diff + SSRF 차단 시뮬레이터** 1클릭 → 샘플 페이지가 diff 하이라이트로 갱신되고 `http://127.0.0.1:8080/admin` · `http://169.254.169.254/latest/meta-data/` 요청이 `BLOCKED · private_host` 배지·Run log로 차단됨 (Firecrawl 키·로그인 불필요, 1초 이내)
**Verified (2026-12-21 UTC):** `tsc --noEmit` 0 errors · `vitest` 92/92 PASS (8 files) · `next build` PASS · Playwright E2E 25/25 PASS (+ live-path 6/6) + secret scan PASS

- **Project:** ChangeWatch
- **Event:** Build Break
- **What it does:** Watches grant notices, policy pages, hackathon rules, and competitor pricing, and shows a deterministic line-by-line diff, a change score, and a plain-language summary whenever a page changes.
- **Live app:** https://changewatch-virid.vercel.app
- **Repo:** https://github.com/antjs2109-make/changewatch
- **Frontend:** https://changewatch-virid.vercel.app (Vercel production · Next.js 16)
- **Convex deployment:** not deployed (code complete; awaits `npx convex deploy` login)
- **Components:** none
- **Partner stack:** convex, firecrawl
- **Convex features:** schema, indexes, queries, mutations, actions, realtime queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-20T13:15:00Z
- **Last updated:** 2026-12-21T05:45:00Z

## Partner evidence

- **Convex:** 3-table schema with indexes, reactive feed query, add-monitor and seed mutations, `scanUrl` action, `simulateScan` mutation (keyless live-diff simulator) (`convex/schema.ts`, `convex/monitors.ts`, `convex/scans.ts`, `components/ConvexApp.tsx`)
- **Firecrawl:** v2 scrape for markdown in the shared scan core, called by the Convex `scanUrl` action and the Next.js scan route (`lib/scanCore.ts`, `convex/scans.ts`, `app/api/scan/route.ts`). The keyless simulator does **not** call Firecrawl — it labels its snapshot `source: "simulator"`.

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
Click **▶ Live Diff + SSRF 차단 시뮬레이터** (top of the first screen, no key, no login) → within ~0.1 s:
① a sample page (기업마당 quantum grant) is re-crawled as a clearly labeled simulated snapshot — the deadline
moves `2025.10.20 → 2025.10.27 (+7 days later)`, the added extension note is highlighted green, the old deadline
red, and the score badge + Diff Inspector update live (Convex `useQuery` subscription in Convex mode, React state
stream in demo mode); ② `http://127.0.0.1:8080/admin` and `http://169.254.169.254/latest/meta-data/` go through the
real `validateMonitorUrl` SSRF guard and come back `BLOCKED · private_host` with the matched rule
(`loopback 127.0.0.0/8`, `link-local / cloud metadata 169.254.0.0/16`) plus two Run-log entries. A second click
stacks another diff (`2025.11.03`), never duplicating the note; simulated snapshots are always badged
`simulated · keyless` so they are never mistaken for a Firecrawl capture.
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
- **Keyless simulator (`lib/simulator.ts`, `convex/monitors.ts: simulateScan`, `components/ChangeWatchApp.tsx`):**
  one hero button runs `runLocalSimulation()` (demo mode) or the `simulateScan` mutation (Convex mode, reactive
  `listFull` push). `simulatePageUpdate()` deterministically extends a deadline range by 7 days and/or moves the
  `Page updated` date, writing `source: "simulator"` through the same `applyScanOutcome` / `persistSnapshot`
  reducer and diff engine as a live scan. `runSsrfGuardProbes()` passes internal URLs through `validateMonitorUrl`
  and returns `privateHostRule()` (loopback / link-local metadata) for the badge + run log. No key, no network
  call, no LLM.
- **Demo mode (`components/LocalApp.tsx`, `lib/storeReducer.ts`, `app/api/scan/route.ts`):** bundled
  pre-crawled snapshots + pure reducers persisted to `localStorage`; live scans go through `POST /api/scan`,
  which uses the same `performFirecrawlScan()` core.

### Convex schema — 3 tables

| Table | Fields | Index |
| --- | --- | --- |
| `watchedUrls` | `url`, `title`, `status`, `lastCheckedAt`, `lastHash`, `createdAt`, `category?`, `provenance?` | `by_url(url)` |
| `snapshots` | `monitorId`, `contentMd`, `contentHash`, `fetchedAt`, `changeScore`, `label?`, `source?` (`seed`/`firecrawl`/`fallback`/`simulator`) | `by_monitor(monitorId, fetchedAt)` |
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
- [x] Keyless 1-click **Live Diff + SSRF 차단 시뮬레이터** at the top of the first screen: simulated live diff
      highlight + SSRF-blocked badges/run log for `127.0.0.1:8080/admin` & `169.254.169.254/latest/meta-data/`
      (works in demo mode and as the Convex `simulateScan` mutation → reactive `useQuery`).
- [x] Live "Scan now" via Firecrawl with graceful fallback (missing key, 402, 429, timeout, blocked, network).
- [x] Add Monitor URL form with SSRF-guarded validation (blocks localhost/private/link-local/credentials) and
      one-click sample URLs.
- [x] Deterministic diff, change score, severity, plain-language summary, SHA-256 content hash.
- [x] `.env.example`, `.gitignore` (`.env*` ignored), no hardcoded secrets; README with 3-line run commands.
- [x] Unit tests (92), TypeScript typecheck, production build, browser E2E (simulator + fallback + live path via mock).

## Week 2–5 roadmap — NOT built yet (no features claimed)

- **Week 2 · Sentry** — error and latency tracking around scans and actions.
- **Week 3 · Supermemory** — memory over change history for questions like "when did this deadline last move?".
- **Week 4 · Mastra** — agent-generated briefings and change classification on top of the deterministic score
  (the only planned LLM usage; Week 1 uses no AI models).
- **Week 5 · WorkOS** — sign-in, team-shared monitors, digests, and notification rules.

## Verification Checklist (Incognito)

- [x] First meaningful diff visible < 3s (no auth wall) — local: SSR HTML ~46 KB in ~0.13 s, first diff painted in
      ~0.65 s in headless Chromium. *(Live URL verified 2026-12-21 05:42 UTC: HTTP 200, 3 pre-crawled cards rendered.)*
- [x] Keyless simulator: 1 click → result in ~0.1 s (`< 10 s`), live diff highlight on a sample page + 2/2 SSRF
      probes `BLOCKED · private_host` + 2 run-log entries; second click stacks another diff; 0 console errors.
      *(Works in demo mode (React state stream); the Convex `simulateScan` → `useQuery` path is typechecked and
      shares the same `simulatePageUpdate`/`persistSnapshot` code but awaits the first Convex deployment.)*
- [x] Live Firecrawl scan updates the feed without reload — verified locally against `scripts/mock-firecrawl.mjs`
      (`POST /api/scan` ok → version history 2 → 3, new snapshot + diff). *(Real Firecrawl key + Convex deployment
      pending approval.)*
- [x] No API keys or secrets in client bundle / git history — `.env.example` holds names only; key is server-only.
- [x] Live URL opens in incognito — https://changewatch-virid.vercel.app HTTP 200 (curl + headless browser, 2026-12-21 05:42 UTC); 3 pre-crawled cards and keyless simulator verified on the live URL (1 click → MEDIUM · 40 diff + 2/2 SSRF `BLOCKED · private_host` + 2 run-log entries). Live site runs zero-config demo mode; Convex deployment awaits login.
- [x] Public GitHub repository — https://github.com/antjs2109-make/changewatch (public, `main` pushed 2026-12-21 05:38 UTC).

## Local verification (2026-12-21 UTC)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | PASS — 0 errors |
| Unit tests | `npm test` | PASS — 8 files, 92 tests (+12 simulator tests) |
| Production build | `npm run build` | PASS — Next.js 16.5.3 (routes `/`, `/monitor/[id]`, `/api/scan`) |
| SSR render | `curl http://127.0.0.1:3011/` | 200, ~46 KB HTML in ~0.13 s, first diff + simulator button in HTML |
| Keyless simulator E2E | Playwright, no `FIRECRAWL_API_KEY`, no login | PASS — 25/25 checks: result in ~0.1 s, added `2025.10.27` / removed `2025.10.20`, score badge, 2/2 `BLOCKED · private_host`, 2 run-log entries, inspector switched (`3 versions · 2 diffs · simulated`), 2nd click `2025.11.03` / `4 versions · 3 diffs`, 0 console errors, 390 px overflow 0 |
| Fallback E2E | Playwright, no `FIRECRAWL_API_KEY` | PASS — amber `GRACEFUL FALLBACK` banner, state unchanged, run log entry |
| Live-path E2E | Playwright + mock Firecrawl | PASS — 6/6 checks: `LIVE SCAN COMPLETE · CHANGE SCORE 100 (HIGH)`, version history 2 → 3, simulator still blocks SSRF alongside live mode |
| Mobile | 390 × 844 | PASS — no horizontal overflow (before and after simulator) |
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

### 2026-12-21 — GitHub publish + Vercel production deploy

- Public repo created: https://github.com/antjs2109-make/changewatch (`main` = 67938f3, 62 tracked files, secret scan clean).
- Vercel production deployment (`vercel --prod`, project `changewatch`): https://changewatch-virid.vercel.app (deployment id `changewatch-9phrx1ajx-antjs2109-9199`). Build PASS on Vercel (Next.js 16, 20 s).
- Live verification 2026-12-21 05:42 UTC: `GET /` HTTP 200 (46.6 KB), 3 sample cards and the **▶ Live Diff + SSRF 차단 시뮬레이터** button render; 1 click → live diff MEDIUM · 40 (+2/−1 lines) and 2/2 SSRF probes `BLOCKED · private_host`; `POST /api/scan` with `http://127.0.0.1:8080/admin` → 400 `private_host`. Screenshot: `browser/changewatch-live-simulator-2026-12-21-144227.png`.

### 2026-12-21 — keyless Live Diff + SSRF simulator (9edf741)

Applied the final Gemini red-team feedback: added the keyless 1-click **Live Diff + SSRF 차단 시뮬레이터** at the top
of the first screen (`components/ChangeWatchApp.tsx`, `components/LocalApp.tsx`, `components/ConvexApp.tsx`,
`lib/simulator.ts`, `convex/monitors.ts: simulateScan`, `convex/schema.ts` source `simulator`). One click updates a
sample page through the same diff engine/reducer as a live scan (deadline +7 days, green/red highlighted lines,
score, Diff Inspector switch — `source: "simulator"`, badged `simulated · keyless`) and runs
`127.0.0.1:8080/admin` + `169.254.169.254/latest/meta-data/` through the real `validateMonitorUrl` guard 
(`privateHostRule`: loopback / link-local metadata) showing `BLOCKED · private_host` badges and run-log entries.
Extended `lib/url.ts` with `privateHostRule`, split `ScanOkOutcome.provider` (`firecrawl` | `simulator`), added
Run-log kind `simulator` / status `blocked`. Added 12 simulator unit tests (`lib/__tests__/simulator.test.ts`).
Re-verified: `tsc --noEmit` 0 errors, `vitest` 92/92 (8 files), `next build` PASS, Playwright E2E 25/25 (keyless) +
6/6 (mock live path), secret scan PASS. README/hackathon.md now lead with the 3-line architecture / keyless 10-second
demo / verification summary.

### 2026-12-20 - 1be1259

Built the ChangeWatch Week 1 MVP from scratch: Convex schema (`watchedUrls`, `snapshots`, `diffs`), reactive
`listFull` query, `addMonitor` + `seedDemo` mutations, and the `scanUrl` action calling Firecrawl
(`convex/schema.ts`, `convex/monitors.ts`, `convex/scans.ts`). Added the Next.js dashboard with a 3-card monitor
feed, Diff Inspector (line diff, pre-crawled snapshots, version history), Add Monitor form, and Run log, plus a
zero-config demo store backed by three pre-crawled real public page changes (`components/`, `lib/seed/`,
`lib/storeReducer.ts`). Added deterministic diff/scoring/summary, SSRF-guarded URL validation, graceful fallback
classification, and a shared Firecrawl scan core used by both Convex and `/api/scan` (`lib/diff.ts`, `lib/url.ts`,
`lib/fallback.ts`, `lib/scanCore.ts`, `app/api/scan/route.ts`). Verified with 80 unit tests, `tsc --noEmit`,
`next build`, and headless browser E2E for fallback and mock live scans.
