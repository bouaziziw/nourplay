import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

test('brand primary (text and white-on-fill) meets WCAG AA 4.5:1 on white', () => {
  const cfg = readFileSync(new URL('../tailwind.config.ts', import.meta.url), 'utf8')
  const m = cfg.match(/DEFAULT: '(#[0-9a-fA-F]{6})',\s*foreground: '#ffffff'/)
  assert.ok(m, 'primary DEFAULT not found')
  assert.ok(ratio(m[1], '#ffffff') >= 4.5, `primary ${m[1]} is ${ratio(m[1], '#ffffff').toFixed(2)}:1`)
})
