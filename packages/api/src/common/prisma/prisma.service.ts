import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common'
import { PrismaClient } from '@nourplay/db'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name)

  constructor() {
    super({
      log: [
        { emit: 'event', level: 'query' },
        { emit: 'stdout', level: 'error' },
        { emit: 'stdout', level: 'warn' },
      ],
    })
  }

  async onModuleInit() {
    await this.$connect()
    this.logger.log('Database connected')
    await this.ensureAdminRoles()
  }

  /**
   * Promeut (jamais ne crée) les comptes listés dans ADMIN_EMAILS / MODERATOR_EMAILS,
   * uniquement si leur e-mail est vérifié. Aucun mot de passe par défaut n'existe.
   */
  public async ensureAdminRoles() {
    try {
      const targets: Array<[string | undefined, 'ADMIN' | 'MODERATOR']> = [
        [process.env.ADMIN_EMAILS, 'ADMIN'],
        [process.env.MODERATOR_EMAILS, 'MODERATOR'],
      ]
      for (const [raw, role] of targets) {
        const emails = (raw ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
        for (const email of emails) {
          const user = await this.user.findUnique({
            where: { email },
            select: { id: true, role: true, emailVerified: true },
          })
          if (!user || !user.emailVerified || user.role === role || user.role === 'ADMIN') continue
          await this.user.update({ where: { id: user.id }, data: { role } })
          this.logger.log(`Promoted a verified account to ${role}`)
        }
      }
    } catch (err) {
      this.logger.warn(`Failed to ensure admin/moderator roles: ${err instanceof Error ? err.message : err}`)
    }
  }

  async onModuleDestroy() {
    await this.$disconnect()
    this.logger.log('Database disconnected')
  }
}
