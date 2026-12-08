import { describe, it, expect } from 'vitest'
import { extractClientTracker } from './app-throttler.guard'

describe('extractClientTracker', () => {
  it('prefers x-vercel-forwarded-for over proxy ip', () => {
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

  it('falls back to first x-forwarded-for then x-real-ip then req.ip', () => {
    expect(
      extractClientTracker({
        ip: '127.0.0.1',
        method: 'GET',
        originalUrl: '/api/v1/videos',
        headers: { 'x-forwarded-for': '198.51.100.7, 10.0.0.2' },
      }),
    ).toBe('198.51.100.7')

    expect(
      extractClientTracker({
        ip: '127.0.0.1',
        method: 'GET',
        originalUrl: '/api/v1/videos',
        headers: { 'x-real-ip': '192.0.2.55' },
      }),
    ).toBe('192.0.2.55')
  })

  it('scopes POST /auth/login tracking by client IP and normalized email', () => {
    const tracker = extractClientTracker({
      ip: '127.0.0.1',
      method: 'POST',
      originalUrl: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: { email: ' Parent@Example.com ' },
    })
    expect(tracker).toBe('203.0.113.10:parent@example.com')
  })
})
