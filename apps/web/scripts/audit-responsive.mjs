// Audit responsive : mobile / tablette / bureau sur les pages clés (web local).
// Usage (depuis apps/web) : TEST_EMAIL=... TEST_PASSWORD=... node scripts/audit-responsive.mjs
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const EMAIL = process.env.TEST_EMAIL
const PASSWORD = process.env.TEST_PASSWORD
const OUT = process.env.OUT_DIR ?? 'test-results/responsive'
mkdirSync(OUT, { recursive: true })

const viewports = [
  { name: 'mobile-360', width: 360, height: 740, mobile: true },
  { name: 'mobile-390', width: 390, height: 844, mobile: true },
  { name: 'tablette-768', width: 768, height: 1024, mobile: true },
  { name: 'bureau-1440', width: 1440, height: 900, mobile: false },
  { name: 'tv-1920', width: 1920, height: 1080, mobile: false },
]
const publicPages = ['/fr/auth/login', '/fr/auth/register', '/fr']
const parentPages = [
  '/fr/dashboard',
  '/fr/dashboard/profiles',
  '/fr/dashboard/profiles/new',
  '/fr/dashboard/playlists',
  '/fr/dashboard/playlists/new',
  '/fr/dashboard/history',
  '/fr/dashboard/subscription',
]

const rows = []
// Le déverrouillage parent est limité (5/min) : on laisse la fenêtre se vider avant de commencer.
if (process.env.WAIT_RATE_LIMIT) await new Promise((r) => setTimeout(r, Number(process.env.WAIT_RATE_LIMIT)))
const browser = await chromium.launch()

async function audit(page, vp, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 60_000 })
  await page.waitForTimeout(1200)
  const res = await page.evaluate(() => {
    const doc = document.documentElement
    const overflowX = doc.scrollWidth - doc.clientWidth
    // éléments interactifs trop petits pour le tactile (< 24px CSS = minimum WCAG 2.2 AA, 44 recommandé)
    const small = [...document.querySelectorAll('a[href],button,input,select,textarea,[role=button]')]
      .filter((el) => {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && (r.width < 24 || r.height < 24)
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') || el.textContent || el.id || '').trim().slice(0, 25)}`)
    const noLabel = [...document.querySelectorAll('button,a[href]')].filter(
      (el) => !(el.textContent || '').trim() && !el.getAttribute('aria-label') && !el.getAttribute('title') && !el.querySelector('img[alt]:not([alt=""])'),
    ).length
    const imgsNoAlt = [...document.querySelectorAll('img')].filter((i) => !i.hasAttribute('alt')).length
    const h1 = document.querySelectorAll('h1').length
    const fontMin = Math.min(...[...document.querySelectorAll('p,span,a,button,label,li')].filter((e) => (e.textContent || '').trim()).map((e) => parseFloat(getComputedStyle(e).fontSize)).filter(Boolean))
    return { overflowX, small, noLabel, imgsNoAlt, h1, fontMin, lang: document.documentElement.lang, viewportMeta: !!document.querySelector('meta[name=viewport]'), title: document.title }
  })
  await page.screenshot({ path: `${OUT}/${vp.name}${path.replace(/\//g, '_')}.png`, fullPage: false })
  rows.push({ vp: vp.name, path, ...res })
}

for (const vp of viewports) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    locale: 'fr-FR',
  })
  const page = await ctx.newPage()
  for (const p of publicPages) await audit(page, vp, p)

  if (EMAIL && PASSWORD) {
    await page.goto(`${BASE}/auth/login`)
    await page.fill('input[type=email]', EMAIL)
    await page.fill('input[type=password]', PASSWORD)
    await page.click('button[type=submit]')
    await page.waitForURL(/\/(child|dashboard)/, { timeout: 60_000, waitUntil: 'commit' })
    if (!page.url().includes('/dashboard')) {
      await page.getByRole('banner').getByRole('button', { name: /Mode Parent/i }).click()
      await page.getByLabel(/Mot de passe/i).fill(PASSWORD)
      await page.getByRole('button', { name: 'Déverrouiller' }).click()
      await page.waitForURL(/\/dashboard/, { timeout: 60_000, waitUntil: 'commit' })
    }
    for (const p of parentPages) await audit(page, vp, p)
  }
  await ctx.close()
  await new Promise((r) => setTimeout(r, 20_000)) // limite de débit du déverrouillage parent
}
await browser.close()

let bad = 0
console.log('viewport'.padEnd(14), 'page'.padEnd(34), 'débord.', 'h1', 'sans-label', 'img/alt', 'police-min', 'petites cibles')
for (const r of rows) {
  const flag = r.overflowX > 1 || !r.viewportMeta
  if (flag) bad++
  console.log(
    r.vp.padEnd(14), r.path.padEnd(34), String(r.overflowX).padEnd(7), String(r.h1).padEnd(2), String(r.noLabel).padEnd(10),
    String(r.imgsNoAlt).padEnd(7), String(r.fontMin).padEnd(10), r.small.join(' | '), flag ? '  <-- PROBLÈME' : '',
  )
}
console.log(`\n${rows.length} pages x viewports contrôlées, ${bad} avec débordement horizontal ou viewport manquant.`)
process.exit(bad ? 1 : 0)
