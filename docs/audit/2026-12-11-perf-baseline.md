# Performance baseline (before) — web, 2026-12-11

Method: `next build` + `next start` (production, localhost:3100), Lighthouse (default mobile
emulation + simulated throttling), headless Chrome. Public pages only: authenticated pages need a
seeded API and were NOT measured. Localhost: no WAN latency, so absolute values are optimistic;
use them as relative before/after.

| Page | Perf | A11y | Best practices | FCP | LCP | TBT | CLS | Speed Index |
|---|---|---|---|---|---|---|---|---|
| `/fr` (landing) | 95 | 95 | 96 | 1.1 s | 1.1 s | 250 ms | 0 | 1.5 s |
| `/fr/auth/login` | 99 | 94 | 96 | 0.9 s | 0.9 s | 120 ms | 0 | 0.9 s |
| `/fr/legal/cgu` | 96 | 98 | 96 | 0.9 s | 0.9 s | 220 ms | 0 | 0.9 s |

Targets: LCP < 2.5 s (met by a wide margin), TBT < 200 ms (landing 250 ms: miss), CLS < 0.1 (met).

Bundles (`next build`): shared First Load JS 105 kB; routes 105–154 kB (largest:
`dashboard/playlists/[id]/edit` 154 kB, `dashboard/account` 147 kB, `child/watch/[videoId]` 147 kB).

## Findings

| # | Finding | Evidence | Severity |
|---|---|---|---|
| P1 | Brand primary `#1c90d8` on white = 3.48:1 (WCAG AA needs 4.5:1): primary buttons (white text) and links fail on landing and login | Lighthouse `color-contrast` | Medium (a11y, design system) |
| P2 | Landing TBT 250 ms; ~12 kB legacy JS polyfills (`Array.prototype.at` …) in shared chunk `8200-*.js`; unused JS | Lighthouse | Low |
| P3 | `/fr` → `/` redirect costs ~610 ms on landing (locale redirect) | Lighthouse `redirects` | Low |
| P4 | Anonymous visitors trigger `POST /auth/refresh` (connection refused here) on every page load: console error + wasted request | Lighthouse `errors-in-console` | Low |
| P5 | Mobile TV home: one `getVideos` request per playlist, sequential batches of 5, then 3 more requests (N+1; 20 playlists ≈ 24 requests) | `mobile/src/screens/child/PlaylistsScreen.tsx:114-135` | High (TV startup) |
| P6 | No request cache/deduplication layer (no React Query/SWR) on web or mobile | package.json | Medium |
| P7 | Web child home fetches global `videos.search` and unfiltered `playlists.list` (see content-scope finding) | `child/playlists/page.tsx:63-70` | High (also a child-safety issue) |

Not measured (needs seeded backend): LCP/INP on child home, playlist detail and watch pages; mobile
profiler traces. Next step is to measure them against a seeded local API before changing code.
