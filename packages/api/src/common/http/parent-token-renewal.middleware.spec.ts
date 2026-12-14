import { describe, expect, it, vi } from 'vitest'
import { parentTokenRenewalMiddleware } from './parent-token-renewal.middleware'
import { inspectParentToken, PARENT_UNLOCK_MAX_SEC, signParentToken } from '../parent-token'

const SECRET = 'test-secret-test-secret-test-secret'
const run = (header?: string, activity = true) => {
  const res = { setHeader: vi.fn() }
  const next = vi.fn()
  const headers: Record<string, string> = {}
  if (header) headers['x-parent-token'] = header
  if (activity) headers['x-parent-activity'] = '1'
  parentTokenRenewalMiddleware(SECRET)({ headers } as never, res as never, next)
  return { res, next }
}

describe('parentTokenRenewalMiddleware', () => {
  it('renews a valid token that is past half its life, on any route', () => {
    const { res, next } = run(signParentToken('u1', SECRET, 60))
    expect(res.setHeader).toHaveBeenCalledWith('X-Parent-Token', expect.any(String))
    expect(next).toHaveBeenCalled()
  })
  it('never renews on background polling (no activity flag), so an unattended dashboard re-locks', () => {
    const { res, next } = run(signParentToken('u1', SECRET, 60), false)
    expect(res.setHeader).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalled()
  })
  it('keeps the original unlock time and stops renewing after the absolute cap', () => {
    const now = Math.floor(Date.now() / 1000)
    const renewed = (() => {
      const { res } = run(signParentToken('u1', SECRET, 60, now - 600))
      return res.setHeader.mock.calls[0][1] as string
    })()
    expect(inspectParentToken(renewed, SECRET)?.ult).toBe(now - 600)
    // unlocked longer ago than the cap: even an active, near-expiry token is not renewed
    const { res } = run(signParentToken('u1', SECRET, 60, now - PARENT_UNLOCK_MAX_SEC - 10))
    expect(res.setHeader).not.toHaveBeenCalled()
  })
  it('leaves a fresh token alone', () => {
    expect(run(signParentToken('u1', SECRET)).res.setHeader).not.toHaveBeenCalled()
  })
  it('never renews an expired or forged token', () => {
    expect(run(signParentToken('u1', SECRET, -10)).res.setHeader).not.toHaveBeenCalled()
    expect(run(signParentToken('u1', 'other-secret-other-secret-other')).res.setHeader).not.toHaveBeenCalled()
  })
  it('does nothing without a token', () => {
    const { res, next } = run()
    expect(res.setHeader).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalled()
  })
})
