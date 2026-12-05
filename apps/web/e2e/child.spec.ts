import { test, expect } from '@playwright/test'
import { loginAs } from './auth-helper'

// ── Child interface without an authenticated account ─────────────────────────

test.describe('Child interface (unauthenticated)', () => {
  test('/child/favorites redirects to profile selector when no session', async ({ page }) => {
    await page.goto('/child/favorites')
    await expect(page).toHaveURL(/\/auth\/login/, { timeout: 8_000 })
  })

  test('/child/playlists redirects to profile selector when no session', async ({ page }) => {
    await page.goto('/child/playlists')
    await expect(page).toHaveURL(/\/auth\/login/, { timeout: 8_000 })
  })

  test('/child/watch/some-id redirects to profile selector when no session', async ({ page }) => {
    await page.goto('/child/watch/00000000-0000-0000-0000-000000000000')
    await expect(page).toHaveURL(/\/auth\/login/, { timeout: 8_000 })
  })
})

// ── Profile selector (authenticated parent) ───────────────────────────────────

test.describe('Child profile selector (authenticated)', () => {
  test.skip(!process.env.TEST_EMAIL, 'TEST_EMAIL not set')

  test('"Qui regarde ?" heading is visible', async ({ page }) => {
    await loginAs(page, process.env.TEST_EMAIL!, process.env.TEST_PASSWORD!)
    await page.goto('/child')
    await expect(page.locator('h1:has-text("Qui regarde")')).toBeVisible({ timeout: 8_000 })
  })

  test('parent mode requires a deliberate unlock action', async ({ page }) => {
    await loginAs(page, process.env.TEST_EMAIL!, process.env.TEST_PASSWORD!)
    await page.goto('/child')
    await expect(page.getByRole('banner').locator('button:has-text("Mode Parent")')).toBeVisible({ timeout: 8_000 })
  })

  test('parent mode unlocks only after the account password is verified', async ({ page }) => {
    await loginAs(page, process.env.TEST_EMAIL!, process.env.TEST_PASSWORD!)
    await page.goto('/child')
    await page.getByRole('banner').getByRole('button', { name: /Mode Parent/i }).click()
    await page.getByLabel(/Mot de passe/i).fill('incorrect-password')
    await page.getByRole('button', { name: 'Déverrouiller' }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('incorrect')
    await expect(page).toHaveURL(/\/child/)

    await page.getByLabel(/Mot de passe/i).fill(process.env.TEST_PASSWORD!)
    await page.getByRole('button', { name: 'Déverrouiller' }).click()
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 8_000 })
  })

  test('profile cards or empty state renders', async ({ page }) => {
    await loginAs(page, process.env.TEST_EMAIL!, process.env.TEST_PASSWORD!)
    await page.goto('/child')
    // Either profile cards or "Aucun profil" empty state
    await expect(
      page.locator('button.group').or(page.getByText('Aucun profil'))
    ).toBeVisible({ timeout: 8_000 })
  })
})

// ── Child header (feature B/E: daily limit indicator + favorites link) ─────────

test.describe('Child header controls', () => {
  test.skip(!process.env.TEST_EMAIL, 'TEST_EMAIL not set')
  test.skip(!process.env.TEST_CHILD_PROFILE_ID, 'TEST_CHILD_PROFILE_ID not set')
  test.skip(!process.env.TEST_CHILD_PIN, 'TEST_CHILD_PIN not set')

  // Set up a child session by injecting it into sessionStorage directly
  test.beforeEach(async ({ page }) => {
    await loginAs(page, process.env.TEST_EMAIL!, process.env.TEST_PASSWORD!)
    await page.goto('/child')

    // Inject session so we bypass the PIN flow
    await page.evaluate(
      ({ profileId, pin }) => {
        const session = {
          profileId,
          displayName: 'Test',
          ageGroup: 'AGE_4_6',
          dailyLimitMin: 60,
          sessionLimitMin: null,
          viewingSchedule: null,
          activatedAt: Date.now(),
        }
        sessionStorage.setItem('nourplay_child_session', JSON.stringify(session))
      },
      { profileId: process.env.TEST_CHILD_PROFILE_ID!, pin: process.env.TEST_CHILD_PIN! },
    )
  })

  test('child playlists page renders after session injection', async ({ page }) => {
    await page.goto('/child/playlists')
    await expect(page).toHaveURL(/\/child\/playlists/)
    await expect(page.getByRole('heading', { name: /Playlists pour Enfants/i })).toBeVisible({ timeout: 8_000 })
  })

  test('favorites heart link is visible in the child header', async ({ page }) => {
    await page.goto('/child/playlists')
    // The heart SVG link in the sticky header
    await expect(page.locator('a[title="Mes favoris"]')).toBeVisible({ timeout: 8_000 })
  })

  test('favorites page renders after session injection', async ({ page }) => {
    await page.goto('/child/favorites')
    await expect(page).toHaveURL(/\/child\/favorites/)
    await expect(
      page.locator('h1:has-text("favoris")')
    ).toBeVisible({ timeout: 8_000 })
  })

  test('favorites page shows empty state or video grid', async ({ page }) => {
    await page.goto('/child/favorites')
    await expect(
      page.locator('p:has-text("Aucun favori"), .grid')
    ).toBeVisible({ timeout: 10_000 })
  })
})
