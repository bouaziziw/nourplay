/** Pure mapping of an HTTP status to a refresh outcome category (exported for tests). */
export function classifyRefreshStatus(status: number): 'ok' | 'invalid' | 'transient' {
  if (status === 200 || status === 201) return 'ok'
  if (status === 204 || status === 400 || status === 401 || status === 403) return 'invalid'
  return 'transient'
}


/**
 * Endpoints that answer 401 for a wrong *secret* (child PIN, parent password/PIN, login), not for an
 * expired access token. Treating that 401 as an expired session rotates the refresh token for nothing and,
 * if the refresh is rejected, signs the whole account out just because a child mistyped a PIN.
 */
const CREDENTIAL_CHECK_PATHS = [
  /^\/auth\/(login|login\/2fa|verify-parent-password|reset-password|magic-link(\/verify)?)$/,
  /^\/users\/me\/profiles\/[^/]+\/pin\/verify$/,
]

export function isCredentialCheckPath(path: string): boolean {
  const clean = path.split('?')[0] ?? path
  return CREDENTIAL_CHECK_PATHS.some(re => re.test(clean))
}
