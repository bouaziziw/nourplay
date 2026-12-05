import type { Request, Response, NextFunction } from 'express'
import { gzip } from 'node:zlib'

const COMPRESSIBLE_CONTENT_TYPES = /^(application\/json|text\/|application\/javascript)/i

/**
 * Lightweight gzip compression middleware for JSON/text API responses >= 1 KB.
 */
export function compressionMiddleware(req: Request, res: Response, next: NextFunction) {
  const acceptEncoding = String(req.headers['accept-encoding'] ?? '')
  if (!acceptEncoding.includes('gzip')) {
    return next()
  }

  const originalSend = res.send.bind(res)
  res.send = ((body?: unknown) => {
    if (res.headersSent || res.getHeader('Content-Encoding')) {
      return originalSend(body)
    }
    const contentType = String(res.getHeader('Content-Type') ?? '')
    const isJsonCandidate = typeof body === 'object' && body !== null && !Buffer.isBuffer(body)
    if (!isJsonCandidate && contentType && !COMPRESSIBLE_CONTENT_TYPES.test(contentType)) {
      return originalSend(body)
    }

    const rawBuffer = Buffer.isBuffer(body)
      ? body
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body) ?? '')

    if (rawBuffer.length < 1024) {
      return originalSend(body)
    }

    gzip(rawBuffer, (err, compressed) => {
      if (err) {
        return originalSend(body)
      }
      if (!res.getHeader('Content-Type') && isJsonCandidate) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
      }
      res.setHeader('Content-Encoding', 'gzip')
      res.setHeader('Vary', 'Accept-Encoding')
      res.removeHeader('Content-Length')
      return originalSend(compressed)
    })
    return res
  }) as typeof res.send

  return next()
}
