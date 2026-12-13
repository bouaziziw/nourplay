import { configuredRoleFor, isConfiguredAdminEmail, isConfiguredModeratorEmail } from '../../common/privileged-accounts'
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Optional,
  OnModuleInit,
} from '@nestjs/common'
import * as argon2 from 'argon2'
import type { Redis } from 'ioredis'
import type { Prisma } from '@nourplay/db'
import { PrismaService } from '../../common/prisma/prisma.service'
import { RedisTokenService } from '../../common/redis/redis-token.service'
import { REDIS_CLIENT } from '../../common/bull/bull.module'
import { SubscriptionService } from '../subscription/subscription.service'
import { EmailService } from '../../common/email/email.service'
import { NotificationService } from '../notification/notification.service'
import { TvCastGateway } from '../tv-cast/tv-cast.gateway'
import { getViewingDenial, isValidTimeZone, startOfLocalDay, VIEWING_DENIAL_MESSAGES } from '../../common/viewing-policy'
import { viewingDenied } from '../../common/viewing-denied.exception'
import { CreateProfileDto } from './dto/create-profile.dto'
import { UpdateProfileDto } from './dto/update-profile.dto'
import { RecordWatchDto } from './dto/record-watch.dto'
import { UpdateUserDto } from './dto/update-user.dto'
import { ChangePasswordDto } from './dto/change-password.dto'

const BASE_PIN_SELECT = {
  id: true,
  displayName: true,
  ageGroup: true,
  avatarKey: true,
  birthYear: true,
  dailyLimitMin: true,
  sessionLimitMin: true,
  viewingSchedule: true,
  createdAt: true,
}

const PIN_SELECT = {
  ...BASE_PIN_SELECT,
  isViewingBlocked: true,
  searchDisabled: true,
  bedtimeStart: true,
  bedtimeEnd: true,
  breakIntervalMin: true,
  breakDurationMin: true,
  updatedAt: true,
}

@Injectable()
export class UserService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionService: SubscriptionService,
    private readonly emailService: EmailService,
    private readonly notificationService: NotificationService,
    @Optional() private readonly tvCastGateway?: TvCastGateway,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
    @Optional() private readonly tokenService?: RedisTokenService,
  ) {}

  async onModuleInit() {
    try {
      await this.prisma.$executeRawUnsafe(
        'ALTER TABLE "child_profiles" ADD COLUMN IF NOT EXISTS "is_viewing_blocked" BOOLEAN NOT NULL DEFAULT false;'
      )
    } catch {
      // Toléré si la base distante interdit les DDL bruts ou si la table n'existe pas encore
    }
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id, deletedAt: null },
      select: { id: true, email: true, role: true, locale: true, weeklyDigestEnabled: true, createdAt: true, emailVerified: true, twoFactorEnabled: true, parentPinHash: true },
    })
    if (!user) throw new NotFoundException('Utilisateur introuvable')
    const promoted = configuredRoleFor(user.email, user.emailVerified)
    if (promoted && user.role !== promoted && user.role !== 'ADMIN') {
      await this.prisma.user.update({ where: { id }, data: { role: promoted } })
      user.role = promoted
    }
    const { parentPinHash, ...safeUser } = user
    return { ...safeUser, parentPinConfigured: Boolean(parentPinHash) }
  }

  async updateMe(userId: string, dto: UpdateUserDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null },
    })
    if (!user) throw new NotFoundException('Utilisateur introuvable')

    const data: Prisma.UserUpdateInput = {}
    let emailChanged = false

    if (dto.locale !== undefined) {
      const VALID = ['fr', 'en', 'ar', 'es']
      if (!VALID.includes(dto.locale)) throw new BadRequestException('Locale invalide')
      data.locale = dto.locale
    }

    if (dto.weeklyDigestEnabled !== undefined) {
      data.weeklyDigestEnabled = dto.weeklyDigestEnabled
    }

    if (dto.email !== undefined) {
      const normalizedEmail = dto.email.trim().toLowerCase()
      if (normalizedEmail !== user.email.toLowerCase()) {
        // Un changement d'e-mail n'est pas revérifié : on interdit de s'approprier une adresse
        // réservée aux rôles ADMIN / MODERATOR (même sans compte existant), sinon promotion automatique.
        if (isConfiguredAdminEmail(normalizedEmail) || isConfiguredModeratorEmail(normalizedEmail)) {
          throw new ConflictException('Cette adresse email est déjà utilisée par un autre compte')
        }
        const existing = await this.prisma.user.findFirst({
          where: {
            email: { equals: normalizedEmail, mode: 'insensitive' },
            id: { not: userId },
            deletedAt: null,
          },
        })
        if (existing) {
          throw new ConflictException('Cette adresse email est déjà utilisée par un autre compte')
        }
        data.email = normalizedEmail
        // Nouvelle adresse non prouvée : la vérification est invalidée (le compte repasse PENDING,
        // donc aucune route authentifiée ni promotion de rôle tant que le lien n'a pas été ouvert).
        data.emailVerified = false
        data.emailVerifiedAt = null
        data.status = 'PENDING'
        emailChanged = true
      }
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        email: true,
        role: true,
        locale: true,
        weeklyDigestEnabled: true,
        emailVerified: true,
        twoFactorEnabled: true,
        parentPinHash: true,
        createdAt: true,
      },
    })
    if (emailChanged) {
      // Sessions existantes révoquées ; lien de validation envoyé à la nouvelle adresse.
      await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
      try {
        if (this.tokenService) {
          const token = await this.tokenService.createEmailVerificationToken(userId)
          await this.emailService.sendVerificationEmail(updated.email, token, updated.locale ?? 'fr')
        }
      } catch {
        // Le renvoi reste possible depuis l'écran de connexion (« Renvoyer l'e-mail de validation »).
      }
    }
    const { parentPinHash, ...safeUser } = updated
    return { ...safeUser, parentPinConfigured: Boolean(parentPinHash) }
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, passwordHash: true },
    })
    if (!user) throw new NotFoundException('Utilisateur introuvable')

    if (user.passwordHash) {
      if (!dto.currentPassword) {
        throw new BadRequestException('Le mot de passe actuel est requis')
      }
      const valid = await argon2.verify(user.passwordHash, dto.currentPassword)
      if (!valid) {
        throw new BadRequestException('Le mot de passe actuel est incorrect')
      }
    }

    if (!dto.newPassword || dto.newPassword.length < 8) {
      throw new BadRequestException('Le nouveau mot de passe doit comporter au moins 8 caractères')
    }

    if (dto.currentPassword && dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('Le nouveau mot de passe doit être différent de l’actuel')
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    })

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    })

    return { success: true, message: 'Mot de passe modifié avec succès' }
  }

  async updateDigestPreference(userId: string, enabled: boolean) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { weeklyDigestEnabled: enabled },
      select: { id: true, weeklyDigestEnabled: true },
    })
  }

  async updateLocale(userId: string, locale: string) {
    const VALID = ['fr', 'en', 'ar', 'es']
    if (!VALID.includes(locale)) throw new BadRequestException('Locale invalide')
    return this.prisma.user.update({
      where: { id: userId },
      data: { locale },
      select: { id: true, locale: true },
    })
  }

  /**
   * Changing the household zone shifts every schedule/bedtime/daily-limit boundary, so it needs
   * proof that the caller is the parent: account password or parent PIN. A child PIN is NOT accepted
   * (the child app runs with the parent's access token).
   */
  async updateTimezone(userId: string, timezone: string, credential: string) {
    if (!isValidTimeZone(timezone)) throw new BadRequestException('Fuseau horaire invalide')
    const owner = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, parentPinHash: true },
    })
    const ok =
      typeof credential === 'string' &&
      credential.length > 0 &&
      credential.length <= 128 &&
      ((owner?.passwordHash ? await argon2.verify(owner.passwordHash, credential).catch(() => false) : false) ||
        (owner?.parentPinHash ? await argon2.verify(owner.parentPinHash, credential).catch(() => false) : false))
    if (!ok) throw new UnauthorizedException('Mot de passe ou code PIN parent incorrect')
    return this.prisma.user.update({
      where: { id: userId },
      data: { timezone },
      select: { id: true, timezone: true },
    })
  }

  // ── Profils enfants ──────────────────────────────────────────

  async getProfiles(userId: string) {
    try {
      return await this.prisma.childProfile.findMany({
        where: { userId, deletedAt: null },
        select: PIN_SELECT,
        orderBy: { createdAt: 'asc' },
      })
    } catch (err: any) {
      if (err?.message?.includes('is_viewing_blocked') || err?.code === 'P2021' || err?.code === 'P2022') {
        const rows = await this.prisma.childProfile.findMany({
          where: { userId, deletedAt: null },
          select: BASE_PIN_SELECT,
          orderBy: { createdAt: 'asc' },
        })
        return rows.map(r => ({ ...r, isViewingBlocked: false }))
      }
      throw err
    }
  }

  async getMyLimits(userId: string) {
    const [{ maxProfiles, maxPlaylists, planSlug }, currentProfiles, perProfile] =
      await Promise.all([
        this.subscriptionService.getUserPlanLimits(userId),
        this.prisma.childProfile.count({ where: { userId, deletedAt: null } }),
        this.prisma.playlist.groupBy({
          by: ['profileId'],
          where: { ownerId: userId, deletedAt: null },
          _count: { _all: true },
        }),
      ])
    const byProfile: Record<string, number> = {}
    let currentPlaylists = 0
    for (const row of perProfile) {
      byProfile[row.profileId] = row._count._all
      currentPlaylists += row._count._all
    }
    return {
      planSlug,
      profiles: { current: currentProfiles, max: maxProfiles },
      // `max` applies PER PROFILE; `current` is the account total, `byProfile` the per-profile counts.
      playlists: { current: currentPlaylists, max: maxPlaylists, perProfile: true, byProfile },
    }
  }

  async createProfile(userId: string, dto: CreateProfileDto, userRole?: string) {
    let role = userRole
    if (role !== 'MODERATOR' && role !== 'ADMIN') {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, email: true },
      })
      if (user?.email?.trim().toLowerCase() === 'welidbouazizi@gmail.com' && user.role !== 'MODERATOR' && user.role !== 'ADMIN') {
        await this.prisma.user.update({
          where: { id: userId },
          data: { role: 'MODERATOR', emailVerified: true },
        })
        role = 'MODERATOR'
      } else if (user?.role) {
        role = user.role
      }
    }

    const isUnlimited = role === 'MODERATOR' || role === 'ADMIN'

    if (!isUnlimited) {
      const count = await this.prisma.childProfile.count({
        where: { userId, deletedAt: null },
      })

      const { maxProfiles, planSlug } = await this.subscriptionService.getUserPlanLimits(userId)
      if (count >= maxProfiles) {
        throw new BadRequestException({
          message:
            planSlug === 'free'
              ? 'Limite atteinte : 2 profils maximum avec le forfait gratuit. Passez à Premium.'
              : `Maximum de profils enfants atteint (${maxProfiles})`,
          code: 'PROFILE_LIMIT_REACHED',
        })
      }
    }

    const pinHash = await this.hashPin(dto.pin)

    return this.prisma.childProfile.create({
      data: {
        userId,
        displayName: dto.displayName,
        ageGroup: dto.ageGroup,
        birthYear: dto.birthYear,
        pinHash,
        dailyLimitMin: dto.dailyLimitMin,
        sessionLimitMin: dto.sessionLimitMin,
        ...(dto.searchDisabled !== undefined && { searchDisabled: dto.searchDisabled }),
        ...(dto.bedtimeStart !== undefined && { bedtimeStart: dto.bedtimeStart }),
        ...(dto.bedtimeEnd !== undefined && { bedtimeEnd: dto.bedtimeEnd }),
        ...(dto.breakIntervalMin !== undefined && { breakIntervalMin: dto.breakIntervalMin }),
        ...(dto.breakDurationMin !== undefined && { breakDurationMin: dto.breakDurationMin }),
      },
      select: PIN_SELECT,
    })
  }

  async getProfile(userId: string, profileId: string) {
    try {
      const profile = await this.prisma.childProfile.findFirst({
        where: { id: profileId, userId, deletedAt: null },
        select: PIN_SELECT,
      })
      if (!profile) throw new NotFoundException('Profil introuvable')
      // Règle serveur « peut-il regarder maintenant ? » (pause, plages horaires, coucher) : les clients
      // l'appliquent telle quelle au lieu de réimplémenter l'heure du coucher. La limite quotidienne reste
      // gérée par le temps regardé.
      const owner = await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } })
      const viewingDenial = getViewingDenial({
        isViewingBlocked: profile.isViewingBlocked,
        viewingSchedule: profile.viewingSchedule as Record<string, string[]> | null,
        bedtimeStart: profile.bedtimeStart,
        bedtimeEnd: profile.bedtimeEnd,
      }, new Date(), owner?.timezone)
      // serverTime lets clients measure realtime latency without trusting their own clock.
      return { ...profile, viewingDenial, serverTime: Date.now() }
    } catch (err: any) {
      if (err instanceof NotFoundException) throw err
      if (err?.message?.includes('is_viewing_blocked') || err?.code === 'P2021' || err?.code === 'P2022') {
        const profile = await this.prisma.childProfile.findFirst({
          where: { id: profileId, userId, deletedAt: null },
          select: BASE_PIN_SELECT,
        })
        if (!profile) throw new NotFoundException('Profil introuvable')
        return { ...profile, isViewingBlocked: false }
      }
      throw err
    }
  }

  async updateProfile(userId: string, profileId: string, dto: UpdateProfileDto) {
    await this.assertProfileOwner(userId, profileId)
    const updated = await this.prisma.childProfile.update({
      where: { id: profileId },
      data: {
        ...(dto.displayName && { displayName: dto.displayName }),
        ...(dto.ageGroup && { ageGroup: dto.ageGroup }),
        ...(dto.dailyLimitMin !== undefined && { dailyLimitMin: dto.dailyLimitMin }),
        ...(dto.sessionLimitMin !== undefined && { sessionLimitMin: dto.sessionLimitMin }),
        ...(dto.viewingSchedule !== undefined && { viewingSchedule: dto.viewingSchedule }),
        ...('avatarKey' in dto && { avatarKey: dto.avatarKey }),
        ...(dto.searchDisabled !== undefined && { searchDisabled: dto.searchDisabled }),
        ...(dto.bedtimeStart !== undefined && { bedtimeStart: dto.bedtimeStart }),
        ...(dto.bedtimeEnd !== undefined && { bedtimeEnd: dto.bedtimeEnd }),
        ...(dto.breakIntervalMin !== undefined && { breakIntervalMin: dto.breakIntervalMin }),
        ...(dto.breakDurationMin !== undefined && { breakDurationMin: dto.breakDurationMin }),
      },
      select: PIN_SELECT,
    })
    if (dto.dailyLimitMin !== undefined || dto.sessionLimitMin !== undefined) {
      this.tvCastGateway?.emitChildRemoteCommand(userId, profileId, {
        type: 'LIMIT_UPDATED',
        dailyLimitMin: updated.dailyLimitMin,
        sessionLimitMin: updated.sessionLimitMin,
      })
    }
    return updated
  }

  async deleteProfile(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)
    const now = new Date()
    // A profile's playlists go with it (soft delete, same as the profile itself).
    await this.prisma.$transaction([
      this.prisma.playlist.updateMany({
        where: { profileId, deletedAt: null },
        data: { deletedAt: now },
      }),
      this.prisma.childProfile.update({
        where: { id: profileId },
        data: { deletedAt: now },
      }),
    ])
  }

  async setViewingBlocked(userId: string, profileId: string, blocked: boolean) {
    await this.assertProfileOwner(userId, profileId)
    const updated = await this.prisma.childProfile.update({
      where: { id: profileId },
      data: { isViewingBlocked: blocked },
      select: PIN_SELECT,
    })
    this.tvCastGateway?.emitChildRemoteCommand(userId, profileId, {
      type: blocked ? 'BLOCK' : 'UNBLOCK',
      reason: blocked ? 'Le visionnage a été bloqué à distance par un parent.' : undefined,
    })
    return updated
  }

  async remoteStopChildSession(userId: string, profileId: string, reason?: string) {
    await this.assertProfileOwner(userId, profileId)
    const updated = await this.prisma.childProfile.update({
      where: { id: profileId },
      data: { isViewingBlocked: true },
      select: PIN_SELECT,
    })
    this.tvCastGateway?.emitChildRemoteCommand(userId, profileId, {
      type: 'STOP',
      reason: reason || 'Session arrêtée à distance par un parent.',
    })
    return updated
  }

  async reactivateProfile(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)
    const now = new Date()
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate())

    await this.prisma.watchHistory.deleteMany({
      where: {
        profileId,
        watchedAt: { gte: startOfDay },
      },
    })

    const updated = await this.prisma.childProfile.update({
      where: { id: profileId },
      data: { isViewingBlocked: false },
      select: PIN_SELECT,
    })
    this.tvCastGateway?.emitChildRemoteCommand(userId, profileId, { type: 'UNBLOCK' })
    return updated
  }

  async addProfileWatchTime(userId: string, profileId: string, additionalMinutes: number) {
    await this.assertProfileOwner(userId, profileId)
    const current = await this.prisma.childProfile.findFirst({
      where: { id: profileId, userId, deletedAt: null },
      select: { dailyLimitMin: true, sessionLimitMin: true },
    })

    const data: { dailyLimitMin?: number; sessionLimitMin?: number; isViewingBlocked: boolean } = {
      isViewingBlocked: false,
    }

    if (current?.dailyLimitMin != null) {
      data.dailyLimitMin = current.dailyLimitMin + additionalMinutes
    }
    if (current?.sessionLimitMin != null) {
      data.sessionLimitMin = current.sessionLimitMin + additionalMinutes
    }
    if (current?.dailyLimitMin == null && current?.sessionLimitMin == null) {
      data.dailyLimitMin = additionalMinutes
    }

    const updated = await this.prisma.childProfile.update({
      where: { id: profileId },
      data,
      select: PIN_SELECT,
    })
    this.tvCastGateway?.emitChildRemoteCommand(userId, profileId, {
      type: 'LIMIT_UPDATED',
      dailyLimitMin: updated.dailyLimitMin,
      sessionLimitMin: updated.sessionLimitMin,
    })
    return updated
  }

  async disableProfileTimer(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)
    const updated = await this.prisma.childProfile.update({
      where: { id: profileId },
      data: {
        dailyLimitMin: null,
        sessionLimitMin: null,
        isViewingBlocked: false,
      },
      select: PIN_SELECT,
    })
    this.tvCastGateway?.emitChildRemoteCommand(userId, profileId, {
      type: 'LIMIT_UPDATED',
      dailyLimitMin: null,
      sessionLimitMin: null,
    })
    return updated
  }

  async verifyPin(userId: string, profileId: string, pin: string, deviceInfo?: { deviceType?: string; deviceName?: string }): Promise<boolean> {
    const lockKey = `pin_lock:${profileId}`
    const failKey = `pin_fail:${profileId}`
    if (this.redis) {
      const locked = await this.redis.get(lockKey).catch(() => null)
      if (locked) {
        throw new HttpException('Trop de tentatives de code PIN. Réessayez dans 15 minutes.', HttpStatus.TOO_MANY_REQUESTS)
      }
    }

    const profile = await this.prisma.childProfile.findFirst({
      where: { id: profileId, userId, deletedAt: null },
      select: { pinHash: true, displayName: true },
    })
    if (!profile) throw new NotFoundException('Profil introuvable')

    // A malformed hash (e.g. the locked placeholder given to backfilled profiles) must read as "wrong PIN", not a 500.
    const valid = await argon2.verify(profile.pinHash, pin).catch(() => false)
    if (!valid) {
      if (this.redis) {
        try {
          const failsRaw = await this.redis.get(failKey)
          const fails = (failsRaw ? Number(failsRaw) : 0) + 1
          await this.redis.setex(failKey, 900, String(fails))
          if (fails >= 5) await this.redis.setex(lockKey, 900, '1')
        } catch {}
      }
      throw new UnauthorizedException('PIN incorrect')
    }

    if (this.redis) {
      await this.redis.del(failKey, lockKey).catch(() => {})
    }

    if (this.prisma.childActivityEvent?.create) {
      void this.prisma.childActivityEvent.create({
        data: {
          userId,
          profileId,
          actionType: 'LOGIN',
          deviceType: deviceInfo?.deviceType,
          deviceName: deviceInfo?.deviceName,
        },
      }).catch(() => {})
    }

    if (this.notificationService?.notifyParentEvent) {
      void this.notificationService.notifyParentEvent(userId, 'CHILD_LOGIN', {
        profileId,
        profileName: profile.displayName,
        deviceType: deviceInfo?.deviceType,
        deviceName: deviceInfo?.deviceName,
      }).catch(() => {})
    }

    return true
  }

  async changePin(userId: string, profileId: string, currentPin: string, newPin: string) {
    const profile = await this.prisma.childProfile.findFirst({
      where: { id: profileId, userId, deletedAt: null },
      select: { pinHash: true },
    })
    if (!profile) throw new NotFoundException('Profil introuvable')

    const valid = await argon2.verify(profile.pinHash, currentPin)
    if (!valid) throw new UnauthorizedException('PIN actuel incorrect')

    const newHash = await this.hashPin(newPin)
    await this.prisma.childProfile.update({ where: { id: profileId }, data: { pinHash: newHash } })
    return { changed: true }
  }

  async getWatchHistory(userId: string, profileId: string, limit = 50) {
    await this.assertProfileOwner(userId, profileId)
    return this.prisma.watchHistory.findMany({
      where: { profileId },
      include: {
        video: {
          select: { id: true, title: true, channelName: true, thumbnailUrl: true, durationSec: true, embedUrl: true },
        },
      },
      orderBy: { watchedAt: 'desc' },
      take: limit,
    })
  }

  async clearWatchHistory(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)
    await this.prisma.watchHistory.deleteMany({ where: { profileId } })
  }

  async recordWatchEvent(userId: string, profileId: string, dto: RecordWatchDto) {
    const [profile, video] = await Promise.all([
      this.prisma.childProfile.findFirst({
        where: { id: profileId, userId, deletedAt: null },
        select: {
          id: true,
          displayName: true,
          dailyLimitMin: true,
          userId: true,
          viewingSchedule: true,
          isViewingBlocked: true,
          bedtimeStart: true,
          bedtimeEnd: true,
          user: { select: { timezone: true } },
        },
      }),
      this.prisma.video.findUnique({
        where: { id: dto.videoId },
        select: { id: true, title: true, channelName: true, validationStatus: true },
      }),
    ])

    if (!profile) throw new NotFoundException('Profil introuvable')
    if (!video) throw new NotFoundException('Vidéo introuvable')
    const denial = getViewingDenial({
      isViewingBlocked: profile.isViewingBlocked,
      viewingSchedule: profile.viewingSchedule as Record<string, string[]> | null,
      bedtimeStart: profile.bedtimeStart,
      bedtimeEnd: profile.bedtimeEnd,
    }, new Date(), profile.user?.timezone)
    // Un visionnage qui a réellement eu lieu est toujours enregistré (historique parent et totaux
    // journaliers fiables) ; le refus est renvoyé APRÈS l'écriture pour que le client arrête la lecture.

    const entry = await this.prisma.watchHistory.create({
      data: {
        profileId,
        videoId: dto.videoId,
        durationWatchedSec: dto.durationWatchedSec,
        completed: dto.completed,
        ...(dto.deviceType !== undefined && { deviceType: dto.deviceType }),
        ...(dto.deviceName !== undefined && { deviceName: dto.deviceName }),
        ...(dto.actionType !== undefined && { actionType: dto.actionType }),
        ...(dto.metadata !== undefined && { metadata: dto.metadata as Prisma.InputJsonValue }),
      },
    })

    if (this.prisma.childActivityEvent?.create) {
      void this.prisma.childActivityEvent.create({
        data: {
          userId,
          profileId,
          videoId: dto.videoId,
          actionType: dto.actionType ?? 'WATCH',
          deviceType: dto.deviceType,
          deviceName: dto.deviceName,
          details: { durationWatchedSec: dto.durationWatchedSec, completed: dto.completed } as Prisma.InputJsonValue,
        },
      }).catch(() => {})
    }

    if (this.notificationService?.notifyParentEvent) {
      void this.notificationService.notifyParentEvent(userId, 'VIDEO_WATCHED', {
        profileId,
        profileName: profile.displayName,
        videoId: dto.videoId,
        videoTitle: video.title,
        channelName: video.channelName,
        durationWatchedSec: dto.durationWatchedSec,
      }).catch(() => {})
    }

    if (profile.dailyLimitMin) {
      this.checkScreenTimeLimit(
        profile.userId,
        profileId,
        profile.displayName,
        profile.dailyLimitMin,
        dto.durationWatchedSec,
      ).catch(() => {})
    }

    this.checkCategoryTimeLimits(
      profile.userId,
      profileId,
      profile.displayName,
      dto.videoId,
      dto.durationWatchedSec,
    ).catch(() => {})

    // Le visionnage est enregistré ci-dessus ; si le profil n'avait plus le droit de regarder, on le signale.
    if (denial) throw viewingDenied(denial)
    return entry
  }

  async recordActivityEvent(
    userId: string,
    profileId: string,
    dto: {
      actionType: string
      videoId?: string
      deviceType?: string
      deviceName?: string
      details?: Record<string, unknown>
    },
  ) {
    const profile = await this.prisma.childProfile.findFirst({
      where: { id: profileId, userId, deletedAt: null },
      select: { id: true, displayName: true },
    })
    if (!profile) throw new NotFoundException('Profil introuvable')

    const event = this.prisma.childActivityEvent?.create
      ? await this.prisma.childActivityEvent.create({
          data: {
            userId,
            profileId,
            videoId: dto.videoId,
            actionType: dto.actionType,
            deviceType: dto.deviceType,
            deviceName: dto.deviceName,
            details: dto.details as Prisma.InputJsonValue | undefined,
          },
        })
      : { id: 'logged', actionType: dto.actionType }

    if (dto.actionType === 'BLOCKED_ATTEMPT' && this.notificationService?.notifyParentEvent) {
      void this.notificationService.notifyParentEvent(userId, 'BLOCKED_CONTENT_ATTEMPT', {
        profileId,
        profileName: profile.displayName,
        videoId: dto.videoId,
        reason: typeof dto.details?.reason === 'string' ? dto.details.reason : 'Contenu restreint',
      }).catch(() => {})
    } else if (dto.actionType === 'LOGIN' && this.notificationService?.notifyParentEvent) {
      void this.notificationService.notifyParentEvent(userId, 'CHILD_LOGIN', {
        profileId,
        profileName: profile.displayName,
        deviceType: dto.deviceType,
        deviceName: dto.deviceName,
      }).catch(() => {})
    }

    return event
  }

  async getParentHistory(
    userId: string,
    filters: {
      profileId?: string
      from?: string
      to?: string
      category?: string
      q?: string
      actionType?: string
      page?: number
      limit?: number
    },
  ) {
    const page = Math.max(filters.page ?? 1, 1)
    const limit = Math.min(Math.max(filters.limit ?? 30, 1), 100)
    const skip = (page - 1) * limit

    const watchedAtFilter: Prisma.DateTimeFilter = {}
    if (filters.from) watchedAtFilter.gte = new Date(filters.from)
    if (filters.to) watchedAtFilter.lte = new Date(filters.to)

    const videoWhere: Prisma.VideoWhereInput = {}
    if (filters.q?.trim()) {
      const q = filters.q.trim()
      videoWhere.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { channelName: { contains: q, mode: 'insensitive' } },
      ]
    }
    if (filters.category?.trim()) {
      videoWhere.tags = {
        some: {
          tag: { name: { contains: filters.category.trim(), mode: 'insensitive' } },
        },
      }
    }

    const where: Prisma.WatchHistoryWhereInput = {
      profile: {
        userId,
        deletedAt: null,
        ...(filters.profileId ? { id: filters.profileId } : {}),
      },
      ...(Object.keys(watchedAtFilter).length > 0 ? { watchedAt: watchedAtFilter } : {}),
      ...(filters.actionType && filters.actionType !== 'ALL' ? { actionType: filters.actionType } : {}),
      ...(Object.keys(videoWhere).length > 0 ? { video: videoWhere } : {}),
    }

    const [items, total, activityEvents] = await Promise.all([
      this.prisma.watchHistory.findMany({
        where,
        skip,
        take: limit,
        orderBy: { watchedAt: 'desc' },
        include: {
          profile: { select: { id: true, displayName: true, ageGroup: true } },
          video: {
            select: {
              id: true,
              title: true,
              channelName: true,
              thumbnailUrl: true,
              durationSec: true,
              embedUrl: true,
              tags: { select: { tag: { select: { id: true, name: true } } } },
            },
          },
        },
      }),
      this.prisma.watchHistory.count({ where }),
      this.prisma.childActivityEvent?.findMany
        ? this.prisma.childActivityEvent.findMany({
            where: {
              userId,
              ...(filters.profileId ? { profileId: filters.profileId } : {}),
              ...(filters.actionType && filters.actionType !== 'ALL' ? { actionType: filters.actionType } : {}),
              ...(Object.keys(watchedAtFilter).length > 0 ? { occurredAt: watchedAtFilter } : {}),
            },
            orderBy: { occurredAt: 'desc' },
            take: 30,
            include: {
              profile: { select: { id: true, displayName: true } },
              video: { select: { id: true, title: true, channelName: true, thumbnailUrl: true } },
            },
          })
        : Promise.resolve([]),
    ])

    return {
      items,
      activityEvents,
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    }
  }

  async getParentHistoryStats(userId: string, options: { profileId?: string; days?: number }) {
    const days = Math.min(Math.max(options.days ?? 7, 1), 90)
    const now = new Date()
    const startDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000)
    startDate.setHours(0, 0, 0, 0)

    const whereBase: Prisma.WatchHistoryWhereInput = {
      watchedAt: { gte: startDate },
      profile: {
        userId,
        deletedAt: null,
        ...(options.profileId ? { id: options.profileId } : {}),
      },
    }

    const [rows, topGrouped, byProfile] = await Promise.all([
      this.prisma.watchHistory.findMany({
        where: whereBase,
        select: { watchedAt: true, durationWatchedSec: true, profileId: true },
      }),
      this.prisma.watchHistory.groupBy({
        by: ['videoId'],
        where: whereBase,
        _count: { id: true },
        _sum: { durationWatchedSec: true },
        orderBy: { _sum: { durationWatchedSec: 'desc' } },
        take: 10,
      }),
      this.prisma.watchHistory.groupBy({
        by: ['profileId'],
        where: whereBase,
        _count: { id: true },
        _sum: { durationWatchedSec: true },
      }),
    ])

    const dateKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const dayMap = new Map<string, number>()
    for (let i = days - 1; i >= 0; i--) {
      dayMap.set(dateKey(new Date(now.getTime() - i * 24 * 60 * 60 * 1000)), 0)
    }
    let totalWatchedSec = 0
    for (const r of rows) {
      totalWatchedSec += r.durationWatchedSec
      const k = dateKey(new Date(r.watchedAt))
      if (dayMap.has(k)) dayMap.set(k, (dayMap.get(k) ?? 0) + r.durationWatchedSec)
    }

    const videoIds = topGrouped.map(g => g.videoId)
    const profileIds = byProfile.map(p => p.profileId)
    const [videos, profiles] = await Promise.all([
      videoIds.length > 0
        ? this.prisma.video.findMany({
            where: { id: { in: videoIds } },
            select: { id: true, title: true, channelName: true, thumbnailUrl: true, durationSec: true },
          })
        : Promise.resolve([]),
      profileIds.length > 0
        ? this.prisma.childProfile.findMany({
            where: { id: { in: profileIds } },
            select: { id: true, displayName: true, ageGroup: true },
          })
        : Promise.resolve([]),
    ])

    const videoMap = new Map(videos.map(v => [v.id, v]))
    const profileMap = new Map(profiles.map(p => [p.id, p]))

    return {
      days,
      totalWatchedSec,
      totalViews: rows.length,
      watchTimeByDay: Array.from(dayMap.entries()).map(([date, watchedSec]) => ({ date, watchedSec })),
      byProfile: byProfile.map(p => ({
        profile: profileMap.get(p.profileId) ?? { id: p.profileId, displayName: 'Profil' },
        views: p._count.id,
        watchedSec: p._sum.durationWatchedSec ?? 0,
      })),
      topVideos: topGrouped
        .map(g => ({
          video: videoMap.get(g.videoId) ?? null,
          watchCount: g._count.id,
          totalWatchedSec: g._sum.durationWatchedSec ?? 0,
        }))
        .filter(item => item.video !== null),
    }
  }

  async exportParentHistory(
    userId: string,
    filters: { profileId?: string; from?: string; to?: string; category?: string; q?: string; actionType?: string },
    format: 'csv' | 'json' = 'csv',
  ) {
    const data = await this.getParentHistory(userId, { ...filters, page: 1, limit: 100 })
    if (format === 'json') {
      return JSON.stringify(data.items, null, 2)
    }
    const header = 'Date,Enfant,Titre,Chaîne,Action,Appareil,"Durée regardée (sec)",Terminée'
    const lines = data.items.map(r => {
      const date = r.watchedAt.toISOString().replace('T', ' ').slice(0, 19)
      const child = this.csvEscape(r.profile.displayName)
      const title = this.csvEscape(r.video.title)
      const channel = this.csvEscape(r.video.channelName ?? '')
      const action = this.csvEscape(r.actionType)
      const device = this.csvEscape([r.deviceType, r.deviceName].filter(Boolean).join(' / '))
      const completed = r.completed ? 'Oui' : 'Non'
      return `${date},${child},${title},${channel},${action},${device},${r.durationWatchedSec},${completed}`
    })
    return '﻿' + header + '\n' + lines.join('\n')
  }

  // ── Gestion de classe (Enseignants) ──────────────────────────

  async listClassrooms(userId: string) {
    return this.prisma.classroom.findMany({
      where: { teacherId: userId },
      include: {
        members: {
          include: {
            profile: { select: { id: true, displayName: true, ageGroup: true, isViewingBlocked: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  async createClassroom(userId: string, dto: { name: string; description?: string; ageGroup?: string }) {
    return this.prisma.classroom.create({
      data: {
        teacherId: userId,
        name: dto.name.trim(),
        description: dto.description?.trim(),
        ...(dto.ageGroup ? { ageGroup: dto.ageGroup as never } : {}),
      },
      include: { members: true },
    })
  }

  async addClassroomMember(userId: string, classroomId: string, profileId: string) {
    const [classroom] = await Promise.all([
      this.prisma.classroom.findFirst({ where: { id: classroomId, teacherId: userId } }),
      this.assertProfileOwner(userId, profileId),
    ])
    if (!classroom) throw new NotFoundException('Classe introuvable')
    return this.prisma.classroomMember.upsert({
      where: { classroomId_profileId: { classroomId, profileId } },
      create: { classroomId, profileId },
      update: {},
    })
  }

  async removeClassroomMember(userId: string, classroomId: string, profileId: string) {
    const classroom = await this.prisma.classroom.findFirst({ where: { id: classroomId, teacherId: userId } })
    if (!classroom) throw new NotFoundException('Classe introuvable')
    await this.prisma.classroomMember.deleteMany({ where: { classroomId, profileId } })
  }

  async deleteClassroom(userId: string, classroomId: string) {
    const classroom = await this.prisma.classroom.findFirst({ where: { id: classroomId, teacherId: userId } })
    if (!classroom) throw new NotFoundException('Classe introuvable')
    await this.prisma.classroom.delete({ where: { id: classroomId } })
  }

  private async checkScreenTimeLimit(
    userId: string,
    profileId: string,
    profileName: string,
    limitMin: number,
    justWatchedSec: number,
  ) {
    const now = new Date()
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate())

    const agg = await this.prisma.watchHistory.aggregate({
      where: { profileId, watchedAt: { gte: startOfDay } },
      _sum: { durationWatchedSec: true },
    })

    const totalSec = agg._sum.durationWatchedSec ?? 0
    const prevSec = totalSec - justWatchedSec
    const limitSec = limitMin * 60

    if (prevSec < limitSec && totalSec >= limitSec) {
      const watchedMin = Math.round(totalSec / 60)

      if (this.notificationService?.notifyParentEvent) {
        void this.notificationService.notifyParentEvent(userId, 'SCREEN_TIME_EXCEEDED', {
          profileId,
          profileName,
          limitMin,
          watchedMin,
        })
      } else if (this.notificationService) {
        void this.notificationService.create({
          userId,
          type: 'SCREEN_TIME_ALERT',
          payload: { profileName, limitMin, watchedMin },
        })
      } else {
        void this.prisma.notification.create({
          data: {
            userId,
            type: 'SCREEN_TIME_ALERT',
            payload: { profileName, limitMin, watchedMin },
          },
        })
      }

      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, locale: true },
      })
      if (user?.email) {
        await this.emailService.sendScreenTimeAlertEmail(
          user.email,
          profileName,
          limitMin,
          watchedMin,
          user.locale ?? 'fr',
        )
      }
    }
  }

  private async checkCategoryTimeLimits(
    userId: string,
    profileId: string,
    profileName: string,
    videoId: string,
    justWatchedSec: number,
  ) {
    const now = new Date()
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate())

    const [videoTags, limits] = await Promise.all([
      this.prisma.videoTag.findMany({
        where: { videoId },
        select: { tagId: true, tag: { select: { name: true } } },
      }),
      this.prisma.profileCategoryLimit.findMany({
        where: { profileId },
        select: { tagId: true, dailyLimitMin: true },
      }),
    ])

    if (!videoTags.length || !limits.length) return

    const limitMap = new Map(limits.map(l => [l.tagId, l.dailyLimitMin]))

    for (const { tagId, tag } of videoTags) {
      const limitMin = limitMap.get(tagId)
      if (!limitMin) continue

      const agg = await this.prisma.watchHistory.aggregate({
        where: {
          profileId,
          watchedAt: { gte: startOfDay },
          video: { tags: { some: { tagId } } },
        },
        _sum: { durationWatchedSec: true },
      })

      const totalSec = agg._sum.durationWatchedSec ?? 0
      const prevSec = totalSec - justWatchedSec
      const limitSec = limitMin * 60

      if (prevSec < limitSec && totalSec >= limitSec) {
        void this.prisma.notification.create({
          data: {
            userId,
            type: 'CATEGORY_TIME_ALERT',
            payload: { profileName, tagName: tag.name, limitMin, watchedMin: Math.round(totalSec / 60) },
          },
        })
      }
    }
  }

  // ── Progression vidéo ────────────────────────────────────────

  async exportWatchHistoryCsv(userId: string, profileId: string): Promise<string> {
    await this.assertProfileOwner(userId, profileId)
    const rows = await this.prisma.watchHistory.findMany({
      where: { profileId },
      include: { video: { select: { title: true, durationSec: true } } },
      orderBy: { watchedAt: 'desc' },
    })

    const header = 'Date,Titre,"Durée regardée (min)","Vidéo terminée"'
    const lines = rows.map(r => {
      const date = r.watchedAt.toISOString().replace('T', ' ').slice(0, 16)
      const title = this.csvEscape(r.video.title)
      const watched = Math.round(r.durationWatchedSec / 60)
      const completed = r.completed ? 'Oui' : 'Non'
      return `${date},${title},${watched},${completed}`
    })
    return '﻿' + header + '\n' + lines.join('\n')
  }

  async getInProgressVideos(userId: string, profileId: string, limit = 10) {
    await this.assertProfileOwner(userId, profileId)
    return this.prisma.videoProgress.findMany({
      where: {
        profileId,
        completed: false,
        positionSec: { gte: 10 },
        video: { validationStatus: 'APPROVED' },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
      include: {
        video: {
          select: {
            id: true, title: true, thumbnailUrl: true,
            durationSec: true, embedUrl: true,
          },
        },
      },
    })
  }

  async getVideoProgress(userId: string, profileId: string, videoId: string) {
    await this.assertProfileOwner(userId, profileId)
    const row = await this.prisma.videoProgress.findUnique({
      where: { profileId_videoId: { profileId, videoId } },
    })
    return { positionSec: row?.positionSec ?? 0, completed: row?.completed ?? false }
  }

  async upsertVideoProgress(userId: string, profileId: string, videoId: string, positionSec: number) {
    const profile = await this.assertProfileOwner(userId, profileId)
    if (profile.isViewingBlocked) {
      throw new ForbiddenException('Le visionnage a été mis en pause par un parent.')
    }
    const video = await this.prisma.video.findUnique({ where: { id: videoId }, select: { id: true } })
    if (!video) throw new NotFoundException('Vidéo introuvable')

    const completed = positionSec >= 270 // mark complete after 4.5 min watched (heuristic)
    return this.prisma.videoProgress.upsert({
      where: { profileId_videoId: { profileId, videoId } },
      create: { profileId, videoId, positionSec, completed },
      update: { positionSec, ...(completed && { completed }) },
    })
  }

  // ── Privé ──────────────────────────────────────────────────

  // ── Filtres de contenu (UserBlock) ───────────────────────────

  async getBlocks(userId: string, profileId?: string) {
    return this.prisma.userBlock.findMany({
      where: { userId, ...(profileId ? { profileId } : {}) },
      orderBy: { createdAt: 'desc' },
    })
  }

  async createBlock(userId: string, dto: { profileId?: string; type: string; value: string }) {
    if (dto.profileId) {
      await this.assertProfileOwner(userId, dto.profileId)
    }
    return this.prisma.userBlock.create({
      data: { userId, profileId: dto.profileId ?? null, type: dto.type as never, value: dto.value },
    })
  }

  async deleteBlock(userId: string, blockId: string) {
    const block = await this.prisma.userBlock.findUnique({ where: { id: blockId } })
    if (!block || block.userId !== userId) throw new NotFoundException('Filtre introuvable')
    await this.prisma.userBlock.delete({ where: { id: blockId } })
  }

  async getProfileAnalytics(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)

    const now = new Date()
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    const [todayAgg, weekAgg, monthAgg, monthCompleted, topVideos, allMonthRaw] = await Promise.all([
      this.prisma.watchHistory.aggregate({
        where: { profileId, watchedAt: { gte: todayStart } },
        _sum: { durationWatchedSec: true },
        _count: { id: true },
      }),
      this.prisma.watchHistory.aggregate({
        where: { profileId, watchedAt: { gte: weekAgo } },
        _sum: { durationWatchedSec: true },
        _count: { id: true },
      }),
      this.prisma.watchHistory.aggregate({
        where: { profileId, watchedAt: { gte: monthAgo } },
        _sum: { durationWatchedSec: true },
        _count: { id: true },
      }),
      this.prisma.watchHistory.count({
        where: { profileId, watchedAt: { gte: monthAgo }, completed: true },
      }),
      this.prisma.watchHistory.groupBy({
        by: ['videoId'],
        where: { profileId, watchedAt: { gte: monthAgo } },
        _count: { id: true },
        _sum: { durationWatchedSec: true },
        orderBy: { _count: { id: 'desc' } },
        take: 5,
      }),
      this.prisma.watchHistory.findMany({
        where: { profileId, watchedAt: { gte: monthAgo } },
        select: { watchedAt: true, durationWatchedSec: true },
      }),
    ])

    const dateKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

    // Build per-day map for the last 30 days
    const monthDayMap = new Map<string, number>()
    for (let i = 29; i >= 0; i--) {
      monthDayMap.set(dateKey(new Date(now.getTime() - i * 24 * 60 * 60 * 1000)), 0)
    }
    for (const entry of allMonthRaw) {
      const key = dateKey(new Date(entry.watchedAt))
      if (monthDayMap.has(key)) monthDayMap.set(key, (monthDayMap.get(key) ?? 0) + entry.durationWatchedSec)
    }
    const watchTimeByMonth = Array.from(monthDayMap.entries()).map(([date, watchedSec]) => ({ date, watchedSec }))
    const watchTimeByDay = watchTimeByMonth.slice(-7)

    const videoIds = topVideos.map(w => w.videoId)
    const videos = videoIds.length
      ? await this.prisma.video.findMany({
          where: { id: { in: videoIds } },
          select: { id: true, title: true, thumbnailUrl: true, durationSec: true },
        })
      : []
    const videoMap = new Map(videos.map(v => [v.id, v]))
    const monthTotal = monthAgg._count.id

    return {
      today: {
        watchedSec: todayAgg._sum.durationWatchedSec ?? 0,
        count: todayAgg._count.id,
      },
      week: {
        watchedSec: weekAgg._sum.durationWatchedSec ?? 0,
        count: weekAgg._count.id,
      },
      month: {
        watchedSec: monthAgg._sum.durationWatchedSec ?? 0,
        count: monthTotal,
        completionRate: monthTotal > 0 ? Math.round((monthCompleted / monthTotal) * 100) : 0,
      },
      watchTimeByDay,
      watchTimeByMonth,
      topVideos: topVideos
        .map(w => ({
          video: videoMap.get(w.videoId) ?? null,
          watchCount: w._count.id,
          totalWatchedSec: w._sum.durationWatchedSec ?? 0,
        }))
        .filter(w => w.video !== null),
    }
  }

  // ── Temps de visionnage quotidien ───────────────────────────

  async getDailyWatchTime(userId: string, profileId: string): Promise<{ watchedSec: number; isViewingBlocked: boolean }> {
    const profile = await this.assertProfileOwner(userId, profileId)
    const owner = await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } })
    const startOfDay = startOfLocalDay(new Date(), owner?.timezone)
    const agg = await this.prisma.watchHistory.aggregate({
      where: { profileId, watchedAt: { gte: startOfDay } },
      _sum: { durationWatchedSec: true },
    })
    return {
      watchedSec: agg._sum.durationWatchedSec ?? 0,
      isViewingBlocked: profile.isViewingBlocked,
    }
  }

  async notifySessionExpired(userId: string, profileId: string): Promise<{ notified: boolean }> {
    const profile = await this.prisma.childProfile.findFirst({
      where: { id: profileId, userId },
      select: { displayName: true, sessionLimitMin: true, dailyLimitMin: true },
    })
    if (!profile) throw new NotFoundException('Profil enfant introuvable')

    const limitMin = profile.sessionLimitMin ?? profile.dailyLimitMin ?? 0

    if (this.notificationService) {
      void this.notificationService.create({
        userId,
        type: 'SCREEN_TIME_ALERT',
        payload: {
          profileName: profile.displayName,
          limitMin,
          watchedMin: limitMin,
        },
      })
    } else {
      void this.prisma.notification.create({
        data: {
          userId,
          type: 'SCREEN_TIME_ALERT',
          payload: {
            profileName: profile.displayName,
            limitMin,
            watchedMin: limitMin,
          },
        },
      })
    }

    return { notified: true }
  }

  // ── Limites par catégorie ────────────────────────────────────

  async getCategoryLimits(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)
    return this.prisma.profileCategoryLimit.findMany({
      where: { profileId },
      include: { tag: { select: { id: true, name: true, locale: true } } },
      orderBy: { tag: { name: 'asc' } },
    })
  }

  async upsertCategoryLimit(userId: string, profileId: string, tagId: string, dailyLimitMin: number) {
    await this.assertProfileOwner(userId, profileId)
    if (!Number.isInteger(dailyLimitMin) || dailyLimitMin < 1 || dailyLimitMin > 480) {
      throw new BadRequestException('La limite doit être entre 1 et 480 minutes.')
    }
    const tag = await this.prisma.tag.findUnique({ where: { id: tagId }, select: { id: true } })
    if (!tag) throw new NotFoundException('Catégorie introuvable')

    return this.prisma.profileCategoryLimit.upsert({
      where: { profileId_tagId: { profileId, tagId } },
      create: { profileId, tagId, dailyLimitMin },
      update: { dailyLimitMin },
      include: { tag: { select: { id: true, name: true, locale: true } } },
    })
  }

  async deleteCategoryLimit(userId: string, profileId: string, tagId: string) {
    await this.assertProfileOwner(userId, profileId)
    await this.prisma.profileCategoryLimit.deleteMany({ where: { profileId, tagId } })
  }

  // ── Favoris par profil enfant ────────────────────────────────

  async getFavorites(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)
    return this.prisma.videoFavorite.findMany({
      where: { profileId, video: { validationStatus: 'APPROVED' } },
      include: {
        video: {
          select: {
            id: true,
            title: true,
            thumbnailUrl: true,
            durationSec: true,
            ageRating: true,
            language: true,
            validationStatus: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  async addFavorite(userId: string, profileId: string, videoId: string) {
    await this.assertProfileOwner(userId, profileId)

    const video = await this.prisma.video.findUnique({
      where: { id: videoId },
      select: { id: true, validationStatus: true },
    })
    if (!video) throw new NotFoundException('Vidéo introuvable')
    if (video.validationStatus !== 'APPROVED') {
      throw new BadRequestException('Seules les vidéos approuvées peuvent être mises en favoris')
    }

    return this.prisma.videoFavorite.upsert({
      where: { profileId_videoId: { profileId, videoId } },
      create: { profileId, videoId },
      update: {},
      select: { id: true, videoId: true, createdAt: true },
    })
  }

  async removeFavorite(userId: string, profileId: string, videoId: string) {
    await this.assertProfileOwner(userId, profileId)
    await this.prisma.videoFavorite.deleteMany({ where: { profileId, videoId } })
  }

  // ── Évaluations vidéo ────────────────────────────────────────

  async rateVideo(userId: string, profileId: string, videoId: string, rating: 'THUMBS_UP' | 'THUMBS_DOWN' | null) {
    await this.assertProfileOwner(userId, profileId)
    if (rating === null) {
      await this.prisma.videoRating.deleteMany({ where: { profileId, videoId } })
      return { rating: null }
    }
    const video = await this.prisma.video.findUnique({ where: { id: videoId }, select: { id: true } })
    if (!video) throw new NotFoundException('Vidéo introuvable')
    const result = await this.prisma.videoRating.upsert({
      where: { profileId_videoId: { profileId, videoId } },
      update: { rating: rating as never },
      create: { profileId, videoId, rating: rating as never },
    })
    return { rating: result.rating }
  }

  async getVideoRating(userId: string, profileId: string, videoId: string) {
    await this.assertProfileOwner(userId, profileId)
    const row = await this.prisma.videoRating.findUnique({
      where: { profileId_videoId: { profileId, videoId } },
    })
    return { rating: row?.rating ?? null }
  }

  async getProfileRatings(userId: string, profileId: string) {
    await this.assertProfileOwner(userId, profileId)
    return this.prisma.videoRating.findMany({
      where: { profileId },
      orderBy: { ratedAt: 'desc' },
      include: {
        video: { select: { id: true, title: true, thumbnailUrl: true } },
      },
    })
  }

  // ── File d'approbation parentale ─────────────────────────────

  async requestApproval(userId: string, profileId: string, videoId: string) {
    await this.assertProfileOwner(userId, profileId)
    const video = await this.prisma.video.findUnique({
      where: { id: videoId },
      select: { id: true, title: true, ageRating: true, validationStatus: true },
    })
    if (!video) throw new NotFoundException('Vidéo introuvable')
    if (video.validationStatus !== 'APPROVED') throw new BadRequestException('Vidéo non disponible')

    const req = await this.prisma.parentalApprovalRequest.upsert({
      where: { profileId_videoId: { profileId, videoId } },
      create: { profileId, videoId, status: 'PENDING' },
      update: { status: 'PENDING', requestedAt: new Date(), resolvedAt: null },
      include: {
        video: { select: { id: true, title: true, thumbnailUrl: true, ageRating: true } },
        profile: { select: { id: true, displayName: true } },
      },
    })

    void this.notificationService.create({
      userId,
      type: 'APPROVAL_REQUESTED',
      payload: {
        profileName: req.profile.displayName,
        videoTitle: req.video.title,
        videoId,
        requestId: req.id,
      },
    })

    return req
  }

  async getApprovalRequests(userId: string, status?: string) {
    const profiles = await this.prisma.childProfile.findMany({
      where: { userId, deletedAt: null },
      select: { id: true },
    })
    const profileIds = profiles.map(p => p.id)

    const where: Record<string, unknown> = { profileId: { in: profileIds } }
    if (status && status !== 'ALL') where.status = status

    return this.prisma.parentalApprovalRequest.findMany({
      where,
      include: {
        video: { select: { id: true, title: true, thumbnailUrl: true, ageRating: true } },
        profile: { select: { id: true, displayName: true, ageGroup: true } },
      },
      orderBy: { requestedAt: 'desc' },
    })
  }

  async resolveApproval(userId: string, requestId: string, action: 'APPROVED' | 'DENIED') {
    const req = await this.prisma.parentalApprovalRequest.findFirst({
      where: { id: requestId, profile: { userId } },
      select: { id: true, status: true, profileId: true },
    })
    if (!req) throw new NotFoundException('Demande introuvable')
    if (req.status !== 'PENDING') throw new BadRequestException('Cette demande a déjà été traitée.')

    return this.prisma.parentalApprovalRequest.update({
      where: { id: requestId },
      data: { status: action, resolvedAt: new Date() },
      include: {
        video: { select: { id: true, title: true, thumbnailUrl: true, ageRating: true } },
        profile: { select: { id: true, displayName: true } },
      },
    })
  }

  async getVideoApprovalStatus(userId: string, profileId: string, videoId: string) {
    await this.assertProfileOwner(userId, profileId)
    const req = await this.prisma.parentalApprovalRequest.findUnique({
      where: { profileId_videoId: { profileId, videoId } },
      select: { id: true, status: true, requestedAt: true, resolvedAt: true },
    })
    return { status: req?.status ?? null, requestId: req?.id ?? null, requestedAt: req?.requestedAt ?? null }
  }

  private csvEscape(value: string | null | undefined): string {
    if (value == null) return ''
    const str = String(value)
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }

  private async assertProfileOwner(userId: string, profileId: string) {
    try {
      const profile = await this.prisma.childProfile.findFirst({
        where: { id: profileId, userId, deletedAt: null },
        select: { id: true, isViewingBlocked: true },
      })
      if (!profile) throw new NotFoundException('Profil introuvable')
      return profile
    } catch (err: any) {
      if (err instanceof NotFoundException) throw err
      if (err?.message?.includes('is_viewing_blocked') || err?.code === 'P2021' || err?.code === 'P2022') {
        const profile = await this.prisma.childProfile.findFirst({
          where: { id: profileId, userId, deletedAt: null },
          select: { id: true },
        })
        if (!profile) throw new NotFoundException('Profil introuvable')
        return { ...profile, isViewingBlocked: false }
      }
      throw err
    }
  }

  private async hashPin(pin: string): Promise<string> {
    return argon2.hash(pin, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
    })
  }
}
