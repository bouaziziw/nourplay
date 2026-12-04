import test from 'node:test'
import assert from 'node:assert/strict'
import { computeLayoutMetrics } from '../src/utils/responsive.ts'

const ANDROID_VIEWPORTS = [
  { name: 'Compact Android (320x568, no inset)', width: 320, height: 568, inset: 0, expectedCols: 2 },
  { name: 'Small Android (360x800, gesture bar 24dp)', width: 360, height: 800, inset: 24, expectedCols: 2 },
  { name: 'Pixel / Large Phone (412x915, 3-btn bar 48dp)', width: 412, height: 915, inset: 48, expectedCols: 2 },
  { name: 'Tablet Portrait (600x960, gesture bar 20dp)', width: 600, height: 960, inset: 20, expectedCols: 3 },
  { name: 'Tablet Wide / TV (1280x720, overscan 24dp)', width: 1280, height: 720, inset: 24, expectedCols: 4 },
]

for (const vp of ANDROID_VIEWPORTS) {
  test(`computeLayoutMetrics handles ${vp.name}`, () => {
    const m = computeLayoutMetrics(vp.width, vp.height, vp.inset)
    assert.equal(m.profileColumns, vp.expectedCols)
    assert.ok(m.tabItemMinHeight >= 48, 'Tab touch target must meet Android 48dp minimum')
    assert.ok(m.tabBarBottomPadding >= vp.inset + 6, 'Bottom bar must clear system gesture/nav bar')
    assert.ok(m.tabBarBottomPadding >= 16, 'Bottom bar must keep ergonomic clearance even when inset is 0')
    if (vp.width >= 600) {
      assert.equal(m.isTablet, true)
      assert.equal(m.tabBarContainerMaxWidth, 640)
    } else {
      assert.equal(m.isTablet, false)
      assert.equal(m.tabBarContainerMaxWidth, undefined)
    }
  })
}
