/**
 * Tiny in-memory cache for read-only API calls (shared logic with the mobile app).
 *
 * - Concurrent identical GETs share one network request (several components ask for the same
 *   profiles/limits at once).
 * - A successful result is reused for a short time, so reopening a menu (Playlists, Profils…)
 *   paints instantly instead of waiting on the network again.
 * - Any write (POST/PUT/PATCH/DELETE) clears everything, so users never see their own change as stale.
 *
 * Only slow-changing lists are cached; polled endpoints (import jobs, watch time, realtime sync) are not.
 */

const TTL_MS = 20_000
const MAX_ENTRIES = 100

const CACHEABLE: RegExp[] = [
  /^\/playlists(\?.*)?$/,
  /^\/playlists\/[^/?]+(\/videos)?(\?.*)?$/,
  /^\/users\/me\/(profiles|limits)(\?.*)?$/,
]

const store = new Map<string, { at: number; data: unknown }>()
const inflight = new Map<string, Promise<unknown>>()

export function isCacheablePath(path: string): boolean {
  return CACHEABLE.some((re) => re.test(path))
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

export function invalidateRequestCache(): void {
  store.clear()
  inflight.clear()
}

export async function cachedGet<T>(key: string, load: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const hit = store.get(key)
  if (hit && now() - hit.at < TTL_MS) return clone(hit.data as T)

  const pending = inflight.get(key)
  if (pending) return clone((await pending) as T)

  const promise = load().then(
    (data) => {
      if (inflight.get(key) === promise) {
        if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string)
        store.set(key, { at: now(), data: clone(data) })
      }
      return data
    },
  ).finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key)
  })
  inflight.set(key, promise)
  return clone((await promise) as T)
}
