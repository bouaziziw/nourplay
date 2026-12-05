export interface FetchResult {
  ok: boolean
  status: number
  headers?: { get(name: string): string | null }
  json(): Promise<unknown>
  text(): Promise<string>
}

export interface FetchOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
}

export interface RetryOptions {
  maxRetries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  retryStatuses?: number[]
}

const DEFAULT_RETRY_STATUSES = [429, 500, 502, 503, 504]

// Typage explicite : le builder Vercel (@vercel/node) vérifie les types avec ses propres
// définitions Node, où la Response globale de fetch n'expose pas ok/json/text.
export function safeFetch(input: string | URL, init?: FetchOptions): Promise<FetchResult> {
  return fetch(input as never, init as never) as unknown as Promise<FetchResult>
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function computeRetryDelay(attempt: number, baseDelayMs: number, maxDelayMs: number, retryAfterHeader?: string | null): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader)
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, maxDelayMs)
    }
  }
  const exp = Math.min(baseDelayMs * Math.pow(2, attempt), maxDelayMs)
  const jitter = Math.floor(Math.random() * Math.min(300, exp * 0.25))
  return exp + jitter
}

/**
 * Execute safeFetch with exponential backoff + jitter for external API quotas (429) and transient 5xx errors.
 */
export async function safeFetchWithRetry(
  input: string | URL,
  init?: FetchOptions,
  retryOptions: RetryOptions = {},
): Promise<FetchResult> {
  const maxRetries = retryOptions.maxRetries ?? 3
  const baseDelayMs = retryOptions.baseDelayMs ?? 500
  const maxDelayMs = retryOptions.maxDelayMs ?? 15000
  const retryStatuses = retryOptions.retryStatuses ?? DEFAULT_RETRY_STATUSES

  let lastError: unknown
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await safeFetch(input, init)
      if (response.ok || !retryStatuses.includes(response.status) || attempt === maxRetries) {
        return response
      }
      const retryAfter = response.headers?.get?.('retry-after') ?? null
      await sleep(computeRetryDelay(attempt, baseDelayMs, maxDelayMs, retryAfter))
    } catch (err) {
      lastError = err
      if (attempt === maxRetries) throw err
      await sleep(computeRetryDelay(attempt, baseDelayMs, maxDelayMs))
    }
  }
  throw lastError instanceof Error ? lastError : new Error('External request failed after retries')
}
