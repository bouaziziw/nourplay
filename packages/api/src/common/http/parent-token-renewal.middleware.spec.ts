import { describe, expect, it, vi } from 'vitest'
import { parentTokenRenewalMiddleware } from './parent-token-renewal.middleware'
import { signParentToken } from '../parent-token'

const SECRET = 'test-secret-test-secret-test-secret'
const run = (header?: string) => {
  const res = { setHeader: vi.fn() }
  const next = vi.fn()
  parentTokenRenewalMiddleware(SECRET)({ headers: header ? { 'x-parent-token': header } : {} } as never, res as never, next)
  return { res, next }
}

describe('parentTokenRenewalMiddleware', () => {
  it('renews a valid token that is past half its life, on any route', () => {
    const { res, next } = run(signParentToken('u1', SECRET, 60))
    expect(res.setHeader).toHaveBeenCalledWith('X-Parent-Token', expect.any(String))
    expect(next).toHaveBeenCalled()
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
