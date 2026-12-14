import { Injectable, ExecutionContext } from '@nestjs/common'
import { ThrottlerGuard, ThrottlerException, type ThrottlerLimitDetail } from '@nestjs/throttler'

interface TrackerRequest {
  ip?: string
  ips?: string[]
  method?: string
  path?: string
  originalUrl?: string
  url?: string
  headers?: Record<string, string | string[] | undefined>
  body?: Record<string, unknown>
}

function firstHeaderIp(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value
  if (!raw) return ''
  return raw.split(',')[0]?.trim() ?? ''
}

/**
 * Resolves the real client IP behind Vercel / Next.js rewrites and scopes login
 * throttling per client IP + normalized email so shared NAT/proxy traffic does
 * not lock out unrelated users.
 */
export function extractClientTracker(req: TrackerRequest): string {
  // Forwarding headers are client-controlled unless a trusted edge rewrites them. Trusting them
  // blindly let an attacker rotate X-Forwarded-For to get a fresh rate-limit bucket on every
  // request (unlimited password guesses). Only Vercel's edge header is trusted, and only when we
  // really run on Vercel; everywhere else Express resolves `req.ip` through its `trust proxy`
  // setting, which ignores forged leftmost entries.
  const clientIp =
    (process.env.VERCEL ? firstHeaderIp(req.headers?.['x-vercel-forwarded-for']) : '') ||
    req.ip ||
    req.ips?.[req.ips.length - 1] ||
    'unknown'

  const route = (req.originalUrl ?? req.url ?? req.path ?? '').split('?')[0]
  if (req.method === 'POST' && route.endsWith('/auth/login')) {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    if (rawEmail) {
      return `${clientIp}:${rawEmail}`
    }
  }

  return clientIp
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    if (process.env.NODE_ENV === 'test') {
      return true
    }
    return super.shouldSkip(context)
  }

  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    return extractClientTracker(req as TrackerRequest)
  }

  protected async throwThrottlingException(
    _context: ExecutionContext,
    _throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    throw new ThrottlerException('Trop de tentatives. Veuillez patienter quelques instants avant de réessayer.')
  }
}
