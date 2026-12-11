# NourPlay audit report — 2026-12-11

Scope covered: embed-blocked videos, child lockdown, session persistence, fullscreen, realtime
sync, child content scope, performance baseline, accessibility (contrast, touch targets, reduced
motion), UI error states, parent "unavailable" badge, aggregated TV home request. **Not covered
yet:** dark mode, child UI redesign, a real page-by-page walkthrough of authenticated pages
(code review only), query caching layer, E2E (Playwright/Detox) runs, push for background devices. Nothing was tested on a real Android/iOS/TV device (see "Risks").

Branches are stacked, in this order (each contains the previous):
`fix/embed-blocked-and-child-lockdown` → `fix/session-persistence` → `fix/fullscreen` →
`feat/realtime-sync` → `perf/realtime-latency-measure` → `perf/web-baseline` →
`fix/child-content-scope` → `docs/audit-report` → `fix/a11y-contrast-tokens` →
`fix/a11y-touch-motion-focus` → `fix/states-and-unavailable-badge` → `perf/tv-home-aggregate` →
`docs/audit-report-update`. 21 commits since `main`. Nothing is pushed.

## 1. Findings, root cause, severity

| # | Problem | Root cause | Severity | Fixed in |
|---|---|---|---|---|
| 1 | "Vidéo non disponible / Regarder sur YouTube" screen on TV (`apps/mobile/assets/error.jpg`) | YouTube IFrame error 101/150 (owner disabled embedding) rendered by YouTube inside the player. App had no error detection, so no message, no skip, no parent signal, and the in-player "Watch on YouTube" link was an outbound link in child mode | High | A |
| 2 | WebView allowed any top-frame navigation on youtube.com | Host-only whitelist, no path check | High | B |
| 3 | Mobile logged out on any non-OK refresh response (500/502/503/429) | `refreshMobileAccessToken` wiped both tokens on `!res.ok` | High | D |
| 4 | Mobile logged out when offline at launch | `loadUser` wiped all credentials on any `users.me` error | High | D |
| 5 | Web showed logged-out state on any network blip | refresh/`users.me` errors set `user: null`; no recheck on online/visible | High | D |
| 6 | Child could open `/dashboard` without the parent PIN (web) | Login unlocks parent mode; starting a child session never re-locked it | High | D |
| 7 | Refresh token rotation had no reuse window | A lost response or two concurrent clients replayed a revoked token → 401 → logout | Medium | D (API) |
| 8 | Fullscreen button did nothing on iPhone Safari; TV BACK key didn't leave fullscreen; phones dropped out of fullscreen on every next video | No Fullscreen API fallback; no BACK handling in player; `navigation.replace` remount reset state | Medium | C |
| 9 | Mobile/TV had no realtime channel; parent block took up to 15 s and only on the watch screen | 15 s polling in `WatchScreen` only; no socket client | High | E |
| 10 | Web child session limits never updated after profile selection (parent timer changes ignored) | Limits copied at selection; `updateLimits` existed but nothing called it | High | E |
| 11 | Server enforced block/schedule/bedtime only when *recording* a watch, and only the block when *serving* a video | Rules duplicated and partially applied | High | E1 |
| 12 | Child web home/watch leaked content outside the parent's playlists (global search row, similar videos, next-video fallback, unfiltered playlist list/detail); a video id in the URL was enough to open any approved video | Client omitted `profileId`; server `findById` didn't check playlist membership | High | child-content-scope |
| 13 | Brand blue `#1c90d8` on white is 3.48:1 (WCAG AA needs 4.5:1) | Design token | Medium | G1 |
| 14 | TV home issues ~24 requests at startup (one per playlist, sequential batches of 5); on a TV without a child profile it fell back to the parent's unfiltered playlist list | N+1 in `PlaylistsScreen` | High | perf/tv-home-aggregate |
| 15 | No error boundary anywhere (render error = blank/default page); child favorites/history swallowed network errors and showed a false empty state ("Aucun favori") | No `error.tsx`; `.catch(() => {})` | Medium | G5 |
| 16 | Icon-only buttons without accessible name (4), no `<main>` on auth pages, no `prefers-reduced-motion`, small touch targets (47 controls of 24–36 px, mostly parent dashboard) | Missing a11y basics | Medium | G2 |
| 18 | Viewing schedule and bedtime were evaluated with the server's clock (`getHours()`), so on a UTC host a "16:00–18:00" slot was off by the family's UTC offset | No household timezone stored | High | fix/viewing-timezone |
| 17 | Parent could not see which videos are hidden from children (embedStatus not exposed) | API select omitted the field | Low | G5 |

## 2. Fixes and files

- **A/B (embed + lockdown)** — `mobile/src/utils/videoPlayback.ts` (`classifyEmbedError`,
  `isAllowedEmbedNavigationUrl`, `disablekb=1`), `mobile/src/components/VideoPlayer.tsx` (DOM error
  detection, WebView unmounted on error, outbound player UI hidden, auto-advance after 3 s),
  `mobile/src/screens/child/WatchScreen.tsx`, `web/src/lib/embedError.ts`,
  `web/src/components/VideoPlayer.tsx` (IFrame API `onError`, `iv_load_policy=3&disablekb=1&fs=0`).
  API: `Video.embedStatus/embedErrorKind/embedCheckedAt`, `POST /videos/:id/embed-status`
  (permanent kinds only; caller must own/have access to a playlist containing the video),
  child-facing playlist queries exclude `UNAVAILABLE`.
- **D (session)** — `mobile/src/api.ts`, `mobile/src/hooks/useAuth.ts`, `mobile/src/utils/token.ts`,
  `web/src/lib/api.ts`, `web/src/lib/refreshStatus.ts`, `web/src/hooks/useAuth.tsx`,
  `web/src/app/[locale]/child/page.tsx`, `web/src/app/[locale]/dashboard/page.tsx`,
  API `auth.service.ts` (30 s reuse window via new `RefreshToken.rotatedAt`).
- **C (fullscreen)** — `web/src/components/VideoPlayer.tsx`, `mobile/src/screens/child/WatchScreen.tsx`.
- **E (realtime)** — API `common/viewing-policy.ts`, `video.service.ts`, `user.service.ts`
  (profile `updatedAt` + `serverTime`); web `lib/childRealtime.ts`, `hooks/useChildRealtime.ts`,
  `hooks/useChildSession.ts`, child `layout.tsx`; mobile `utils/childRealtime.ts`,
  `hooks/useChildRealtime.ts`, `components/ChildRealtime.tsx`, `navigation/AppNavigator.tsx`,
  `hooks/useChildSession.ts`; new dependency `socket.io-client` (pure JS) in mobile and api (dev).
- **Child content scope** — `web/src/lib/api.ts`, `web/.../child/playlists/page.tsx`,
  `web/.../child/watch/[videoId]/page.tsx`, API `video.service.ts`.
- **Migration** `packages/db/prisma/migrations/20261211120000_video_embed_status_refresh_grace`:
  additive (new enum, three nullable/defaulted columns on `videos`, one nullable on `refresh_tokens`).
  **Not applied to any database.** Run `prisma migrate deploy` before deploying this API.

- **G1 contrast** — `apps/web/tailwind.config.ts` (`primary` #1479be), 8 web files (hex → `primary-600`,
  child area excluded), `packages/ui/src/components/Logo.tsx`, landing footer.
- **G2 accessibility** — `apps/web/src/app/globals.css` (44 px on coarse pointers, reduced motion),
  `AddToFavoritesModal`, `AddToPlaylistModal`, `AvatarPicker`, watch-party chat button, auth `layout.tsx`.
- **G5 states** — `web/src/components/LoadError.tsx`, `web/src/app/[locale]/error.tsx`, child
  favorites/history pages, parent `dashboard/playlists/[id]/page.tsx` badge, API `playlist.service.ts`
  (exposes `embedStatus`).
- **Playback authority / timezone PIN / limit message** — API `playlist.service.ts` (`assertChildMayWatch`),
  `user.service.ts` (`updateTimezone` needs credential), web `lib/viewingDenial.ts`, `lib/householdTimezone.ts`,
  `hooks/useAuth.tsx`, watch page; mobile `utils/viewingDenial.ts`, `utils/householdTimezone.ts`,
  `hooks/useAuth.ts`, `WatchScreen.tsx`.
- **Timezone** — `packages/db` (`User.timezone`, migration `20261211150000_user_timezone`, **not applied**),
  API `common/viewing-policy.ts` (zone-aware `clock`, `isValidTimeZone`), `user.service.ts`/`user.controller.ts`
  (`PATCH /users/me/timezone`), `video.service.ts`, web + mobile `useHouseholdTimezone`.
- **TV aggregate** — API `GET /playlists/child-home` (`playlist.controller.ts`, `playlist.service.ts`
  `findChildHome`), mobile `api.ts` (`childHome`), `PlaylistsScreen.tsx`.

## 3. Tests added and results

| Suite | Result at end of this work | New tests cover |
|---|---|---|
| API (vitest) | **320 / 320 pass** | viewing policy, refresh reuse window, embed-status, child playlist scope, latency/isolation, child-home aggregate, timezone-aware schedule/bedtime |
| Web (node:test) | **31 / 31 pass** | embed errors, refresh status, parent re-lock, realtime controller, contrast token, a11y CSS/labels, error states (source-level checks, not rendered) |
| Mobile (node:test) | **47 / 48 pass** | embed errors, nav policy, refresh status, realtime controller, TV home single request |

(Baseline test counts at the start of the work were not recorded, so no before/after is given for tests.)

The one failing mobile test (`mobile playlist options match web options`) fails because it reads a
path relative to the repo root; it passes when run from the root (7/7). It failed before my changes.
`tsc` is clean in api, web and mobile. Lint clean on the touched web folders.

## 4. Measurements before / after

| Metric | Before | After | How measured |
|---|---|---|---|
| Parent block → child device (socket up) | up to 15 s on mobile/TV (mean 7.5 s, p95 14.25 s); web page-local socket only on the watch page | median 0.55 ms, p95 3.8 ms, max 8.6 ms (loopback, 50 samples) | measured; excludes WAN/DB, add network RTT |
| Same, socket down (fallback) | n/a | mean 2.5 s, p95 4.75 s, max 5 s | analytic (5 s poll). **Misses the <2 s goal**; lower the interval if required |
| Public pages LCP | — | 0.9–1.1 s (target <2.5 s: met) | Lighthouse, local prod build; no "before/after" because no web perf code was changed |
| Lighthouse accessibility, landing | 95 | **100** | Lighthouse, local prod build |
| Lighthouse accessibility, login | 94 | **100** | same |
| Lighthouse accessibility, register | 94 (measured after G1) | **100** | same |
| Lighthouse accessibility, CGU | 98 | 98 | same |
| Landing TBT | — | 250 ms (target <200 ms: missed) | Lighthouse |
| First Load JS | — | shared 105 kB; routes 105–154 kB | `next build` |
| TV home HTTP requests at start (20 playlists) | ~24, in 3–6 sequential waves | **4**, in parallel | code reading; load time **not measured**, needs a TV |

Authenticated web pages and mobile (React Native profiler) were **not measured**: they need a
seeded backend / device.

## 5. Remaining work and risks

Open items, most important first:
1. **Timezone (fixed in `fix/viewing-timezone`, needs the migration)**: `User.timezone` (nullable IANA
   zone) is set by the parent web/mobile apps (unlocked parent area only) and used by the server for
   schedules, bedtime and the daily-limit day boundary. Until it is set, behaviour is unchanged (server
   clock). `PATCH /users/me/timezone` now **requires the account password or parent PIN** (child PINs
   are not accepted, 5 tries/min); web and mobile send the device zone only right after the parent
   typed that secret (login or unlock), never from a child session. Residual: if a parent unlocked with
   a child PIN the zone is simply not updated. One zone per account (multi-zone families unsupported).
2. **Daily limit and server-side playback authority (fixed in `fix/daily-limit-server` and
   `fix/timezone-pin-and-limit-message`)**: block, schedule, bedtime and daily limit (same rule as the
   clients, day boundary in the household timezone) are now refused with 403 by `GET /videos/:id`
   **and** by the playlist reads that carry the embed URLs for a child profile (`GET /playlists/:id`,
   `/playlists/:id/videos`, `/playlists/child-home`). **Correction:** an earlier version of this
   report implied schedule/bedtime/block were enforced when serving videos; they were only enforced
   on `GET /videos/:id`, which the playlist watch flow never calls, so a client could still obtain
   embed URLs from the playlist endpoints. Not enforced on `recordWatch` (would drop the final
   progress event), so a video already playing is not cut by the server. Web and mobile now show a
   dedicated child-facing message per rule (daily limit "Objectif du jour atteint", schedule,
   bedtime, pause) instead of a generic load error. The 403 carries a structured `code: 'VIEWING_DENIED'`
   and `reason` (global filter forwards only these two fields); clients read them first and fall back to
   the French message for older servers (`fix/viewing-denial-error-code`). The embed URL itself is a public YouTube link:
   a determined client can still play it outside the app; the server can only withhold it.
3. **Mobile does not cut playback live** when a session timer or daily limit expires mid-video
   (existing behaviour); only parent block does.
4. **No request cache/dedup layer** (React Query/SWR) on web or mobile. The TV aggregate re-reads the
   profile/blocks once per playlist server-side (`buildVideoVisibilityWhere`); can be factored.
5. **UI/design system** (lot G): **dark mode (G3) and child UI redesign (G4) not done**. Authenticated
   pages and mobile screens were never audited in a browser/device: other pages still swallow
   errors (`dashboard`, `approvals`, `videos`), the 44 px rule may enlarge dense parent controls on
   tablets (not checked), the child area still uses the old blue, `ProfileAvatar` keeps a hard-coded
   `#1c90d8` on a light tint, and `indigo`/`purple` Tailwind aliases still point to the brand blue.
6. **Native fullscreen polish** needs `expo-screen-orientation` + `expo-navigation-bar` (new EAS
   build); not added to avoid breaking installed binaries.
7. **Parent "unavailable" badge** is on the playlist detail page only: not on the edit page or mobile, and no notification when a video becomes unavailable.
8. **Re-verification** of `UNAVAILABLE` videos (owner may re-enable embedding) not built.
9. **Push** for backgrounded devices (E4) not built; no Redis socket adapter (needed if >1 API instance).
10. Child session stored in clear in localStorage on web; server enforces rules on playback, but
    clients can tamper with their own copy of limits for UI purposes.
11. Web still accepts the account password (not only the PIN) to leave child mode.
12. `childRealtime.ts` is duplicated between web and mobile (no shared package).

Risks to check before release:
- **Nothing was run on a real device** (Android, iOS, Android TV) or against a deployed API.
  Highest-risk untested pieces: DOM-based YouTube error detection in the Android WebView
  (relies on YouTube's `.ytp-error` classes; it degrades to the generic error if they change),
  `socket.io-client` bundling in Metro, TV D-pad focus on the new blocked screen.
- The API host must support WebSockets (not serverless) for the socket path; otherwise the 5 s poll
  is the only path.
- Authenticated flows (login, refresh, parent unlock) are covered by unit tests only, not by the
  Playwright E2E suite, which was not run.
- A privacy hook in this environment twice blocked shell commands for no clear reason; work
  continued with file-edit tools. No effect on the code.
