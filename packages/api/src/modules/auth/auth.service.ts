import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  Logger,
} from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { ConfigService } from '@nestjs/config'
import { createHash, randomBytes } from 'crypto'
import * as argon2 from 'argon2'
import { authenticator } from 'otplib'
import { toDataURL } from 'qrcode'
import { PrismaService } from '../../common/prisma/prisma.service'
import { EmailService } from '../../common/email/email.service'
import { RedisTokenService } from '../../common/redis/redis-token.service'
import { isRedisReady } from '../../common/bull/bull.module'
import { RegisterDto } from './dto/register.dto'
import { PARENT_TOKEN_TTL_SEC, signParentToken } from '../../common/parent-token'

export interface ParentUnlockResult {
  verified: true
  parentToken: string
  expiresIn: number
}

/** Window during which a just-rotated refresh token may be replayed (lost response / concurrent client). */
export const REFRESH_REUSE_WINDOW_MS = 30_000

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly emailService: EmailService,
    private readonly tokenService: RedisTokenService,
  ) {}

  // ── Register & Email verification ───────────────────────────

  async register(rawDto: RegisterDto) {
    // L'e-mail est stocké normalisé : la connexion et le renvoi de validation le comparent en minuscules.
    const dto = { ...rawDto, email: rawDto.email.trim().toLowerCase() }
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } })
    if (existing) {
      if (this.isSuperAdminEmail(dto.email) || this.isModeratorEmail(dto.email)) {
        const passwordHash = await argon2.hash(dto.password, {
          type: argon2.argon2id,
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 1,
        })
        const updated = await this.prisma.user.update({
          where: { id: existing.id },
          data: {
            passwordHash,
            role: this.isSuperAdminEmail(dto.email) ? 'ADMIN' : 'MODERATOR',
            locale: dto.locale,
            status: 'ACTIVE',
            emailVerified: true,
            emailVerifiedAt: new Date(),
          },
          select: { id: true, email: true, role: true, status: true, locale: true, createdAt: true },
        })
        this.logger.log(`Admin/Moderator user password updated on register: ${updated.email} (${updated.role})`)
        return updated
      }
      throw new ConflictException('Un compte avec cet email existe déjà')
    }

    const assignedRole = this.isSuperAdminEmail(dto.email)
      ? 'ADMIN'
      : this.isModeratorEmail(dto.email)
        ? 'MODERATOR'
        : dto.role

    const isAutoVerified = this.isSuperAdminEmail(dto.email) || this.isModeratorEmail(dto.email)

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    })

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash,
        role: assignedRole,
        locale: dto.locale,
        status: isAutoVerified ? 'ACTIVE' : 'PENDING',
        emailVerified: isAutoVerified,
        ...(isAutoVerified ? { emailVerifiedAt: new Date() } : {}),
      },
      select: { id: true, email: true, role: true, status: true, locale: true, createdAt: true },
    })

    let emailSent = true
    if (!isAutoVerified) {
      try {
        await this.sendVerificationEmail(user.id, dto.email, dto.locale)
      } catch (err) {
        emailSent = false
        this.logger.error(`Failed to send verification email to ${dto.email}: ${err instanceof Error ? err.message : err}`)
      }
    }
    this.logger.log(`New user registered: ${user.email} (${user.role}) - emailSent: ${emailSent}`)
    return { ...user, emailSent }
  }

  async sendVerificationEmail(userId: string, email: string, locale = 'fr') {
    const token = await this.tokenService.createEmailVerificationToken(userId)
    await this.emailService.sendVerificationEmail(email, token, locale)
  }

  async verifyEmail(token: string) {
    const userId = await this.tokenService.consumeEmailVerificationToken(token)
    if (!userId) {
      const diag = await this.tokenService.diagnoseEmailVerificationToken?.(token)
      if (diag?.reason === 'EXPIRED') {
        throw new BadRequestException({
          message: 'Ce lien de confirmation a expiré. Demandez un nouvel e-mail de confirmation.',
          code: 'TOKEN_EXPIRED',
        })
      }
      if (diag?.reason === 'USED' && diag.userId) {
        const owner = await this.prisma.user.findUnique({
          where: { id: diag.userId },
          select: { status: true, emailVerified: true },
        })
        if (owner?.status === 'ACTIVE' && owner.emailVerified) {
          throw new BadRequestException({
            message: 'Ce compte est déjà activé. Vous pouvez vous connecter.',
            code: 'ACCOUNT_ALREADY_ACTIVE',
          })
        }
        throw new BadRequestException({
          message: 'Ce lien a été remplacé par un e-mail plus récent. Utilisez le dernier e-mail reçu ou demandez-en un nouveau.',
          code: 'TOKEN_INVALID',
        })
      }
      throw new BadRequestException({ message: 'Token invalide ou expiré', code: 'TOKEN_INVALID' })
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { status: 'ACTIVE', emailVerified: true, emailVerifiedAt: new Date() },
    })
    return { verified: true }
  }

  async resendVerification({ email, authHeader }: { email?: string; authHeader?: string }): Promise<{ sent: boolean; alreadyVerified?: boolean; cooldownSec?: number }> {
    let userId: string | undefined
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const token = authHeader.substring(7)
        const payload = this.jwtService.verify<{ sub: string }>(token, {
          secret: this.config.get<string>('JWT_ACCESS_SECRET'),
        })
        userId = payload.sub
      } catch {
        // Ignorer si token invalide ou expiré
      }
    }

    let user = null
    if (userId) {
      user = await this.prisma.user.findUnique({
        where: { id: userId, deletedAt: null },
        select: { id: true, email: true, locale: true, emailVerified: true, status: true },
      })
    } else if (email) {
      user = await this.prisma.user.findUnique({
        where: { email: email.trim().toLowerCase(), deletedAt: null },
        select: { id: true, email: true, locale: true, emailVerified: true, status: true },
      })
    }

    if (!user) {
      return { sent: true }
    }

    if (user.emailVerified && user.status !== 'PENDING') {
      return { sent: true, alreadyVerified: true }
    }

    // Per-account rate limit: 60s cooldown + max 5 sends per hour
    const redis = this.tokenService?.['redis']
    if (isRedisReady(redis)) {
      try {
        const cooldownKey = `resend_verify_cd:${user.id}`
        const ttl = typeof redis.ttl === 'function' ? await redis.ttl(cooldownKey) : -2
        if (ttl > 0) {
          throw new HttpException(
            {
              message: `Veuillez patienter ${ttl} seconde${ttl > 1 ? 's' : ''} avant de renvoyer l’e-mail d’activation.`,
              code: 'RESEND_RATE_LIMITED',
              retryAfterSec: ttl,
            },
            HttpStatus.TOO_MANY_REQUESTS,
          )
        }
        const hourlyKey = `resend_verify_hr:${user.id}`
        const countRaw = await redis.get(hourlyKey)
        const count = countRaw ? Number(countRaw) : 0
        if (count >= 5) {
          throw new HttpException(
            {
              message: 'Trop de demandes de renvoi. Réessayez dans une heure.',
              code: 'RESEND_RATE_LIMITED',
              retryAfterSec: 3600,
            },
            HttpStatus.TOO_MANY_REQUESTS,
          )
        }
      } catch (err) {
        if (err instanceof HttpException) throw err
      }
    }

    try {
      await this.sendVerificationEmail(user.id, user.email, user.locale)
      if (isRedisReady(redis)) {
        await redis.setex(`resend_verify_cd:${user.id}`, 60, '1').catch(() => {})
        const hourlyKey = `resend_verify_hr:${user.id}`
        const currentRaw = await redis.get(hourlyKey).catch(() => null)
        const nextCount = (currentRaw ? Number(currentRaw) : 0) + 1
        await redis.setex(hourlyKey, 3600, String(nextCount)).catch(() => {})
      }
      return { sent: true }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.error(`Failed to resend verification email to ${user.email}: ${msg}`)
      throw new BadRequestException("Impossible d'envoyer l'email de vérification pour le moment. Veuillez vérifier la configuration ou réessayer.")
    }
  }

  private isSuperAdminEmail(email: string): boolean {
    return email.trim().toLowerCase() === 'bouaziziw@gmail.com'
  }

  private isModeratorEmail(email: string): boolean {
    return email.trim().toLowerCase() === 'welidbouazizi@gmail.com'
  }

  // ── Login ────────────────────────────────────────────────────

  async validateUser(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase()
    const redis = this.tokenService?.['redis']
    const lockKey = `login_lock:${normalizedEmail}`
    const failKey = `login_fail:${normalizedEmail}`

    if (isRedisReady(redis)) {
      try {
        const locked = await redis.get(lockKey)
        if (locked) {
          throw new HttpException(
            'Trop de tentatives de connexion échouées. Compte temporairement verrouillé pendant 15 minutes.',
            HttpStatus.TOO_MANY_REQUESTS,
          )
        }
      } catch (err) {
        if (err instanceof HttpException) throw err
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail, deletedAt: null },
      select: { id: true, email: true, role: true, status: true, passwordHash: true, emailVerified: true, twoFactorEnabled: true },
    })
    if (!user || !user.passwordHash) return null
    const valid = await argon2.verify(user.passwordHash, password)
    if (!valid) {
      if (isRedisReady(redis)) {
        try {
          const failsRaw = await redis.get(failKey)
          const fails = (failsRaw ? Number(failsRaw) : 0) + 1
          await redis.setex(failKey, 900, String(fails))
          if (fails >= 5) {
            await redis.setex(lockKey, 900, '1')
          }
        } catch {
          // Ignore Redis error
        }
      }
      return null
    }

    if (isRedisReady(redis)) {
      await redis.del(failKey, lockKey).catch(() => {})
    }

    if (this.isSuperAdminEmail(user.email) && (user.role !== 'ADMIN' || !user.emailVerified || user.status !== 'ACTIVE')) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { role: 'ADMIN', status: 'ACTIVE', emailVerified: true, emailVerifiedAt: new Date() },
      })
      user.role = 'ADMIN'
      user.emailVerified = true
      user.status = 'ACTIVE'
    } else if (this.isModeratorEmail(user.email) && (user.role !== 'MODERATOR' && user.role !== 'ADMIN')) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { role: 'MODERATOR', status: 'ACTIVE', emailVerified: true, emailVerifiedAt: new Date() },
      })
      user.role = 'MODERATOR'
      user.emailVerified = true
      user.status = 'ACTIVE'
    }

    if (user.status === 'SUSPENDED') {
      throw new ForbiddenException('Ce compte a été suspendu.')
    }

    if (user.status === 'PENDING' || !user.emailVerified) {
      throw new ForbiddenException({
        message: "Votre compte est en attente d'activation. Cliquez sur le lien reçu par e-mail ou demandez un nouvel e-mail d'activation.",
        code: 'ACCOUNT_PENDING',
      })
    }

    const { passwordHash: _, ...result } = user
    return result
  }

  private async verifyAccountPassword(userId: string, password: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null },
      select: { passwordHash: true },
    })
    return Boolean(user?.passwordHash && await argon2.verify(user.passwordHash, password))
  }

  /** Jeton de déverrouillage du mode parent (courte durée), exigé par `ParentModeGuard`. */
  private parentUnlocked(userId: string): ParentUnlockResult {
    const secret = this.config.get<string>('jwt.accessSecret') ?? ''
    return { verified: true, parentToken: signParentToken(userId, secret), expiresIn: PARENT_TOKEN_TTL_SEC }
  }

  async verifyParentPassword(userId: string, passwordOrPin: string): Promise<ParentUnlockResult> {
    // 1. Vérifier si c'est le mot de passe principal du compte
    if (await this.verifyAccountPassword(userId, passwordOrPin)) {
      return this.parentUnlocked(userId)
    }

    // 2. Vérifier si c'est le code PIN parent configuré
    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null },
      select: { parentPinHash: true },
    })
    if (user?.parentPinHash && (await argon2.verify(user.parentPinHash, passwordOrPin))) {
      return this.parentUnlocked(userId)
    }

    // Le PIN d'un profil enfant ne déverrouille JAMAIS le mode parent : l'enfant le connaît.
    throw new UnauthorizedException('Mot de passe ou code PIN incorrect')
  }

  async setParentPin(userId: string, password: string, pin: string): Promise<{ configured: true }> {
    if (!(await this.verifyAccountPassword(userId, password))) {
      throw new UnauthorizedException('Le mot de passe du compte est incorrect')
    }
    const parentPinHash = await argon2.hash(pin, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    })
    await this.prisma.user.update({
      where: { id: userId },
      data: { parentPinHash },
    })
    return { configured: true }
  }

  async changePassword(userId: string, currentPassword?: string, newPassword?: string): Promise<{ success: true; message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null },
      select: { id: true, passwordHash: true },
    })
    if (!user) throw new NotFoundException('Utilisateur introuvable')

    if (user.passwordHash) {
      if (!currentPassword) {
        throw new BadRequestException('Le mot de passe actuel est requis')
      }
      const valid = await argon2.verify(user.passwordHash, currentPassword)
      if (!valid) {
        throw new BadRequestException('Le mot de passe actuel est incorrect')
      }
    }

    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException('Le nouveau mot de passe doit comporter au moins 8 caractères')
    }

    if (currentPassword && currentPassword === newPassword) {
      throw new BadRequestException('Le nouveau mot de passe doit être différent de l’actuel')
    }

    const passwordHash = await argon2.hash(newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    })

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    })

    return { success: true, message: 'Mot de passe modifié avec succès' }
  }

  async verifyParentPin(userId: string, pin: string): Promise<ParentUnlockResult> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null },
      select: { parentPinHash: true },
    })
    if (!user?.parentPinHash || !(await argon2.verify(user.parentPinHash, pin))) {
      throw new UnauthorizedException('Code PIN incorrect')
    }
    return this.parentUnlocked(userId)
  }

  async login(userId: string, email: string, role: string, fingerprint: string) {
    if (this.isSuperAdminEmail(email) && role !== 'ADMIN') {
      await this.prisma.user.update({
        where: { id: userId },
        data: { role: 'ADMIN', emailVerified: true },
      })
      role = 'ADMIN'
    } else if (this.isModeratorEmail(email) && role !== 'MODERATOR' && role !== 'ADMIN') {
      await this.prisma.user.update({
        where: { id: userId },
        data: { role: 'MODERATOR', emailVerified: true },
      })
      role = 'MODERATOR'
    }
    const accessToken = this.jwtService.sign({ sub: userId, email, role })
    const refreshToken = await this.generateRefreshToken(userId, fingerprint)
    return { accessToken, refreshToken }
  }

  async refreshTokens(tokenHash: string, fingerprint: string) {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: { select: { id: true, email: true, role: true, status: true, emailVerified: true, deletedAt: true } },
      },
    })

    // A token revoked by *rotation* a few seconds ago is a retry whose response was lost (mobile
    // timeout) or a concurrent tab/device: serve it again instead of logging the user out.
    const isRecentRotation = Boolean(
      stored?.revokedAt
      && stored.rotatedAt
      && Date.now() - stored.rotatedAt.getTime() <= REFRESH_REUSE_WINDOW_MS,
    )

    if (!stored || (stored.revokedAt && !isRecentRotation) || stored.expiresAt < new Date() || stored.user.deletedAt) {
      throw new UnauthorizedException('Session expirée, reconnectez-vous')
    }

    if (stored.user.status === 'PENDING' || stored.user.status === 'SUSPENDED') {
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      })
      throw new UnauthorizedException('Session expirée, reconnectez-vous')
    }

    if (stored.fingerprint && stored.fingerprint !== fingerprint) {
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      })
      throw new UnauthorizedException('Session compromise, reconnectez-vous')
    }

    if (!isRecentRotation) {
      const now = new Date()
      await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: now, rotatedAt: now } })
    }
    const { user } = stored
    if (this.isSuperAdminEmail(user.email) && user.role !== 'ADMIN') {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { role: 'ADMIN', emailVerified: true },
      })
      user.role = 'ADMIN'
    } else if (this.isModeratorEmail(user.email) && user.role !== 'MODERATOR' && user.role !== 'ADMIN') {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { role: 'MODERATOR', emailVerified: true },
      })
      user.role = 'MODERATOR'
    }
    const accessToken = this.jwtService.sign({ sub: user.id, email: user.email, role: user.role })
    const newRefreshToken = await this.generateRefreshToken(user.id, fingerprint)
    return { accessToken, refreshToken: newRefreshToken }
  }

  async revokeRefreshToken(tokenHash: string) {
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash }, select: { userId: true } })
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    // An explicit logout must also end the rotation grace of this user's recently rotated tokens,
    // otherwise a stolen predecessor could be replayed for REFRESH_REUSE_WINDOW_MS after the logout.
    if (stored) await this.clearRotationGrace(stored.userId)
  }

  /** Makes every recently rotated token of the user non-replayable (explicit security revocation). */
  private async clearRotationGrace(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, rotatedAt: { not: null } },
      data: { rotatedAt: null },
    })
  }

  // ── Password reset ────────────────────────────────────────────

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email, deletedAt: null },
      select: { id: true, locale: true },
    })
    // Pas de feedback d'existence (prévention énumération email)
    if (!user) return

    const token = await this.tokenService.createPasswordResetToken(user.id)
    try {
      await this.emailService.sendPasswordResetEmail(email, token, user.locale)
    } catch (err) {
      this.logger.error(`Failed to send password reset email to ${email}: ${err instanceof Error ? err.message : err}`)
    }
  }

  async resetPassword(token: string, newPassword: string) {
    const userId = await this.tokenService.consumePasswordResetToken(token)
    if (!userId) throw new BadRequestException('Token invalide ou expiré')

    const passwordHash = await argon2.hash(newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    })

    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } })
    // Révoque toutes les sessions existantes
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    // Tokens rotated moments ago are already revoked, so the call above skips them: end their grace too.
    await this.clearRotationGrace(userId)
    return { reset: true }
  }

  // ── 2FA TOTP ─────────────────────────────────────────────────

  async initTotp(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, twoFactorEnabled: true },
    })
    if (!user) throw new NotFoundException('Utilisateur introuvable')
    if (user.twoFactorEnabled) throw new BadRequestException('La 2FA est déjà activée')

    const secret = authenticator.generateSecret()
    const appName = this.config.get<string>('TOTP_APP_NAME', 'NourPlay')
    const otpauth = authenticator.keyuri(user.email, appName, secret)
    const qrCode = await toDataURL(otpauth)

    // Stocke le secret temporaire en Redis (TTL 10 min, pas encore validé)
    await this.tokenService['redis'].setex(`totp_setup:${userId}`, 600, secret)

    return { secret, qrCode, otpauth }
  }

  async enableTotp(userId: string, code: string) {
    const secret = await this.tokenService['redis'].get(`totp_setup:${userId}`)
    if (!secret) throw new BadRequestException('Aucune configuration 2FA en cours. Recommencez.')

    const valid = authenticator.verify({ token: code, secret })
    if (!valid) throw new UnauthorizedException('Code TOTP incorrect')

    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorEnabled: true, twoFactorSecret: secret },
    })
    await this.tokenService['redis'].del(`totp_setup:${userId}`)
    return { enabled: true }
  }

  async verifyTotp(userId: string, code: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { twoFactorEnabled: true, twoFactorSecret: true },
    })
    if (!user?.twoFactorEnabled || !user.twoFactorSecret) {
      throw new BadRequestException('2FA non activée')
    }
    return authenticator.verify({ token: code, secret: user.twoFactorSecret })
  }

  async disableTotp(userId: string, code: string) {
    const valid = await this.verifyTotp(userId, code)
    if (!valid) throw new UnauthorizedException('Code TOTP incorrect')

    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorEnabled: false, twoFactorSecret: null },
    })
    return { disabled: true }
  }

  // ── Magic link ───────────────────────────────────────────────

  async requestMagicLink(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email, deletedAt: null },
      select: { id: true, locale: true },
    })
    // Réponse identique si l'email n'existe pas (prévention énumération)
    if (!user) return

    const token = await this.tokenService.createMagicLinkToken(email)
    try {
      await this.emailService.sendMagicLinkEmail(email, token, user.locale)
    } catch (err) {
      this.logger.error(`Failed to send magic link email to ${email}: ${err instanceof Error ? err.message : err}`)
    }
  }

  async loginWithMagicLink(token: string, fingerprint: string) {
    const email = await this.tokenService.consumeMagicLinkToken(token)
    if (!email) throw new UnauthorizedException('Lien invalide ou expiré')

    const shouldBeAdmin = this.isSuperAdminEmail(email)
    const shouldBeModerator = this.isModeratorEmail(email)
    let user = await this.prisma.user.findUnique({
      where: { email, deletedAt: null },
      select: { id: true, email: true, role: true, status: true, emailVerified: true },
    })

    if (!user) {
      // Création automatique d'un compte si l'email est inconnu (premier usage magic link)
      const role = shouldBeAdmin ? 'ADMIN' : (shouldBeModerator ? 'MODERATOR' : 'PARENT')
      user = await this.prisma.user.create({
        data: { email, role, status: 'ACTIVE', emailVerified: true, emailVerifiedAt: new Date() },
        select: { id: true, email: true, role: true, status: true, emailVerified: true },
      })
      this.logger.log(`New account created via magic link: ${email}`)
    } else {
      if (user.status === 'SUSPENDED') {
        throw new ForbiddenException('Ce compte a été suspendu.')
      }
      const updateData: { status?: 'ACTIVE'; emailVerified?: boolean; emailVerifiedAt?: Date; role?: 'ADMIN' | 'MODERATOR' } = {}
      if (!user.emailVerified || user.status === 'PENDING') {
        updateData.status = 'ACTIVE'
        updateData.emailVerified = true
        updateData.emailVerifiedAt = new Date()
      }
      if (shouldBeAdmin && user.role !== 'ADMIN') {
        updateData.role = 'ADMIN'
        user.role = 'ADMIN'
      } else if (shouldBeModerator && user.role !== 'MODERATOR' && user.role !== 'ADMIN') {
        updateData.role = 'MODERATOR'
        user.role = 'MODERATOR'
      }
      if (Object.keys(updateData).length > 0) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: updateData,
        })
      }
    }

    return this.login(user.id, user.email, user.role, fingerprint)
  }

  // ── OAuth helpers ─────────────────────────────────────────────

  async findOrCreateOAuthUser(profile: { googleId: string; email: string; locale?: string }) {
    let user = await this.prisma.user.findFirst({
      where: { OR: [{ googleId: profile.googleId }, { email: profile.email }], deletedAt: null },
      select: { id: true, email: true, role: true, googleId: true },
    })

    const shouldBeAdmin = this.isSuperAdminEmail(profile.email)
    const shouldBeModerator = this.isModeratorEmail(profile.email)

    if (!user) {
      const role = shouldBeAdmin ? 'ADMIN' : (shouldBeModerator ? 'MODERATOR' : 'PARENT')
      user = await this.prisma.user.create({
        data: {
          email: profile.email,
          googleId: profile.googleId,
          role,
          locale: profile.locale ?? 'fr',
          status: 'ACTIVE',
          emailVerified: true,
          emailVerifiedAt: new Date(),
        },
        select: { id: true, email: true, role: true, googleId: true },
      })
    } else {
      const updateData: { googleId?: string; status?: 'ACTIVE'; emailVerified?: boolean; role?: 'ADMIN' | 'MODERATOR' } = {}
      if (!user.googleId) {
        updateData.googleId = profile.googleId
        updateData.status = 'ACTIVE'
        updateData.emailVerified = true
      }
      if (shouldBeAdmin && user.role !== 'ADMIN') {
        updateData.role = 'ADMIN'
        updateData.emailVerified = true
      } else if (shouldBeModerator && user.role !== 'MODERATOR' && user.role !== 'ADMIN') {
        updateData.role = 'MODERATOR'
        updateData.emailVerified = true
      }
      if (Object.keys(updateData).length > 0) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: updateData,
          select: { id: true, email: true, role: true, googleId: true },
        })
      }
    }

    return user
  }

  // ── Helpers ───────────────────────────────────────────────────

  buildFingerprint(userAgent: string, _ip?: string): string {
    // Rely on normalized User-Agent to keep sessions stable across dynamic mobile/home IP switches (Wi-Fi <-> 4G/5G, IPv6)
    const normalizedUa = (userAgent || 'unknown').trim().toLowerCase()
    return createHash('sha256').update(normalizedUa).digest('hex')
  }

  private async generateRefreshToken(userId: string, fingerprint: string): Promise<string> {
    const rawToken = randomBytes(48).toString('hex')
    const tokenHash = createHash('sha256').update(rawToken).digest('hex')
    const ttl = this.config.get<number>('jwt.refreshTtl', 2592000) // 30 days sliding window

    await this.prisma.refreshToken.create({
      data: { userId, tokenHash, fingerprint, expiresAt: new Date(Date.now() + ttl * 1000) },
    })
    return rawToken
  }
}
