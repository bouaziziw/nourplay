import { describe, it, expect } from 'vitest'
import { ForbiddenException, type ExecutionContext } from '@nestjs/common'
import { ParentModeGuard } from './parent-mode.guard'
import { inspectParentToken, signParentToken } from '../parent-token'

const SECRET = 'access-secret-for-tests'
const config = { get: (k: string) => (k === 'jwt.accessSecret' ? SECRET : undefined) }

const ctx = (user: { sub: string } | undefined, headers: Record<string, string>, res?: { setHeader: (k: string, v: string) => void }) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user, headers }), getResponse: () => res }),
  }) as unknown as ExecutionContext

describe('ParentModeGuard', () => {
  const guard = new ParentModeGuard(config as never)

  it('lets the parent through with a valid parent token for the same user', () => {
    const token = signParentToken('user-1', SECRET)
    expect(guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': token }))).toBe(true)
  })

  it('renews the token for an active parent once half its lifetime is spent', () => {
    const sent: Record<string, string> = {}
    const res = { setHeader: (k: string, v: string) => { sent[k] = v } }
    const nearlyExpired = signParentToken('user-1', SECRET, 60)
    expect(guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': nearlyExpired, 'x-parent-activity': '1' }, res))).toBe(true)
    expect(sent['X-Parent-Token']).toBeTruthy()
    expect(sent['X-Parent-Token']).not.toBe(nearlyExpired)
    expect(inspectParentToken(sent['X-Parent-Token'], SECRET)?.sub).toBe('user-1')
  })

  it('does not renew on background traffic: an unattended dashboard re-locks (no activity flag)', () => {
    const sent: Record<string, string> = {}
    const res = { setHeader: (k: string, v: string) => { sent[k] = v } }
    const nearlyExpired = signParentToken('user-1', SECRET, 60)
    expect(guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': nearlyExpired }, res))).toBe(true)
    expect(sent).toEqual({})
  })

  it('does not renew a fresh token (no header churn)', () => {
    const sent: Record<string, string> = {}
    const res = { setHeader: (k: string, v: string) => { sent[k] = v } }
    guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': signParentToken('user-1', SECRET) }, res))
    expect(sent).toEqual({})
  })

  it('never renews an expired token', () => {
    const sent: Record<string, string> = {}
    const res = { setHeader: (k: string, v: string) => { sent[k] = v } }
    expect(() => guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': signParentToken('user-1', SECRET, -10) }, res))).toThrow(ForbiddenException)
    expect(sent).toEqual({})
  })

  it('refuses when the header is missing (child session)', () => {
    try {
      guard.canActivate(ctx({ sub: 'user-1' }, {}))
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ForbiddenException)
      expect((e as ForbiddenException).getResponse()).toMatchObject({ code: 'PARENT_UNLOCK_REQUIRED' })
    }
  })

  it('refuses a parent token that belongs to another user', () => {
    const token = signParentToken('user-2', SECRET)
    expect(() => guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': token }))).toThrow(ForbiddenException)
  })

  it('refuses an expired token', () => {
    const token = signParentToken('user-1', SECRET, -10)
    expect(() => guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': token }))).toThrow(ForbiddenException)
  })

  it('refuses a token signed with the wrong key, or a regular access token', () => {
    expect(() =>
      guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': signParentToken('user-1', 'other') })),
    ).toThrow(ForbiddenException)
    expect(() => guard.canActivate(ctx({ sub: 'user-1' }, { 'x-parent-token': 'not.a.jwt' }))).toThrow(ForbiddenException)
  })
})
