import { describe, it, expect, vi } from 'vitest'
import { NotFoundException } from '@nestjs/common'
import { TvCastService } from './tv-cast.service'

function serviceWith(row: Record<string, unknown> | null) {
  const prisma = { tvSession: { findUnique: vi.fn().mockResolvedValue(row) } }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new TvCastService(prisma as any, {} as any)
}

describe('TvCastService.getSessionByCode (public endpoint)', () => {
  it('never exposes the parent account the TV is paired with', async () => {
    const svc = serviceWith({
      id: 's1', userId: 'parent-1', pairingCode: 'ABC234', status: 'PAIRED',
      deviceName: 'Salon', expiresAt: new Date(Date.now() + 60_000),
    })
    const session = await svc.getSessionByCode(' abc234 ')
    expect(session).toMatchObject({ id: 's1', pairingCode: 'ABC234', status: 'PAIRED' })
    expect(session).not.toHaveProperty('userId')
  })

  it('rejects expired or unknown codes', async () => {
    await expect(serviceWith(null).getSessionByCode('ABC234')).rejects.toBeInstanceOf(NotFoundException)
    await expect(
      serviceWith({ id: 's', expiresAt: new Date(Date.now() - 1000) }).getSessionByCode('ABC234'),
    ).rejects.toBeInstanceOf(NotFoundException)
  })
})
