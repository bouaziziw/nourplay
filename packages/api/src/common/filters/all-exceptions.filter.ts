import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common'
import type { Request, Response } from 'express'

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name)

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp()
    const response = ctx.getResponse<Response>()
    const request = ctx.getRequest<Request>()

    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR

    const message =
      exception instanceof HttpException
        ? exception.getResponse()
        : 'Une erreur interne est survenue'

    // Pas de stack trace en production
    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(`${request.method} ${request.url}`, exception instanceof Error ? exception.stack : String(exception))
    }

    // Stable, non-sensitive machine-readable fields set by domain exceptions (e.g. viewing denials).
    const extra: { code?: string; reason?: string } = {}
    if (typeof message === 'object' && message !== null) {
      const body = message as { code?: unknown; reason?: unknown }
      if (typeof body.code === 'string') extra.code = body.code
      if (typeof body.reason === 'string') extra.reason = body.reason
    }

    response.status(status).json({
      statusCode: status,
      ...extra,
      timestamp: new Date().toISOString(),
      path: request.url,
      message: typeof message === 'object' && 'message' in (message as object)
        ? (message as { message: string }).message
        : message,
    })
  }
}
