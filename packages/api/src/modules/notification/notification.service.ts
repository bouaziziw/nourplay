import { Injectable, NotFoundException, ForbiddenException, Logger, Optional } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { NotificationFrequency, Prisma } from '@nourplay/db'
import { PrismaService } from '../../common/prisma/prisma.service'
import { EmailService } from '../../common/email/email.service'
import Expo, { ExpoPushMessage } from 'expo-server-sdk'
import webpush from 'web-push'

export interface CreateNotificationParams {
  userId: string
  type: string
  payload: Record<string, unknown>
}

export const PARENT_NOTIFICATION_EVENTS = [
  'VIDEO_WATCHED',
  'PLAYLIST_VIDEO_CHANGED',
  'BLOCKED_CONTENT_ATTEMPT',
  'SCREEN_TIME_EXCEEDED',
  'CHILD_LOGIN',
  'APPROVAL_REQUESTED',
] as const

export type ParentNotificationEventType = (typeof PARENT_NOTIFICATION_EVENTS)[number]

export interface NotificationPreferenceItem {
  eventType: string
  inAppEnabled: boolean
  emailEnabled: boolean
  pushEnabled: boolean
  frequency: NotificationFrequency
}

const DEFAULT_PREFERENCES: Record<string, Omit<NotificationPreferenceItem, 'eventType'>> = {
  VIDEO_WATCHED: { inAppEnabled: true, emailEnabled: false, pushEnabled: false, frequency: 'DAILY' },
  PLAYLIST_VIDEO_CHANGED: { inAppEnabled: true, emailEnabled: false, pushEnabled: true, frequency: 'INSTANT' },
  BLOCKED_CONTENT_ATTEMPT: { inAppEnabled: true, emailEnabled: true, pushEnabled: true, frequency: 'INSTANT' },
  SCREEN_TIME_EXCEEDED: { inAppEnabled: true, emailEnabled: true, pushEnabled: true, frequency: 'INSTANT' },
  CHILD_LOGIN: { inAppEnabled: true, emailEnabled: false, pushEnabled: true, frequency: 'INSTANT' },
  APPROVAL_REQUESTED: { inAppEnabled: true, emailEnabled: true, pushEnabled: true, frequency: 'INSTANT' },
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name)
  private readonly expo = new Expo()

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly emailService?: EmailService,
  ) {
    const publicKey = process.env.VAPID_PUBLIC_KEY
    const privateKey = process.env.VAPID_PRIVATE_KEY
    const subject = process.env.VAPID_SUBJECT ?? 'mailto:admin@nourplay.com'
    if (publicKey && privateKey) {
      webpush.setVapidDetails(subject, publicKey, privateKey)
    }
  }

  // ── In-app notifications ──────────────────────────────────────

  async findForUser(userId: string, page = 1, limit = 20, unreadOnly = false) {
    const skip = (page - 1) * limit

    const where = {
      userId,
      ...(unreadOnly && { readAt: null }),
    }

    const [items, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ])

    return { items, total, unread, page, limit }
  }

  async markRead(userId: string, notificationId: string) {
    const notif = await this.prisma.notification.findUnique({ where: { id: notificationId } })
    if (!notif) throw new NotFoundException('Notification introuvable')
    if (notif.userId !== userId) throw new ForbiddenException()

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: new Date() },
    })
  }

  async markAllRead(userId: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    })
    return { updated: count }
  }

  async deleteNotification(userId: string, notificationId: string) {
    const notif = await this.prisma.notification.findUnique({ where: { id: notificationId } })
    if (!notif) throw new NotFoundException('Notification introuvable')
    if (notif.userId !== userId) throw new ForbiddenException()

    await this.prisma.notification.delete({ where: { id: notificationId } })
  }

  // Creates an in-app notification AND sends a push if the user has device tokens
  async create(params: CreateNotificationParams) {
    const notification = await this.prisma.notification.create({
      data: { userId: params.userId, type: params.type, payload: params.payload as Prisma.InputJsonValue },
    })

    // Fire-and-forget push
    this.sendPushToUser(params.userId, params.type, params.payload).catch(err =>
      this.logger.warn(`Push failed for user ${params.userId}: ${err}`),
    )

    return notification
  }

  // ── Configurable parent event notifications & batching ────────

  async getPreferences(userId: string): Promise<NotificationPreferenceItem[]> {
    const saved = this.prisma.notificationPreference?.findMany
      ? await this.prisma.notificationPreference.findMany({ where: { userId } })
      : []
    const byType = new Map(saved.map(item => [item.eventType, item]))

    return PARENT_NOTIFICATION_EVENTS.map(eventType => {
      const existing = byType.get(eventType)
      const def = DEFAULT_PREFERENCES[eventType]
      return {
        eventType,
        inAppEnabled: existing ? existing.inAppEnabled : def.inAppEnabled,
        emailEnabled: existing ? existing.emailEnabled : def.emailEnabled,
        pushEnabled: existing ? existing.pushEnabled : def.pushEnabled,
        frequency: existing ? existing.frequency : def.frequency,
      }
    })
  }

  async updatePreferences(
    userId: string,
    items: Array<{
      eventType: string
      inAppEnabled?: boolean
      emailEnabled?: boolean
      pushEnabled?: boolean
      frequency?: NotificationFrequency
    }>,
  ): Promise<NotificationPreferenceItem[]> {
    for (const item of items) {
      if (!PARENT_NOTIFICATION_EVENTS.includes(item.eventType as ParentNotificationEventType)) {
        continue
      }
      const def = DEFAULT_PREFERENCES[item.eventType]
      await this.prisma.notificationPreference.upsert({
        where: { userId_eventType: { userId, eventType: item.eventType } },
        create: {
          userId,
          eventType: item.eventType,
          inAppEnabled: item.inAppEnabled ?? def.inAppEnabled,
          emailEnabled: item.emailEnabled ?? def.emailEnabled,
          pushEnabled: item.pushEnabled ?? def.pushEnabled,
          frequency: item.frequency ?? def.frequency,
        },
        update: {
          ...(item.inAppEnabled !== undefined && { inAppEnabled: item.inAppEnabled }),
          ...(item.emailEnabled !== undefined && { emailEnabled: item.emailEnabled }),
          ...(item.pushEnabled !== undefined && { pushEnabled: item.pushEnabled }),
          ...(item.frequency !== undefined && { frequency: item.frequency }),
        },
      })
    }
    return this.getPreferences(userId)
  }

  async notifyParentEvent(
    userId: string,
    eventType: ParentNotificationEventType,
    payload: Record<string, unknown>,
  ) {
    const saved = this.prisma.notificationPreference?.findUnique
      ? await this.prisma.notificationPreference.findUnique({
          where: { userId_eventType: { userId, eventType } },
        })
      : null
    const def = DEFAULT_PREFERENCES[eventType]
    const pref: NotificationPreferenceItem = {
      eventType,
      inAppEnabled: saved ? saved.inAppEnabled : def.inAppEnabled,
      emailEnabled: saved ? saved.emailEnabled : def.emailEnabled,
      pushEnabled: saved ? saved.pushEnabled : def.pushEnabled,
      frequency: saved ? saved.frequency : def.frequency,
    }

    if (!pref.inAppEnabled && !pref.emailEnabled && !pref.pushEnabled) {
      return null
    }

    const shouldStoreForInAppOrDigest = pref.inAppEnabled || (pref.frequency !== 'INSTANT' && (pref.emailEnabled || pref.pushEnabled))
    const notification = shouldStoreForInAppOrDigest
      ? await this.prisma.notification.create({
          data: {
            userId,
            type: eventType,
            payload: payload as Prisma.InputJsonValue,
            ...(pref.frequency === 'INSTANT' ? { digestSentAt: new Date() } : {}),
          },
        })
      : null

    if (pref.frequency === 'INSTANT') {
      if (pref.pushEnabled) {
        this.sendPushToUser(userId, eventType, payload).catch(err =>
          this.logger.warn(`Push failed for user ${userId}: ${err}`),
        )
      }
      if (pref.emailEnabled && this.emailService) {
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { email: true, locale: true },
        })
        if (user?.email) {
          const { title, body } = this.buildPushContent(eventType, payload)
          this.emailService.sendParentEventEmail(user.email, title, body, user.locale ?? 'fr').catch(err =>
            this.logger.warn(`Parent alert email failed for ${userId}: ${err}`),
          )
        }
      }
    }

    return notification
  }

  @Cron('0 20 * * *')
  async sendDailyDigests() {
    return this.sendScheduledDigests('DAILY')
  }

  @Cron('0 18 * * 0')
  async sendWeeklyDigests() {
    return this.sendScheduledDigests('WEEKLY')
  }

  async sendScheduledDigests(frequency: 'DAILY' | 'WEEKLY') {
    if (!this.prisma.notificationPreference?.findMany) return { usersNotified: 0 }
    const prefs = await this.prisma.notificationPreference.findMany({
      where: { frequency, OR: [{ emailEnabled: true }, { pushEnabled: true }] },
    })
    if (prefs.length === 0) return { usersNotified: 0 }

    const byUser = new Map<string, typeof prefs>()
    for (const p of prefs) {
      const list = byUser.get(p.userId) ?? []
      list.push(p)
      byUser.set(p.userId, list)
    }

    let usersNotified = 0
    const since = new Date(Date.now() - (frequency === 'DAILY' ? 24 : 7 * 24) * 60 * 60 * 1000)

    for (const [userId, userPrefs] of byUser.entries()) {
      const eventTypes = userPrefs.map(p => p.eventType)
      const pendingNotifs = await this.prisma.notification.findMany({
        where: {
          userId,
          type: { in: eventTypes },
          digestSentAt: null,
          createdAt: { gte: since },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      })
      if (pendingNotifs.length === 0) continue

      const wantsEmail = userPrefs.some(p => p.emailEnabled && pendingNotifs.some(n => n.type === p.eventType))
      const wantsPush = userPrefs.some(p => p.pushEnabled && pendingNotifs.some(n => n.type === p.eventType))

      if (wantsEmail && this.emailService) {
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { email: true, locale: true },
        })
        if (user?.email) {
          const items = pendingNotifs.map(n => {
            const { title, body } = this.buildPushContent(n.type, (n.payload ?? {}) as Record<string, unknown>)
            return { title, body, createdAt: n.createdAt }
          })
          await this.emailService.sendNotificationDigestEmail(user.email, frequency, items, user.locale ?? 'fr').catch(() => {})
        }
      }

      if (wantsPush) {
        await this.sendPushToUser(userId, 'DIGEST_SUMMARY', {
          count: pendingNotifs.length,
          frequency,
        }).catch(() => {})
      }

      await this.prisma.notification.updateMany({
        where: { id: { in: pendingNotifs.map(n => n.id) } },
        data: { digestSentAt: new Date() },
      })
      usersNotified++
    }

    return { usersNotified }
  }

  // ── Web Push subscriptions ────────────────────────────────────

  getVapidPublicKey() {
    return { publicKey: process.env.VAPID_PUBLIC_KEY ?? '' }
  }

  async registerWebPushSubscription(userId: string, endpoint: string, p256dh: string, auth: string) {
    await this.prisma.webPushSubscription.upsert({
      where: { endpoint },
      create: { userId, endpoint, p256dh, auth },
      update: { userId, p256dh, auth },
    })
    return { subscribed: true }
  }

  async unregisterWebPushSubscription(userId: string, endpoint: string) {
    await this.prisma.webPushSubscription.deleteMany({ where: { userId, endpoint } })
    return { unsubscribed: true }
  }

  // ── Device tokens ─────────────────────────────────────────────

  async registerToken(userId: string, token: string, platform: string) {
    if (!Expo.isExpoPushToken(token)) {
      return { registered: false, reason: 'invalid_token' }
    }

    await this.prisma.deviceToken.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform },
    })

    return { registered: true }
  }

  async unregisterToken(userId: string, token: string) {
    await this.prisma.deviceToken.deleteMany({ where: { userId, token } })
    return { unregistered: true }
  }

  /** Supprime ce jeton quel que soit le compte (appelé sans session, à la déconnexion). */
  async releaseToken(token: string) {
    await this.prisma.deviceToken.deleteMany({ where: { token } })
  }

  // ── Push delivery ─────────────────────────────────────────────

  private async sendPushToUser(userId: string, type: string, payload: Record<string, unknown>) {
    const { title, body } = this.buildPushContent(type, payload)

    // Expo (mobile) push
    const tokens = await this.prisma.deviceToken.findMany({
      where: { userId },
      select: { token: true },
    })

    if (tokens.length > 0) {
      const messages: ExpoPushMessage[] = tokens
        .filter(t => Expo.isExpoPushToken(t.token))
        .map(t => ({
          to: t.token,
          sound: 'default' as const,
          title,
          body,
          data: { type, ...payload },
        }))

      const chunks = this.expo.chunkPushNotifications(messages)
      for (const chunk of chunks) {
        try {
          const receipts = await this.expo.sendPushNotificationsAsync(chunk)
          for (let i = 0; i < receipts.length; i++) {
            const receipt = receipts[i]
            if (receipt.status === 'error' && receipt.details?.error === 'DeviceNotRegistered') {
              const staleToken = messages[i]?.to
              if (typeof staleToken === 'string') {
                await this.prisma.deviceToken.deleteMany({ where: { token: staleToken } })
              }
            }
          }
        } catch (err) {
          this.logger.error('Expo push chunk failed', err)
        }
      }
    }

    // Web push (browser)
    if (!process.env.VAPID_PUBLIC_KEY) return

    const subs = await this.prisma.webPushSubscription.findMany({
      where: { userId },
    })

    const webPayload = JSON.stringify({ title, body, type, data: payload })
    const staleEndpoints: string[] = []

    await Promise.allSettled(
      subs.map(sub =>
        webpush
          .sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            webPayload,
          )
          .catch((err: { statusCode?: number }) => {
            if (err?.statusCode === 410 || err?.statusCode === 404) {
              staleEndpoints.push(sub.endpoint)
            } else {
              this.logger.warn(`Web push failed for ${sub.endpoint}: ${err}`)
            }
          }),
      ),
    )

    if (staleEndpoints.length > 0) {
      await this.prisma.webPushSubscription.deleteMany({
        where: { endpoint: { in: staleEndpoints } },
      })
    }
  }

  buildPushContent(type: string, payload: Record<string, unknown>): { title: string; body: string } {
    const map: Record<string, (p: Record<string, unknown>) => { title: string; body: string }> = {
      'playlist.shared': p => ({
        title: 'Nouvelle playlist partagée',
        body: `La playlist "${p.playlistName}" a été partagée avec vous.`,
      }),
      'moderation.approved': p => ({
        title: 'Vidéo approuvée',
        body: `"${p.videoTitle}" est maintenant disponible.`,
      }),
      'moderation.rejected': p => ({
        title: 'Vidéo refusée',
        body: `"${p.videoTitle}" n'a pas pu être publiée.`,
      }),
      'VIDEO_APPROVED': p => ({
        title: 'Vidéo approuvée',
        body: `"${p.videoTitle}" a été approuvée et est disponible.`,
      }),
      'VIDEO_REJECTED': p => ({
        title: 'Vidéo refusée',
        body: `"${p.videoTitle}" n'a pas pu être publiée.`,
      }),
      'gdpr.export_ready': () => ({
        title: 'Export RGPD prêt',
        body: 'Votre export de données est disponible au téléchargement.',
      }),
      'subscription.expiring': () => ({
        title: 'Abonnement bientôt expiré',
        body: 'Votre abonnement Premium expire dans 7 jours.',
      }),
      'SCREEN_TIME_ALERT': p => ({
        title: 'Limite de temps atteinte',
        body: `${p.profileName} a regardé ${p.watchedMin} min aujourd'hui (limite : ${p.limitMin} min).`,
      }),
      'SCREEN_TIME_EXCEEDED': p => ({
        title: 'Temps d\'écran dépassé',
        body: `${p.profileName} a atteint sa limite de ${p.limitMin} min (${p.watchedMin} min regardées).`,
      }),
      'VIDEO_WATCHED': p => ({
        title: 'Vidéo regardée',
        body: `${p.profileName ?? 'Votre enfant'} a regardé "${p.videoTitle ?? 'une vidéo'}".`,
      }),
      'PLAYLIST_VIDEO_CHANGED': p => ({
        title: 'Playlist modifiée',
        body: `Vidéo ${p.action === 'REMOVE' ? 'retirée de' : 'ajoutée à'} "${p.playlistName ?? 'la playlist'}".`,
      }),
      'BLOCKED_CONTENT_ATTEMPT': p => ({
        title: 'Tentative d\'accès bloqué',
        body: `${p.profileName ?? 'Un profil enfant'} a tenté d'accéder à un contenu bloqué (${p.reason ?? 'filtre actif'}).`,
      }),
      'CHILD_LOGIN': p => ({
        title: 'Connexion d\'un enfant',
        body: `${p.profileName ?? 'Un profil enfant'} vient d'ouvrir une session${p.deviceName ? ` sur ${p.deviceName}` : ''}.`,
      }),
      'VIDEO_PUBLISHED': p => ({
        title: 'Nouveau contenu disponible',
        body: `"${p.videoTitle}" vient d'être ajouté à la bibliothèque.`,
      }),
      'APPROVAL_REQUESTED': p => ({
        title: 'Demande d\'approbation',
        body: `${p.profileName} demande à regarder "${p.videoTitle}".`,
      }),
      'DIGEST_SUMMARY': p => ({
        title: p.frequency === 'DAILY' ? 'Résumé quotidien NourPlay' : 'Résumé hebdomadaire NourPlay',
        body: `Vous avez ${p.count} notification(s) d'activité.`,
      }),
    }

    const builder = map[type]
    if (builder) return builder(payload)

    return { title: 'NourPlay', body: 'Vous avez une nouvelle notification.' }
  }
}
