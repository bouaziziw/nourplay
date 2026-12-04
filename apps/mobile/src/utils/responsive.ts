export interface LayoutMetrics {
  width: number
  height: number
  isCompact: boolean
  isTablet: boolean
  profileColumns: number
  tabBarBottomPadding: number
  tabBarContainerMaxWidth: number | undefined
  tabItemMinHeight: number
  tabLabelFontSize: number
}

export function computeLayoutMetrics(width: number, height: number, bottomInset = 0): LayoutMetrics {
  const safeWidth = Math.max(width, 280)
  const isCompact = safeWidth < 360
  const isTablet = safeWidth >= 600
  const profileColumns = safeWidth >= 900 ? 4 : safeWidth >= 600 ? 3 : 2
  // Keep at least 12px clearance above bottom edge + full Android gesture/nav bar inset
  const tabBarBottomPadding = Math.max(bottomInset, 10) + 6
  const tabBarContainerMaxWidth = isTablet ? 640 : undefined
  const tabItemMinHeight = isCompact ? 50 : 54
  const tabLabelFontSize = isCompact ? 11 : 12

  return {
    width: safeWidth,
    height,
    isCompact,
    isTablet,
    profileColumns,
    tabBarBottomPadding,
    tabBarContainerMaxWidth,
    tabItemMinHeight,
    tabLabelFontSize,
  }
}
