import { describe, it, expect } from 'vitest'
import { viewingDenied, VIEWING_DENIED_CODE } from './viewing-denied.exception'
import { AllExceptionsFilter } from './filters/all-exceptions.filter'

describe('viewingDenied', () => {
  it('is a 403 carrying a stable code and reason next to the French message', () => {
    const ex = viewingDenied('DAILY_LIMIT')
    expect(ex.getStatus()).toBe(403)
    expect(ex.getResponse()).toMatchObject({ code: VIEWING_DENIED_CODE, reason: 'DAILY_LIMIT', message: expect.stringMatching(/Limite de temps quotidienne/) })
  })

  it('the global filter forwards code and reason to the client', () => {
    let body: any
    const res = { status: () => ({ json: (b: unknown) => { body = b } }) }
    const host: any = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'GET', url: '/x' }) }) }
    new AllExceptionsFilter().catch(viewingDenied('BEDTIME'), host)
    expect(body).toMatchObject({ statusCode: 403, code: 'VIEWING_DENIED', reason: 'BEDTIME' })
    expect(body.message).toMatch(/Mode coucher/)
  })

  it('does not forward arbitrary fields of other exceptions', () => {
    let body: any
    const res = { status: () => ({ json: (b: unknown) => { body = b } }) }
    const host: any = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'GET', url: '/x' }) }) }
    new AllExceptionsFilter().catch(new (require('@nestjs/common').ForbiddenException)({ message: 'no', secret: 'x' }), host)
    expect(body.secret).toBeUndefined()
  })
})
