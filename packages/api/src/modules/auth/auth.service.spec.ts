import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ConflictException, UnauthorizedException } from '@nestjs/common'
import { AuthService } from './auth.service'
import { UserRole } from '@nourplay/db'

vi.mock('argon2', () => ({
  hash: vi.fn().mockResolvedValue('$argon2id$hashed'),
  verify: vi.fn().mockResolvedValue(true),
  argon2id: 2,
}))

const makePrisma = () => ({
  user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
  refreshToken: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  childProfile: { findMany: vi.fn().mockResolvedValue([]) },
})

const makeJwt = () => ({
  sign: vi.fn().mockReturnValue('mock_access_token'),
  verify: vi.fn().mockReturnValue({ sub: 'mock_user_id' }),
})

const makeConfig = () => ({
  get: vi.fn((key: string, def?: unknown) => {
    const map: Record<string, unknown> = {
      'jwt.accessSecret': 'test-secret-32-chars-minimum-ok',
      'jwt.refreshTtl': 604800,
    }
    return map[key] ?? def
  }),
})

const makeEmailService = () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
})

const makeTokenService = () => ({
  createEmailVerificationToken: vi.fn().mockResolvedValue('test-verify-token'),
  consumeEmailVerificationToken: vi.fn().mockResolvedValue(null),
  createPasswordResetToken: vi.fn().mockResolvedValue('test-reset-token'),
  consumePasswordResetToken: vi.fn().mockResolvedValue(null),
  redis: {
    setex: vi.fn().mockResolvedValue('OK'),
    get: vi.fn().mockResolvedValue(null),
    del: vi.fn().mockResolvedValue(1),
  },
})

describe('AuthService', () => {
  let service: AuthService
  let prisma: ReturnType<typeof makePrisma>
  let jwt: ReturnType<typeof makeJwt>
  let config: ReturnType<typeof makeConfig>
  let emailService: ReturnType<typeof makeEmailService>
  let tokenService: ReturnType<typeof makeTokenService>

  beforeEach(async () => {
    vi.clearAllMocks()
    const argon2 = await import('argon2')
    vi.mocked(argon2.verify).mockResolvedValue(true)
    prisma = makePrisma()
    jwt = makeJwt()
    config = makeConfig()
    emailService = makeEmailService()
    tokenService = makeTokenService()
    service = new AuthService(
      prisma as never,
      jwt as never,
      config as never,
      emailService as never,
      tokenService as never,
    )
  })

  describe('register', () => {
    it('crée un utilisateur si l\'email est disponible', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      prisma.user.create.mockResolvedValue({
        id: 'uuid-1', email: 'test@example.com', role: UserRole.PARENT, locale: 'fr', createdAt: new Date(),
      })

      const result = await service.register({
        email: 'test@example.com', password: 'TestPassword1!', role: UserRole.PARENT, locale: 'fr',
      })

      expect(result.email).toBe('test@example.com')
      expect(prisma.user.create).toHaveBeenCalledOnce()
    })

    it('normalise l\'e-mail en minuscules à l\'inscription (sinon la connexion échoue)', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      prisma.user.create.mockResolvedValue({
        id: 'uuid-1', email: 'parent@example.com', role: UserRole.PARENT, locale: 'fr', createdAt: new Date(),
      })

      await service.register({ email: '  Parent@Example.COM ', password: 'TestPassword1!', role: UserRole.PARENT, locale: 'fr' })

      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: 'parent@example.com' } })
      expect(prisma.user.create.mock.calls[0][0].data.email).toBe('parent@example.com')
      expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('parent@example.com', 'test-verify-token', 'fr')
    })

    it('envoie un email de vérification après la création', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      prisma.user.create.mockResolvedValue({
        id: 'uuid-1', email: 'test@example.com', role: UserRole.PARENT, locale: 'fr', createdAt: new Date(),
      })

      await service.register({ email: 'test@example.com', password: 'TestPassword1!', role: UserRole.PARENT, locale: 'fr' })

      expect(tokenService.createEmailVerificationToken).toHaveBeenCalledWith('uuid-1')
      expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('test@example.com', 'test-verify-token', 'fr')
    })

    it('lève ConflictException si l\'email existe déjà', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'existing-id' })

      await expect(
        service.register({ email: 'dup@example.com', password: 'TestPassword1!', role: UserRole.PARENT, locale: 'fr' }),
      ).rejects.toThrow(ConflictException)

      expect(prisma.user.create).not.toHaveBeenCalled()
    })

    // Sécurité : l'inscription ne doit jamais prendre le contrôle d'un compte privilégié existant
    // ni créer un compte privilégié activé sans validation de l'e-mail.
    it('ne réinitialise jamais le mot de passe d\'un compte admin configuré (pas de prise de contrôle)', async () => {
      process.env.ADMIN_EMAILS = 'root@example.com'
      try {
        prisma.user.findUnique.mockResolvedValue({ id: 'admin-id', role: 'ADMIN' })
        await expect(
          service.register({ email: 'Root@Example.com', password: 'AttackerPass1!', role: UserRole.PARENT, locale: 'fr' }),
        ).rejects.toThrow(ConflictException)
        expect(prisma.user.update).not.toHaveBeenCalled()
        expect(prisma.user.create).not.toHaveBeenCalled()
      } finally {
        delete process.env.ADMIN_EMAILS
      }
    })

    it('crée un compte à l\'e-mail privilégié en PARENT / PENDING, sans activation automatique', async () => {
      process.env.ADMIN_EMAILS = 'root@example.com'
      try {
        prisma.user.findUnique.mockResolvedValue(null)
        prisma.user.create.mockResolvedValue({ id: 'u1', email: 'root@example.com', role: 'PARENT', status: 'PENDING' })
        await service.register({ email: 'root@example.com', password: 'TestPassword1!', role: UserRole.PARENT, locale: 'fr' })
        const data = prisma.user.create.mock.calls[0][0].data
        expect(data.role).toBe('PARENT')
        expect(data.status).toBe('PENDING')
        expect(data.emailVerified).toBe(false)
      } finally {
        delete process.env.ADMIN_EMAILS
      }
    })
  })

  describe('verifyEmail', () => {
    it('marque l\'email comme vérifié avec un token valide', async () => {
      tokenService.consumeEmailVerificationToken.mockResolvedValue('uuid-1')
      prisma.user.update.mockResolvedValue({})

      const result = await service.verifyEmail('valid-token')

      expect(result).toEqual({ verified: true })
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'uuid-1' },
        data: expect.objectContaining({ emailVerified: true }),
      })
    })

    it('lève BadRequestException si le token est invalide', async () => {
      tokenService.consumeEmailVerificationToken.mockResolvedValue(null)

      await expect(service.verifyEmail('invalid-token')).rejects.toThrow('Token invalide ou expiré')
    })

    it('signale un lien expiré avec le code TOKEN_EXPIRED', async () => {
      tokenService.consumeEmailVerificationToken.mockResolvedValue(null)
      tokenService.diagnoseEmailVerificationToken = vi.fn().mockResolvedValue({ reason: 'EXPIRED', userId: 'uuid-1' })

      await expect(service.verifyEmail('old')).rejects.toMatchObject({ response: { code: 'TOKEN_EXPIRED' } })
    })

    it('signale un compte déjà activé avec ACCOUNT_ALREADY_ACTIVE', async () => {
      tokenService.consumeEmailVerificationToken.mockResolvedValue(null)
      tokenService.diagnoseEmailVerificationToken = vi.fn().mockResolvedValue({ reason: 'USED', userId: 'uuid-1' })
      prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', emailVerified: true })

      await expect(service.verifyEmail('used')).rejects.toMatchObject({ response: { code: 'ACCOUNT_ALREADY_ACTIVE' } })
    })

    it('un lien remplacé par un renvoi (compte encore inactif) est TOKEN_INVALID', async () => {
      tokenService.consumeEmailVerificationToken.mockResolvedValue(null)
      tokenService.diagnoseEmailVerificationToken = vi.fn().mockResolvedValue({ reason: 'USED', userId: 'uuid-1' })
      prisma.user.findUnique.mockResolvedValue({ status: 'PENDING', emailVerified: false })

      await expect(service.verifyEmail('superseded')).rejects.toMatchObject({ response: { code: 'TOKEN_INVALID' } })
    })
  })

  describe('validateUser', () => {
    it('retourne l\'utilisateur sans passwordHash si credentials valides', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'uuid-1', email: 'test@example.com', role: UserRole.PARENT,
        passwordHash: '$argon2id$hashed', emailVerified: true,
      })

      const result = await service.validateUser('test@example.com', 'correct')
      expect(result?.email).toBe('test@example.com')
      expect(result).not.toHaveProperty('passwordHash')
    })

    it('retourne null si l\'utilisateur n\'existe pas', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      expect(await service.validateUser('unknown@example.com', 'any')).toBeNull()
    })

    it('retourne null si argon2.verify retourne false', async () => {
      const argon2 = await import('argon2')
      vi.mocked(argon2.verify).mockResolvedValueOnce(false)
      prisma.user.findUnique.mockResolvedValue({
        id: 'uuid-1', email: 'test@example.com', role: UserRole.PARENT,
        passwordHash: '$argon2id$hashed', emailVerified: true,
      })
      expect(await service.validateUser('test@example.com', 'wrong')).toBeNull()
    })
  })

  describe('setParentPin', () => {
    it('vérifie le mot de passe puis enregistre uniquement le hash du PIN', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: '$argon2id$hashed' })
      prisma.user.update.mockResolvedValue({})

      await expect(service.setParentPin('uuid-1', 'correct', '123456')).resolves.toEqual({ configured: true })
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'uuid-1', deletedAt: null },
        select: { passwordHash: true },
      })
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'uuid-1' },
        data: { parentPinHash: '$argon2id$hashed' },
      })
    })

    it('refuse un compte sans mot de passe ou un mot de passe incorrect', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: null })
      await expect(service.setParentPin('uuid-1', 'wrong', '123456')).rejects.toThrow(UnauthorizedException)

      prisma.user.findUnique.mockResolvedValue({ passwordHash: '$argon2id$hashed' })
      const argon2 = await import('argon2')
      vi.mocked(argon2.verify).mockResolvedValueOnce(false)
      await expect(service.setParentPin('uuid-1', 'wrong', '123456')).rejects.toThrow(UnauthorizedException)
      expect(prisma.user.update).not.toHaveBeenCalled()
    })
  })

  describe('verifyParentPassword', () => {
    it('valide le mot de passe du compte', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: '$argon2id$hashed' })

      await expect(service.verifyParentPassword('uuid-1', 'correct')).resolves.toMatchObject({
        verified: true,
        parentToken: expect.any(String),
        expiresIn: 900,
      })
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'uuid-1', deletedAt: null },
        select: { passwordHash: true },
      })
    })

    it('refuse un compte sans mot de passe ou un mot de passe incorrect', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: null, parentPinHash: null })
      await expect(service.verifyParentPassword('uuid-1', 'wrong')).rejects.toThrow(UnauthorizedException)

      prisma.user.findUnique.mockResolvedValue({ passwordHash: '$argon2id$hashed', parentPinHash: null })
      const argon2 = await import('argon2')
      vi.mocked(argon2.verify).mockResolvedValueOnce(false)
      await expect(service.verifyParentPassword('uuid-1', 'wrong')).rejects.toThrow(UnauthorizedException)
    })

    it('accepte le code PIN parent comme mot de passe de secours', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce({ passwordHash: '$argon2id$wrong' })
        .mockResolvedValueOnce({ parentPinHash: '$argon2id$pin' })
      const argon2 = await import('argon2')
      vi.mocked(argon2.verify)
        .mockResolvedValueOnce(false) // passwordHash check fails
        .mockResolvedValueOnce(true)  // parentPinHash check succeeds

      await expect(service.verifyParentPassword('uuid-1', '1234')).resolves.toMatchObject({ verified: true })
    })

    it('refuse le PIN d\'un profil enfant : un enfant ne doit pas pouvoir ouvrir le mode parent', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: '$argon2id$x', parentPinHash: null })
      prisma.childProfile.findMany.mockResolvedValue([{ pinHash: '$argon2id$child' }])
      const argon2 = await import('argon2')
      // Même si le PIN correspondait au hash de l'enfant, aucune vérification n'est faite contre lui.
      vi.mocked(argon2.verify).mockResolvedValue(false)
      vi.mocked(argon2.verify).mockResolvedValueOnce(false)

      await expect(service.verifyParentPassword('uuid-1', '0000')).rejects.toThrow(UnauthorizedException)
      expect(prisma.childProfile.findMany).not.toHaveBeenCalled()
    })
  })

  describe('verifyParentPin', () => {
    it('valide le PIN depuis son hash', async () => {
      prisma.user.findUnique.mockResolvedValue({ parentPinHash: '$argon2id$hashed' })

      await expect(service.verifyParentPin('uuid-1', '123456')).resolves.toMatchObject({
        verified: true,
        parentToken: expect.any(String),
      })
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'uuid-1', deletedAt: null },
        select: { parentPinHash: true },
      })
    })

    it('refuse un PIN non configuré ou incorrect', async () => {
      prisma.user.findUnique.mockResolvedValue({ parentPinHash: null })
      await expect(service.verifyParentPin('uuid-1', '123456')).rejects.toThrow(UnauthorizedException)

      prisma.user.findUnique.mockResolvedValue({ parentPinHash: '$argon2id$hashed' })
      const argon2 = await import('argon2')
      vi.mocked(argon2.verify).mockResolvedValueOnce(false)
      await expect(service.verifyParentPin('uuid-1', '654321')).rejects.toThrow(UnauthorizedException)
    })
  })

  describe('buildFingerprint', () => {
    it('génère un hash SHA-256 de 64 caractères hex', () => {
      const fp = service.buildFingerprint('Mozilla/5.0', '192.168.1.42')
      expect(fp).toHaveLength(64)
      expect(fp).toMatch(/^[0-9a-f]{64}$/)
    })

    it('est identique pour des requêtes provenant du même appareil malgré le changement de réseau IP', () => {
      expect(service.buildFingerprint('Mozilla/5.0 (iPhone)', '192.168.1.10'))
        .toBe(service.buildFingerprint('Mozilla/5.0 (iPhone)', '10.0.0.1'))
    })

    it('est différent pour des appareils ou navigateurs différents', () => {
      expect(service.buildFingerprint('Mozilla/5.0 (iPhone)', '192.168.1.1'))
        .not.toBe(service.buildFingerprint('Mozilla/5.0 (Windows NT 10.0)', '192.168.1.1'))
    })
  })

  describe('login', () => {
    it('retourne accessToken JWT et refreshToken hex 96 chars', async () => {
      prisma.refreshToken.create.mockResolvedValue({})

      const result = await service.login('uuid-1', 'test@test.com', 'PARENT', 'fp')

      expect(result.accessToken).toBe('mock_access_token')
      expect(result.refreshToken).toHaveLength(96)
      expect(jwt.sign).toHaveBeenCalledWith({ sub: 'uuid-1', email: 'test@test.com', role: 'PARENT' })
    })

    it('stocke le hash SHA-256 du token brut', async () => {
      prisma.refreshToken.create.mockResolvedValue({})
      const { refreshToken } = await service.login('uuid-1', 'test@test.com', 'PARENT', 'fp')

      const { createHash } = await import('crypto')
      const expected = createHash('sha256').update(refreshToken).digest('hex')
      expect(prisma.refreshToken.create.mock.calls[0][0].data.tokenHash).toBe(expected)
    })
  })

  describe('refreshTokens', () => {
    it('lève UnauthorizedException si le token est révoqué', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1', userId: 'u-1', revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 10000), fingerprint: 'fp',
        user: { id: 'u-1', email: 'a@b.com', role: 'PARENT', deletedAt: null },
      })
      await expect(service.refreshTokens('token-hash', 'fp')).rejects.toThrow(UnauthorizedException)
    })

    it("accepte le rejeu d'un token tout juste tourné (réponse perdue) sans le re-révoquer", async () => {
      const fiveSecAgo = new Date(Date.now() - 5000)
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1', userId: 'u-1', revokedAt: fiveSecAgo, rotatedAt: fiveSecAgo,
        expiresAt: new Date(Date.now() + 10000), fingerprint: 'fp',
        user: { id: 'u-1', email: 'parent@example.test', role: 'PARENT', status: 'ACTIVE', emailVerified: true, deletedAt: null },
      })
      prisma.refreshToken.create.mockResolvedValue({})
      const result = await service.refreshTokens('token-hash', 'fp')
      expect(result.accessToken).toBeDefined()
      expect(prisma.refreshToken.update).not.toHaveBeenCalled()
    })

    it("refuse le rejeu d'un token tourné il y a plus de 30 s", async () => {
      const longAgo = new Date(Date.now() - 60000)
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1', userId: 'u-1', revokedAt: longAgo, rotatedAt: longAgo,
        expiresAt: new Date(Date.now() + 10000), fingerprint: 'fp',
        user: { id: 'u-1', email: 'parent@example.test', role: 'PARENT', status: 'ACTIVE', deletedAt: null },
      })
      await expect(service.refreshTokens('token-hash', 'fp')).rejects.toThrow(UnauthorizedException)
    })

    it('lève UnauthorizedException si le token est expiré', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1', userId: 'u-1', revokedAt: null,
        expiresAt: new Date(Date.now() - 1000), fingerprint: 'fp',
        user: { id: 'u-1', email: 'a@b.com', role: 'PARENT', deletedAt: null },
      })
      await expect(service.refreshTokens('token-hash', 'fp')).rejects.toThrow(UnauthorizedException)
    })

    it('révoque le token compromis et lève UnauthorizedException si fingerprint suspect', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1', userId: 'u-1', revokedAt: null,
        expiresAt: new Date(Date.now() + 10000), fingerprint: 'fp-original',
        user: { id: 'u-1', email: 'a@b.com', role: 'PARENT', deletedAt: null },
      })
      prisma.refreshToken.update.mockResolvedValue({})

      await expect(service.refreshTokens('token-hash', 'fp-different')).rejects.toThrow(UnauthorizedException)
      expect(prisma.refreshToken.update).toHaveBeenCalled()
      expect(prisma.refreshToken.update.mock.calls[0][0].where.id).toBe('rt-1')
    })

    it('révoque le token et lève UnauthorizedException si le compte est PENDING ou SUSPENDED', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-pending', userId: 'u-1', revokedAt: null,
        expiresAt: new Date(Date.now() + 10000), fingerprint: 'fp',
        user: { id: 'u-1', email: 'a@b.com', role: 'PARENT', status: 'PENDING', emailVerified: false, deletedAt: null },
      })
      prisma.refreshToken.update.mockResolvedValue({})

      await expect(service.refreshTokens('token-hash', 'fp')).rejects.toThrow(UnauthorizedException)
      expect(prisma.refreshToken.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'rt-pending' } }),
      )
    })
  })

  describe('explicit revocation ends the rotation grace', () => {
    it("resetPassword clears rotatedAt on the user's tokens so a rotated predecessor cannot be replayed", async () => {
      tokenService.consumePasswordResetToken.mockResolvedValue('u-1')
      prisma.user.update.mockResolvedValue({})
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 })

      await service.resetPassword('reset-token', 'N3w-passw0rd-long-enough!')

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u-1', rotatedAt: { not: null } },
        data: { rotatedAt: null },
      })
    })

    it('revokeRefreshToken (logout) clears the rotation grace of the same user', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({ userId: 'u-1' })
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 })

      await service.revokeRefreshToken('token-hash')

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u-1', rotatedAt: { not: null } },
        data: { rotatedAt: null },
      })
    })

    it('a token whose grace was cleared is rejected even if it was rotated a second ago', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-old', userId: 'u-1', revokedAt: new Date(Date.now() - 1000), rotatedAt: null,
        expiresAt: new Date(Date.now() + 10000), fingerprint: 'fp',
        user: { id: 'u-1', role: 'PARENT', status: 'ACTIVE', emailVerified: true, deletedAt: null },
      })

      await expect(service.refreshTokens('token-hash', 'fp')).rejects.toThrow(UnauthorizedException)
    })
  })

  describe('forgotPassword', () => {
    it('envoie un email de reset si l\'utilisateur existe', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'uuid-1', locale: 'fr' })

      await service.forgotPassword('test@example.com')

      expect(tokenService.createPasswordResetToken).toHaveBeenCalledWith('uuid-1')
      expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith('test@example.com', 'test-reset-token', 'fr')
    })

    it('ne lève pas d\'exception si l\'email n\'existe pas (anti-énumération)', async () => {
      prisma.user.findUnique.mockResolvedValue(null)

      await expect(service.forgotPassword('unknown@example.com')).resolves.not.toThrow()
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled()
    })
  })

  describe('resendVerification', () => {
    it('renvoie un email de vérification pour un compte non vérifié', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u-1',
        email: 'unverified@example.com',
        locale: 'fr',
        emailVerified: false,
      })

      const result = await service.resendVerification({ email: 'unverified@example.com' })

      expect(result).toEqual({ sent: true })
      expect(tokenService.createEmailVerificationToken).toHaveBeenCalledWith('u-1')
      expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('unverified@example.com', 'test-verify-token', 'fr')
    })

    it('ne renvoie rien si le compte est déjà vérifié', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u-1',
        email: 'verified@example.com',
        locale: 'fr',
        emailVerified: true,
      })

      const result = await service.resendVerification({ email: 'verified@example.com' })

      expect(result).toEqual({ sent: true, alreadyVerified: true })
      expect(emailService.sendVerificationEmail).not.toHaveBeenCalled()
    })

    it('ne lève pas d\'erreur si l\'utilisateur n\'existe pas (anti-énumération)', async () => {
      prisma.user.findUnique.mockResolvedValue(null)

      const result = await service.resendVerification({ email: 'nonexistent@example.com' })

      expect(result).toEqual({ sent: true })
      expect(emailService.sendVerificationEmail).not.toHaveBeenCalled()
    })

    it('utilise le token JWT d\'authentification s\'il est fourni', async () => {
      jwt.verify.mockReturnValue({ sub: 'jwt-user-id' })
      prisma.user.findUnique.mockResolvedValue({
        id: 'jwt-user-id',
        email: 'jwtuser@example.com',
        locale: 'en',
        emailVerified: false,
      })

      const result = await service.resendVerification({ authHeader: 'Bearer valid-jwt' })

      expect(result).toEqual({ sent: true })
      expect(jwt.verify).toHaveBeenCalled()
      expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('jwtuser@example.com', 'test-verify-token', 'en')
    })
  })
})
