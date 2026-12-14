import { describe, it, expect, vi, afterEach } from 'vitest'
import { extractClientTracker } from './app-throttler.guard'

describe('extractClientTracker', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('prefers x-vercel-forwarded-for over proxy ip when running on Vercel', () => {
    vi.stubEnv('VERCEL', '1')
    const tracker = extractClientTracker({
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/api/v1/playlists',
      headers: {
        'x-vercel-forwarded-for': '203.0.113.42, 10.0.0.1',
        'x-forwarded-for': '198.51.100.9',
      },
    })
    expect(tracker).toBe('203.0.113.42')
  })

  it('ignores client-supplied forwarding headers off Vercel (no rate-limit bypass)', () => {
    vi.stubEnv('VERCEL', '')
    const base = { ip: '198.51.100.7', method: 'GET', originalUrl: '/api/v1/videos' }
    const forged = ['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((fake) =>
      extractClientTracker({
        ...base,
        headers: { 'x-forwarded-for': fake, 'x-real-ip': fake, 'x-vercel-forwarded-for': fake },
      }),
    )
    expect(new Set(forged)).toEqual(new Set(['198.51.100.7']))
  })

  it('scopes POST /auth/login tracking by client IP and normalized email', () => {
    vi.stubEnv('VERCEL', '')
    const tracker = extractClientTracker({
      ip: '203.0.113.10',
      method: 'POST',
      originalUrl: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': '9.9.9.9' },
      body: { email: ' Parent@Example.com ' },
    })
    expect(tracker).toBe('203.0.113.10:parent@example.com')
  })
})
