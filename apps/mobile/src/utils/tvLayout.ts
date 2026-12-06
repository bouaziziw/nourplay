/** Safe overscan padding baseline (5% on 1080p/720p TV screens) */
export const TV_OVERSCAN = {
  horizontal: 48,
  vertical: 28,
} as const

export const TV_THEME = {
  bg: '#090D16',
  bgElevated: '#101726',
  surface: '#162033',
  surfaceMuted: '#1E293B',
  sidebarBg: 'rgba(10, 15, 26, 0.96)',
  border: 'rgba(255, 255, 255, 0.12)',
  borderStrong: 'rgba(255, 255, 255, 0.22)',
  focusBorder: '#FFFFFF',
  focusAccent: '#38BDF8',
  accent: '#38BDF8',
  gold: '#FBBF24',
  primary: '#FFFFFF',
  primaryText: '#090D16',
  brandBlue: '#1C90D8',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  danger: '#EF4444',
  success: '#10B981',
} as const

export type TvResolutionTier = 'HD' | 'FHD' | '4K'

export interface TvLayoutMetrics {
  width: number
  height: number
  tier: TvResolutionTier
  scale: number
  overscanX: number
  overscanY: number
  sidebarCollapsedWidth: number
  sidebarExpandedWidth: number
  cardWidth: number
  cardGap: number
  heroHeight: number
  heroTitleSize: number
  heroBodySize: number
  sectionTitleSize: number
  cardTitleSize: number
  gridColumns: number
}

/**
 * Computes responsive 10-foot layout metrics for Android TV / Smart TV screens
 * across HD (720p / 960dp), Full HD (1080p / 1920dp), and 4K (2160p / 3840dp).
 */
export function computeTvLayoutMetrics(width: number, height: number): TvLayoutMetrics {
  const safeW = Math.max(width, 960)
  const safeH = Math.max(height, 540)

  let tier: TvResolutionTier = 'HD'
  if (safeW >= 2400) {
    tier = '4K'
  } else if (safeW >= 1400) {
    tier = 'FHD'
  }

  // Baseline 960dp (standard Android TV 1080p at density 2x) -> scale 1.0
  // 1920dp -> ~1.35, 3840dp -> ~1.9
  const rawScale = safeW / 960
  const scale = Number(Math.min(Math.max(rawScale, 1), 2.0).toFixed(2))

  const overscanX = Math.round(Math.max(44, safeW * 0.042))
  const overscanY = Math.round(Math.max(24, safeH * 0.042))

  const sidebarCollapsedWidth = Math.round(74 * Math.min(scale, 1.5))
  const sidebarExpandedWidth = Math.round(212 * Math.min(scale, 1.5))

  const cardWidth = Math.round(236 * Math.min(scale, 1.65))
  const cardGap = Math.round(18 * Math.min(scale, 1.5))
  const heroHeight = Math.round(Math.min(Math.max(safeH * 0.56, 310), 740))

  const heroTitleSize = Math.round(32 * Math.min(scale, 1.55))
  const heroBodySize = Math.round(15 * Math.min(scale, 1.45))
  const sectionTitleSize = Math.round(20 * Math.min(scale, 1.45))
  const cardTitleSize = Math.round(14 * Math.min(scale, 1.35))

  const gridColumns = safeW >= 2200 ? 4 : safeW >= 1200 ? 4 : 3

  return {
    width: safeW,
    height: safeH,
    tier,
    scale,
    overscanX,
    overscanY,
    sidebarCollapsedWidth,
    sidebarExpandedWidth,
    cardWidth,
    cardGap,
    heroHeight,
    heroTitleSize,
    heroBodySize,
    sectionTitleSize,
    cardTitleSize,
    gridColumns,
  }
}

/**
 * Computes an exact pixel/dp card width for TV FlatList grids so cards
 * never collapse or misalign across HD, Full HD, and 4K screens.
 */
export function computeTvGridCardWidth(
  metrics: TvLayoutMetrics,
  options?: { withSidebar?: boolean },
): number {
  const sidebarW = options?.withSidebar ? metrics.sidebarCollapsedWidth : 0
  const availableW = Math.max(320, metrics.width - sidebarW - metrics.overscanX * 2)
  const totalGaps = metrics.cardGap * (metrics.gridColumns - 1)
  return Math.floor((availableW - totalGaps) / metrics.gridColumns)
}
