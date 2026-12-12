/**
 * Real-PostgreSQL integration test for the profile-bound playlist rules.
 * Mocks cannot prove NOT NULL / FK / cascade behaviour, so this one hits the DB in DATABASE_URL_TEST.
 * Skipped when the test database is not configured or not reachable.
 */
import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { PrismaClient } from '@nourplay/db'
import { UserService } from '../src/modules/user/user.service'
import { PlaylistService } from '../src/modules/playlist/playlist.service'

const url = process.env.DATABASE_URL_TEST
let db: PrismaClient | null = null
let reachable = false

if (url) {
  db = new PrismaClient({ datasources: { db: { url } } })
  try {
    await db.$queryRaw`SELECT 1`
    reachable = true
  } catch {
    reachable = false
  }
}

const FREE = { maxProfiles: 2, maxPlaylists: 5, planSlug: 'free' }
const PREMIUM = { maxProfiles: 999, maxPlaylists: 999, planSlug: 'premium-monthly' }

describe.skipIf(!reachable)('Profiles & playlists on a real database', () => {
  const prisma = db as PrismaClient
  let plan = FREE
  let users: UserService
  let playlists: PlaylistService
  let userId = ''
  const email = `it-${Date.now()}@example.test`

  beforeAll(async () => {
    const subs = { getUserPlanLimits: vi.fn(async () => plan) }
    users = new UserService(prisma as never, subs as never, {} as never, { notifyParentEvent: vi.fn() } as never)
    playlists = new PlaylistService(prisma as never, subs as never, { add: vi.fn() } as never)
    const u = await prisma.user.create({ data: { email, role: 'PARENT', status: 'ACTIVE', emailVerified: true } })
    userId = u.id
  })

  afterAll(async () => {
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => {})
    await prisma.$disconnect()
  })

  const profile = (name: string) => users.createProfile(userId, { displayName: name, ageGroup: 'AGE_4_6', pin: '1234' } as never)
  const playlist = (profileId: string | undefined, name: string) =>
    playlists.create(userId, { profileId, name, visibility: 'PRIVATE' } as never)

  it('refuses a playlist when the account has no profile', async () => {
    await expect(playlist(undefined, 'Orpheline')).rejects.toMatchObject({ response: { code: 'PROFILE_REQUIRED' } })
    await expect(playlist('00000000-0000-4000-8000-000000000000', 'Fantôme')).rejects.toMatchObject({ response: { code: 'PROFILE_REQUIRED' } })
    expect(await prisma.playlist.count({ where: { ownerId: userId } })).toBe(0)
  })

  it('free plan: 2 profiles max', async () => {
    await profile('Premier')
    await profile('Second')
    await expect(profile('Troisième')).rejects.toMatchObject({ response: { code: 'PROFILE_LIMIT_REACHED' } })
    expect(await prisma.childProfile.count({ where: { userId, deletedAt: null } })).toBe(2)
  })

  it('free plan: 5 playlists per profile, counted per profile', async () => {
    const [p1, p2] = await prisma.childProfile.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })
    for (let i = 1; i <= 5; i++) {
      const pl = await playlist(p1.id, `P1-${i}`)
      expect(pl.profileId).toBe(p1.id)
    }
    await expect(playlist(p1.id, 'P1-6')).rejects.toMatchObject({ response: { code: 'PLAYLIST_LIMIT_REACHED' } })
    await expect(playlist(p2.id, 'P2-1')).resolves.toMatchObject({ profileId: p2.id })

    const limits = await users.getMyLimits(userId)
    expect(limits.playlists.byProfile).toEqual({ [p1.id]: 5, [p2.id]: 1 })
  })

  it('a playlist can be modified (rename) and stays on its profile', async () => {
    const pl = await prisma.playlist.findFirstOrThrow({ where: { ownerId: userId, name: 'P1-1' } })
    const updated = await playlists.update(userId, pl.id, { name: 'Renommée' } as never)
    expect(updated.name).toBe('Renommée')
    expect((await prisma.playlist.findUniqueOrThrow({ where: { id: pl.id } })).profileId).toBe(pl.profileId)
  })

  it('the database itself rejects a playlist without profile (NOT NULL)', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO playlists (id,"ownerId",name,visibility,"updatedAt") VALUES (gen_random_uuid(),'${userId}','raw','PRIVATE',now())`,
      ),
    ).rejects.toThrow()
  })

  it('premium accounts are not capped at 5', async () => {
    plan = PREMIUM
    const p1 = await prisma.childProfile.findFirstOrThrow({ where: { userId }, orderBy: { createdAt: 'asc' } })
    await expect(playlist(p1.id, 'P1-6-premium')).resolves.toMatchObject({ profileId: p1.id })
    plan = FREE
  })

  it('deleting a profile deletes its playlists explicitly and frees the profile slot', async () => {
    const p1 = await prisma.childProfile.findFirstOrThrow({ where: { userId }, orderBy: { createdAt: 'asc' } })
    await users.deleteProfile(userId, p1.id)
    expect(await prisma.playlist.count({ where: { profileId: p1.id, deletedAt: null } })).toBe(0)
    await expect(profile('Remplaçant')).resolves.toMatchObject({ displayName: 'Remplaçant' })
  })
})
