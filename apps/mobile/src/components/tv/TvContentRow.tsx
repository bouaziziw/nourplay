import React, { memo, useCallback, useEffect, useRef } from 'react'
import { View, Text, FlatList, StyleSheet, findNodeHandle } from 'react-native'
import { TvFocusable } from '../TvFocusable'
import { OptimizedImage } from '../OptimizedImage'
import { TV_THEME, type TvLayoutMetrics } from '../../utils/tv'
import { Clapperboard, Play, type LucideIcon } from 'lucide-react-native'

export interface TvRowItem {
  id: string
  title: string
  subtitle?: string
  thumbnailUrl?: string | null
  badgeText?: string
  fallbackColor?: string
  /** Category emoji for playlist posters; other items get a generic film icon. */
  fallbackEmoji?: string
  accentColor?: string
  progressPct?: number
}

interface CardProps {
  item: TvRowItem
  index: number
  cardWidth: number
  titleSize: number
  menuFocusHandle?: number
  nextFocusUpHandle?: number
  nextFocusDownHandle?: number
  onRegisterCardRef: (index: number, node: View | null) => void
  onPress: (item: TvRowItem) => void
  onFocusItem: (index: number, node: View | null) => void
}

const TvPosterCard = memo(function TvPosterCard({
  item,
  index,
  cardWidth,
  titleSize,
  menuFocusHandle,
  nextFocusUpHandle,
  nextFocusDownHandle,
  onRegisterCardRef,
  onPress,
  onFocusItem,
}: CardProps) {
  const cardRef = useRef<View | null>(null)
  const accent = item.accentColor ?? TV_THEME.accent

  const setRef = useCallback(
    (node: View | null) => {
      cardRef.current = node
      onRegisterCardRef(index, node)
    },
    [index, onRegisterCardRef],
  )

  return (
    <TvFocusable
      ref={setRef}
      onPress={() => onPress(item)}
      onFocus={() => onFocusItem(index, cardRef.current)}
      nextFocusLeft={index === 0 ? menuFocusHandle : undefined}
      nextFocusUp={nextFocusUpHandle}
      nextFocusDown={nextFocusDownHandle}
      focusScale={1.06}
      focusColor={TV_THEME.focusBorder}
      focusStyle={{ backgroundColor: '#1e293b' }}
      style={[styles.card, { width: cardWidth }]}
    >
      <View style={[styles.poster, { backgroundColor: item.fallbackColor ?? '#13233d' }]}>
        {item.thumbnailUrl ? (
          <OptimizedImage
            uri={item.thumbnailUrl}
            variant="card"
            style={StyleSheet.absoluteFill}
            recyclingKey={item.id}
          />
        ) : (
          item.fallbackEmoji ? <Text style={styles.fallbackEmoji}>{item.fallbackEmoji}</Text> : <Clapperboard size={40} color="rgba(255,255,255,0.7)" strokeWidth={1.5} />
        )}

        {/* Bottom gradient vignette */}
        <View style={styles.posterScrim} pointerEvents="none" />

        {/* Colorful kid-friendly play pill */}
        <View style={[styles.playPill, { borderColor: accent }]} pointerEvents="none">
          <Play size={14} color="#ffffff" fill="#ffffff" style={{ marginLeft: 2 }} />
        </View>

        {/* Top-right badge (duration / count) */}
        {item.badgeText ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.badgeText}</Text>
          </View>
        ) : null}

        {/* Resume progress bar */}
        {typeof item.progressPct === 'number' && item.progressPct > 0 ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(4, item.progressPct))}%` }]} />
          </View>
        ) : null}
      </View>

      <View style={styles.meta}>
        <View style={[styles.accentBar, { backgroundColor: accent }]} />
        <Text style={[styles.cardTitle, { fontSize: titleSize }]} numberOfLines={1}>
          {item.title}
        </Text>
        {item.subtitle ? (
          <Text style={styles.cardSubtitle} numberOfLines={1}>
            {item.subtitle}
          </Text>
        ) : null}
      </View>
    </TvFocusable>
  )
})

interface RowProps {
  rowIndex: number
  title: string
  icon?: LucideIcon
  items: TvRowItem[]
  metrics: TvLayoutMetrics
  menuFocusHandle?: number
  nextFocusUpHandle?: number
  nextFocusDownHandle?: number
  onRegisterRowHandle?: (rowIndex: number, handle: number | undefined) => void
  onPressItem: (item: TvRowItem) => void
  onFocusRow?: (rowIndex: number, focusedNode: View | null) => void
}

/**
 * Horizontal Netflix/OOKOO-style streaming row with per-row focus memory,
 * high-contrast 16:9 poster cards, D-pad handle linking, and FlatList virtualization.
 */
export const TvContentRow = memo(function TvContentRow({
  rowIndex,
  title,
  icon: RowIcon,
  items,
  metrics,
  menuFocusHandle,
  nextFocusUpHandle,
  nextFocusDownHandle,
  onRegisterRowHandle,
  onPressItem,
  onFocusRow,
}: RowProps) {
  const listRef = useRef<FlatList<TvRowItem> | null>(null)
  const cardRefs = useRef<Map<number, View>>(new Map())
  const lastFocusedIndexRef = useRef(0)

  const publishRowHandle = useCallback(
    (index: number) => {
      if (!onRegisterRowHandle) return
      const targetView = cardRefs.current.get(index) ?? cardRefs.current.get(0)
      const handle = targetView ? findNodeHandle(targetView) : null
      onRegisterRowHandle(rowIndex, typeof handle === 'number' ? handle : undefined)
    },
    [onRegisterRowHandle, rowIndex],
  )

  const handleRegisterCardRef = useCallback(
    (index: number, node: View | null) => {
      if (node) {
        cardRefs.current.set(index, node)
        if (index === lastFocusedIndexRef.current || (index === 0 && !cardRefs.current.has(lastFocusedIndexRef.current))) {
          publishRowHandle(index)
        }
      } else {
        cardRefs.current.delete(index)
      }
    },
    [publishRowHandle],
  )

  useEffect(() => {
    publishRowHandle(lastFocusedIndexRef.current)
  }, [publishRowHandle, items.length])

  const handleFocusItem = useCallback(
    (index: number, node: View | null) => {
      lastFocusedIndexRef.current = index
      publishRowHandle(index)
      onFocusRow?.(rowIndex, node)
      try {
        listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.22 })
      } catch {
        // Ignore before layout
      }
    },
    [onFocusRow, publishRowHandle, rowIndex],
  )

  const renderSeparator = useCallback(
    () => <View style={{ width: metrics.cardGap }} />,
    [metrics.cardGap],
  )

  const itemStride = metrics.cardWidth + metrics.cardGap

  const getItemLayout = useCallback(
    (_: ArrayLike<TvRowItem> | null | undefined, index: number) => ({
      length: itemStride,
      offset: itemStride * index,
      index,
    }),
    [itemStride],
  )

  const renderItem = useCallback(
    ({ item, index }: { item: TvRowItem; index: number }) => (
      <TvPosterCard
        item={item}
        index={index}
        cardWidth={metrics.cardWidth}
        titleSize={metrics.cardTitleSize}
        menuFocusHandle={menuFocusHandle}
        nextFocusUpHandle={nextFocusUpHandle}
        nextFocusDownHandle={nextFocusDownHandle}
        onRegisterCardRef={handleRegisterCardRef}
        onPress={onPressItem}
        onFocusItem={handleFocusItem}
      />
    ),
    [
      metrics.cardWidth,
      metrics.cardTitleSize,
      menuFocusHandle,
      nextFocusUpHandle,
      nextFocusDownHandle,
      handleRegisterCardRef,
      onPressItem,
      handleFocusItem,
    ],
  )

  if (items.length === 0) return null

  return (
    <View style={styles.rowSection}>
      <View style={[styles.rowHeader, { paddingHorizontal: metrics.overscanX }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {RowIcon ? <RowIcon size={Math.round(metrics.sectionTitleSize * 1.1)} color={TV_THEME.focusBorder} strokeWidth={2.25} /> : null}
          <Text style={[styles.rowTitle, { fontSize: metrics.sectionTitleSize }]}>{title}</Text>
        </View>
        <Text style={styles.rowCount}>{items.length}</Text>
      </View>

      <FlatList
        ref={listRef}
        data={items}
        horizontal
        keyExtractor={(item) => item.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: metrics.overscanX,
          paddingVertical: 14,
        }}
        ItemSeparatorComponent={renderSeparator}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={5}
        removeClippedSubviews={false}
        onScrollToIndexFailed={() => {}}
        getItemLayout={getItemLayout}
        renderItem={renderItem}
      />
    </View>
  )
})

const styles = StyleSheet.create({
  rowSection: {
    marginBottom: 12,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 2,
  },
  rowTitle: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  rowCount: {
    color: '#bae6fd',
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
  },
  card: {
    borderRadius: 16,
    backgroundColor: TV_THEME.surface,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: TV_THEME.border,
  },
  poster: {
    width: '100%',
    aspectRatio: 16 / 9,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fallbackEmoji: {
    fontSize: 40,
  },
  posterScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '42%',
    backgroundColor: 'rgba(9, 13, 22, 0.45)',
  },
  playPill: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(9, 13, 22, 0.85)',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(9, 13, 22, 0.86)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  badgeText: {
    color: TV_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: TV_THEME.gold,
  },
  meta: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    backgroundColor: TV_THEME.surface,
    position: 'relative',
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 13,
    width: 28,
    height: 3,
    borderRadius: 2,
  },
  cardTitle: {
    color: TV_THEME.textPrimary,
    fontWeight: '800',
    marginTop: 2,
  },
  cardSubtitle: {
    color: TV_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
  },
})
