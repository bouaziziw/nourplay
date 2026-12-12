/** Pure mapping of an HTTP status to a refresh outcome category (exported for tests). */
export function classifyRefreshStatus(status: number): 'ok' | 'invalid' | 'transient' {
  if (status === 200 || status === 201) return 'ok'
  if (status === 204 || status === 400 || status === 401 || status === 403) return 'invalid'
  return 'transient'
}

