import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NotificationService } from './notification.service'

describe('NotificationService configurable preferences & digests', () => {
  let service: NotificationService
  let prisma: any
  let emailService: any

  beforeEach(() => {
    vi.clearAllMocks()
    prisma = {
      notification: {
        create: vi.fn(async ({ data }) => ({ id: 'notif-1', createdAt: new Date(), ...data })),
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      notificationPreference: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(async ({ create }) => create),
      },
      deviceToken: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() },
      webPushSubscription: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() },
      user: { findUnique: vi.fn().mockResolvedValue({ email: 'parent@example.com', locale: 'fr' }) },
    }
    emailService = {
      sendParentEventEmail: vi.fn().mockResolvedValue(undefined),
      sendNotificationDigestEmail: vi.fn().mockResolvedValue(undefined),
    }
    service = new NotificationService(prisma, emailService)
  })

  it('returns default preferences and persists updates per eventType', async () => {
    const defaults = await service.getPreferences('user-1')
    expect(defaults).toHaveLength(6)
    expect(defaults.find(d => d.eventType === 'BLOCKED_CONTENT_ATTEMPT')?.emailEnabled).toBe(true)

    await service.updatePreferences('user-1', [
      { eventType: 'VIDEO_WATCHED', inAppEnabled: true, emailEnabled: true, pushEnabled: false, frequency: 'DAILY' },
    ])
    expect(prisma.notificationPreference.upsert).toHaveBeenCalledTimes(1)
  })

  it('sends immediate email & push when frequency is INSTANT', async () => {
    prisma.notificationPreference.findUnique.mockResolvedValue({
      eventType: 'BLOCKED_CONTENT_ATTEMPT',
      inAppEnabled: true,
      emailEnabled: true,
      pushEnabled: true,
      frequency: 'INSTANT',
    })

    await service.notifyParentEvent('user-1', 'BLOCKED_CONTENT_ATTEMPT', {
      profileName: 'Lina',
      reason: 'Mot-clé bloqué',
    })
    await new Promise(resolve => setTimeout(resolve, 10))

    expect(prisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        type: 'BLOCKED_CONTENT_ATTEMPT',
      }),
    })
    expect(emailService.sendParentEventEmail).toHaveBeenCalledWith(
      'parent@example.com',
      expect.any(String),
      expect.stringContaining('Lina'),
      'fr',
    )
  })

  it('batches notifications when frequency is DAILY and sends digest summary', async () => {
    prisma.notificationPreference.findUnique.mockResolvedValue({
      eventType: 'VIDEO_WATCHED',
      inAppEnabled: true,
      emailEnabled: true,
      pushEnabled: false,
      frequency: 'DAILY',
    })

    await service.notifyParentEvent('user-1', 'VIDEO_WATCHED', {
      profileName: 'Adam',
      videoTitle: 'Les planètes',
    })
    // Should NOT send immediate email
    expect(emailService.sendParentEventEmail).not.toHaveBeenCalled()

    // Now run daily digest job
    prisma.notificationPreference.findMany.mockResolvedValue([
      { userId: 'user-1', eventType: 'VIDEO_WATCHED', emailEnabled: true, pushEnabled: false, frequency: 'DAILY' },
    ])
    prisma.notification.findMany.mockResolvedValue([
      {
        id: 'n-10',
        userId: 'user-1',
        type: 'VIDEO_WATCHED',
        payload: { profileName: 'Adam', videoTitle: 'Les planètes' },
        digestSentAt: null,
        createdAt: new Date(),
      },
    ])

    const res = await service.sendScheduledDigests('DAILY')
    expect(res.usersNotified).toBe(1)
    expect(emailService.sendNotificationDigestEmail).toHaveBeenCalledWith(
      'parent@example.com',
      'DAILY',
      expect.arrayContaining([expect.objectContaining({ title: 'Vidéo regardée' })]),
      'fr',
    )
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['n-10'] } },
      data: { digestSentAt: expect.any(Date) },
    })
  })
})
