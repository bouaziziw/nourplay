import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PrismaClient } from '@nourplay/db'

/**
 * Régression : deux inscriptions historiques « A@x.com » / « a@X.com » (sans version minuscule)
 * ne doivent pas faire échouer la migration de normalisation (index unique users_email_key),
 * ce qui bloquerait le déploiement. Nécessite une base PostgreSQL (DATABASE_URL) ; sinon ignoré.
 * Tout se passe dans une transaction annulée, sur une table temporaire : aucune donnée n'est touchée.
 */
const MIGRATION = resolve(
  __dirname,
  '../../../db/prisma/migrations/20261212200000_normalize_user_emails/migration.sql',
)

describe.skipIf(!process.env.DATABASE_URL)('migration normalize_user_emails', () => {
  it('normalise les e-mails isolés et laisse intactes les paires en collision', async () => {
    const prisma = new PrismaClient()
    const sql = readFileSync(MIGRATION, 'utf8').replace(/"users"/g, '"users_mig_test"')
    const ROLLBACK = new Error('rollback')
    let rows: Array<{ id: string; email: string }> = []
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('CREATE TEMP TABLE "users_mig_test" (id text primary key, email text not null) ON COMMIT DROP')
        await tx.$executeRawUnsafe('CREATE UNIQUE INDEX "users_mig_test_email_key" ON "users_mig_test"(email)')
        await tx.$executeRawUnsafe(
          `INSERT INTO "users_mig_test" VALUES ('1','Foo@Example.com'),('2','fOO@example.com'),('3','Solo@Example.com'),('4','dup@example.com'),('5','Dup@Example.com'),('6',' Pad@Example.com')`,
        )
        await tx.$executeRawUnsafe(sql) // ne doit pas lever de violation d'unicité
        rows = await tx.$queryRawUnsafe('SELECT id, email FROM "users_mig_test" ORDER BY id')
        throw ROLLBACK
      })
    } catch (err) {
      if (err !== ROLLBACK) throw err
    } finally {
      await prisma.$disconnect()
    }
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.email]))
    expect(byId['1']).toBe('Foo@Example.com') // collision : intacts
    expect(byId['2']).toBe('fOO@example.com')
    expect(byId['5']).toBe('Dup@Example.com') // collision avec une version minuscule : intacte
    expect(byId['3']).toBe('solo@example.com') // isolé : normalisé
    expect(byId['6']).toBe('pad@example.com')
  })
})
