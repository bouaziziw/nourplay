import {
  Controller, Post, Body, Req, Res, Get,
  HttpCode, HttpStatus, UseGuards, Query, UnauthorizedException,
} from '@nestjs/common'
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger'
import type { Request, Response } from 'express'
import { createHash } from 'crypto'
import { Throttle } from '@nestjs/throttler'
import { AuthGuard } from '@nestjs/passport'
import { AuthService } from './auth.service'
import { RegisterDto } from './dto/register.dto'
import { LoginDto } from './dto/login.dto'
import { VerifyEmailDto } from './dto/verify-email.dto'
import { ResendVerificationDto } from './dto/resend-verification.dto'
import { ForgotPasswordDto } from './dto/forgot-password.dto'
import { ResetPasswordDto } from './dto/reset-password.dto'
import { SetupTotpDto } from './dto/setup-totp.dto'
import { VerifyTotpDto } from './dto/verify-totp.dto'
import { MagicLinkDto } from './dto/magic-link.dto'
import { SetParentPinDto } from './dto/set-parent-pin.dto'
import { VerifyParentPinDto } from './dto/verify-parent-pin.dto'
import { VerifyParentPasswordDto } from './dto/verify-parent-password.dto'
import { ChangePasswordDto } from '../user/dto/change-password.dto'
import { LocalAuthGuard } from './guards/local-auth.guard'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { Public } from '../../common/decorators/public.decorator'
import { CurrentUser, JwtPayload } from '../../common/decorators/current-user.decorator'

const REFRESH_COOKIE = 'refresh_token'
const isPreview = process.env.VERCEL_ENV === 'preview'
const isProd = process.env.NODE_ENV === 'production'
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProd || process.env.VERCEL === '1',
  sameSite: (isPreview ? 'none' : isProd ? 'strict' : 'lax') as 'none' | 'strict' | 'lax',
  maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days persistent sliding session
  path: '/api/v1/auth',
}

@ApiTags('Auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // ── Register / Email ─────────────────────────────────────────

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Créer un compte — envoie un email de vérification' })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto)
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 300000 } })
  @ApiOperation({ summary: 'Vérifier l\'adresse email avec le token reçu' })
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto.token)
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 300000 } })
  @ApiOperation({ summary: 'Renvoyer l\'email de vérification' })
  async resendVerification(@Body() dto: ResendVerificationDto, @Req() req: Request) {
    const authHeader = req.headers['authorization']
    return this.authService.resendVerification({
      email: dto?.email,
      authHeader,
    })
  }

  // ── Login ─────────────────────────────────────────────────────

  @Public()
  @UseGuards(LocalAuthGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Connexion email + mot de passe' })
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = req.user as { id: string; email: string; role: string; twoFactorEnabled?: boolean }
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || ''
    const fingerprint = this.authService.buildFingerprint(req.headers['user-agent'] || '', ip)

    if (user.twoFactorEnabled) {
      return { requiresTwoFactor: true, userId: user.id }
    }

    const { accessToken, refreshToken } = await this.authService.login(user.id, user.email, user.role, fingerprint)
    res.cookie(REFRESH_COOKIE, refreshToken, COOKIE_OPTIONS)
    return { accessToken, refreshToken }
  }

  @UseGuards(JwtAuthGuard)
  @Post('verify-parent-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Vérifier le mot de passe avant de déverrouiller le mode parent' })
  verifyParentPassword(@CurrentUser() user: JwtPayload, @Body() dto: VerifyParentPasswordDto) {
    return this.authService.verifyParentPassword(user.sub, dto.password)
  }

  @UseGuards(JwtAuthGuard)
  @Post('parent-pin')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Créer ou remplacer le code PIN de déverrouillage parent' })
  setParentPin(@CurrentUser() user: JwtPayload, @Body() dto: SetParentPinDto) {
    return this.authService.setParentPin(user.sub, dto.password, dto.pin)
  }

  @UseGuards(JwtAuthGuard)
  @Post('verify-parent-pin')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Vérifier le code PIN avant de déverrouiller le mode parent' })
  verifyParentPin(@CurrentUser() user: JwtPayload, @Body() dto: VerifyParentPinDto) {
    return this.authService.verifyParentPin(user.sub, dto.pin)
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Modifier le mot de passe du compte' })
  changePassword(@CurrentUser() user: JwtPayload, @Body() dto: ChangePasswordDto) {
    return this.authService.changePassword(user.sub, dto.currentPassword, dto.newPassword)
  }

  @Public()
  @Post('login/2fa')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Compléter la connexion avec le code TOTP' })
  async loginWith2fa(
    @Body() body: { userId: string; code: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const valid = await this.authService.verifyTotp(body.userId, body.code)
    if (!valid) throw new Error('Code TOTP incorrect')

    const user = await this.authService['prisma'].user.findUnique({
      where: { id: body.userId },
      select: { id: true, email: true, role: true },
    })
    if (!user) throw new Error('Utilisateur introuvable')

    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || ''
    const fingerprint = this.authService.buildFingerprint(req.headers['user-agent'] || '', ip)
    const { accessToken, refreshToken } = await this.authService.login(user.id, user.email, user.role, fingerprint)
    res.cookie(REFRESH_COOKIE, refreshToken, COOKIE_OPTIONS)
    return { accessToken, refreshToken }
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Rotation du refresh token' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Aucun refresh token présent' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawToken = req.cookies?.[REFRESH_COOKIE] || req.body?.refreshToken || req.headers['x-refresh-token']
    const token = typeof rawToken === 'string' ? rawToken.trim() : ''
    if (!token) {
      res.status(HttpStatus.NO_CONTENT)
      return
    }
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || ''
    const fingerprint = this.authService.buildFingerprint(req.headers['user-agent'] || '', ip)
    const tokenHash = createHash('sha256').update(token).digest('hex')
    try {
      const { accessToken, refreshToken } = await this.authService.refreshTokens(tokenHash, fingerprint)
      res.cookie(REFRESH_COOKIE, refreshToken, COOKIE_OPTIONS)
      return { accessToken, refreshToken }
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        res.clearCookie(REFRESH_COOKIE, { path: COOKIE_OPTIONS.path })
        res.status(HttpStatus.NO_CONTENT)
        return
      }
      throw error
    }
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Déconnexion' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[REFRESH_COOKIE]
    if (token) {
      const tokenHash = createHash('sha256').update(token).digest('hex')
      await this.authService.revokeRefreshToken(tokenHash)
    }
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' })
  }

  // ── Password reset ────────────────────────────────────────────

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 3, ttl: 300000 } })
  @ApiOperation({ summary: 'Demande de réinitialisation du mot de passe' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email)
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 300000 } })
  @ApiOperation({ summary: 'Réinitialiser le mot de passe avec le token' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.password)
  }

  // ── Magic link ───────────────────────────────────────────────

  @Public()
  @Post('magic-link')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 3, ttl: 300000 } })
  @ApiOperation({ summary: 'Demander un lien de connexion sans mot de passe (magic link)' })
  @ApiResponse({ status: 204, description: 'Email envoyé (réponse identique si email inconnu)' })
  requestMagicLink(@Body() dto: MagicLinkDto) {
    return this.authService.requestMagicLink(dto.email)
  }

  @Public()
  @Get('magic-link/verify')
  @Throttle({ default: { limit: 10, ttl: 300000 } })
  @ApiOperation({ summary: 'Vérifier le token magic link et créer la session' })
  async verifyMagicLink(
    @Query('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || ''
    const fingerprint = this.authService.buildFingerprint(req.headers['user-agent'] || '', ip)
    const { accessToken, refreshToken } = await this.authService.loginWithMagicLink(token, fingerprint)
    res.cookie(REFRESH_COOKIE, refreshToken, COOKIE_OPTIONS)
    return { accessToken, refreshToken }
  }

  // ── 2FA TOTP ─────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard)
  @Post('2fa/init')
  @ApiOperation({ summary: 'Initialiser la 2FA — retourne le QR code' })
  initTotp(@CurrentUser() user: JwtPayload) {
    return this.authService.initTotp(user.sub)
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/enable')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Activer la 2FA après scan du QR code' })
  enableTotp(@CurrentUser() user: JwtPayload, @Body() dto: SetupTotpDto) {
    return this.authService.enableTotp(user.sub, dto.code)
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/disable')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Désactiver la 2FA' })
  disableTotp(@CurrentUser() user: JwtPayload, @Body() dto: VerifyTotpDto) {
    return this.authService.disableTotp(user.sub, dto.code)
  }

  // ── OAuth Google ──────────────────────────────────────────────

  @Public()
  @Get('google')
  @UseGuards(AuthGuard('google'))
  @ApiOperation({ summary: 'Initier l\'authentification Google' })
  googleAuth() { /* handled by Passport */ }

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  @ApiOperation({ summary: 'Callback Google OAuth' })
  async googleCallback(@Req() req: Request, @Res() res: Response) {
    const googleUser = req.user as { googleId: string; email: string }
    const user = await this.authService.findOrCreateOAuthUser(googleUser)
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || ''
    const fingerprint = this.authService.buildFingerprint(req.headers['user-agent'] || '', ip)
    const { accessToken, refreshToken } = await this.authService.login(user.id, user.email, user.role, fingerprint)

    const appUrl = process.env.APP_URL || 'http://localhost:3000'
    res.cookie(REFRESH_COOKIE, refreshToken, { ...COOKIE_OPTIONS, path: '/' })
    res.redirect(`${appUrl}/auth/callback?token=${accessToken}`)
  }
}
