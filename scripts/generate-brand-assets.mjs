/**
 * Generates every NourPlay icon / splash / banner from one vector mark, so web, mobile and TV stay identical.
 * Usage: node scripts/generate-brand-assets.mjs [--out <dir>]   (default: writes into the repo; --out = preview only)
 * Needs `sharp` (already a Next.js dependency of apps/web).
 */
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../apps/web/package.json', import.meta.url))
const sharp = require('sharp')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outIdx = process.argv.indexOf('--out')
const OUT = outIdx > -1 ? resolve(process.argv[outIdx + 1]) : null
const dest = (rel) => (OUT ? join(OUT, rel.replace(/[\\/]/g, '__')) : join(root, rel))

const BLUE_LIGHT = '#4cc3ff'
const BLUE = '#1c90d8'
const BLUE_DEEP = '#0f4fa8'
const SPARK_LIGHT = '#fff1a8'
const SPARK = '#fbbf24'

const defs = `
  <defs>
    <linearGradient id="bg" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="${BLUE_LIGHT}"/><stop offset="0.5" stop-color="${BLUE}"/><stop offset="1" stop-color="${BLUE_DEEP}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.28" cy="0.18" r="0.7">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.34"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="spark" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${SPARK_LIGHT}"/><stop offset="1" stop-color="${SPARK}"/>
    </linearGradient>
  </defs>`

// The mark, drawn on a 1024 grid. White rounded play triangle (optically centred) + a 4-point sparkle.
const play = (fill = '#ffffff') =>
  `<polygon points="381,288 381,736 773,512" fill="${fill}" stroke="${fill}" stroke-width="64" stroke-linejoin="round"/>`
const sparkle = (fill = 'url(#spark)') =>
  `<path d="M800,150 C800,214 838,252 902,252 C838,252 800,290 800,354 C800,290 762,252 698,252 C762,252 800,214 800,150 Z" fill="${fill}"/>`
const mark = ({ mono = false } = {}) => (mono ? play('#ffffff') : play() + sparkle())
const scaled = (inner, s) => (s === 1 ? inner : `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">${inner}</g>`)

/** variant: 'squircle' rounded tile, 'full' full-bleed square, 'none' transparent (mark only) */
function iconSvg({ variant = 'squircle', scale = 1, mono = false } = {}) {
  const tile =
    variant === 'none' ? '' :
    variant === 'full'
      ? `<rect width="1024" height="1024" fill="url(#bg)"/><rect width="1024" height="1024" fill="url(#glow)"/>`
      : `<rect width="1024" height="1024" rx="232" fill="url(#bg)"/><rect width="1024" height="1024" rx="232" fill="url(#glow)"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${defs}${tile}${scaled(mark({ mono }), scale)}</svg>`
}

function bannerSvg(w, h) {
  const k = h / 720
  const markSize = 520 * k
  const mx = 120 * k
  const my = (h - markSize) / 2
  const tx = mx + markSize + 70 * k
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${defs}
    <rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#glow)"/>
    <circle cx="${w * 0.9}" cy="${h * 1.05}" r="${h * 0.7}" fill="#ffffff" fill-opacity="0.06"/>
    <g transform="translate(${mx} ${my}) scale(${markSize / 1024})">${mark()}</g>
    <text x="${tx}" y="${h / 2 + 34 * k}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-weight="800" font-size="${120 * k}" fill="#ffffff" letter-spacing="-2">Nour<tspan fill="${SPARK_LIGHT}">Play</tspan></text>
  </svg>`
}

function featureSvg() {
  const w = 1024, h = 500
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${defs}
    <rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#glow)"/>
    <circle cx="920" cy="470" r="330" fill="#ffffff" fill-opacity="0.06"/>
    <g transform="translate(90 90) scale(0.31)">${mark()}</g>
    <text x="440" y="235" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-weight="800" font-size="104" fill="#ffffff" letter-spacing="-2">Nour<tspan fill="${SPARK_LIGHT}">Play</tspan></text>
    <text x="444" y="300" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-weight="500" font-size="30" fill="#ffffff" fill-opacity="0.92">Des vidéos sûres, choisies pour les enfants</text>
  </svg>`
}

const write = (rel, buf) => {
  const p = dest(rel)
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, buf)
  console.log('wrote', OUT ? p : rel)
}
const png = async (svg, size, rel, opts = {}) =>
  write(rel, await sharp(Buffer.from(svg), { density: 384 }).resize(size.w ?? size, size.h ?? size).png(opts).toBuffer())

// ── Web / PWA ────────────────────────────────────────────────
const any = iconSvg({ variant: 'squircle' })
for (const s of [72, 96, 128, 144, 152, 192, 384, 512]) await png(any, s, `apps/web/public/icons/icon-${s}.png`)
const maskable = iconSvg({ variant: 'full', scale: 0.74 })
for (const s of [192, 512]) await png(maskable, s, `apps/web/public/icons/icon-maskable-${s}.png`)
await png(iconSvg({ variant: 'none', scale: 1, mono: true }), 72, 'apps/web/public/icons/badge-72.png')
write('apps/web/public/icons/icon.svg', Buffer.from(iconSvg({ variant: 'squircle' })))
write('apps/web/public/icons/tv-banner.svg', Buffer.from(bannerSvg(1280, 720)))

// ── Mobile / TV ──────────────────────────────────────────────
await png(iconSvg({ variant: 'full' }), 1024, 'apps/mobile/assets/icon.png')
await png(iconSvg({ variant: 'none', scale: 0.66 }), 1024, 'apps/mobile/assets/adaptive-icon.png')
await png(iconSvg({ variant: 'none', scale: 0.9 }), 1024, 'apps/mobile/assets/splash.png')
await png(bannerSvg(320, 180), { w: 320, h: 180 }, 'apps/mobile/assets/tv-banner.png')
await png(featureSvg(), { w: 1024, h: 500 }, 'apps/mobile/assets/feature-graphic.png')
