import React, { memo, useCallback, useRef } from 'react'
import { View, Text, FlatList, StyleSheet, Platform } from 'react-native'
import { TvFocusable } from '../TvFocusable'
import { OptimizedImage } from '../OptimizedImage'
import { TV_THEME, type TvLayoutMetrics } from '../../utils/tv'

export interface TvRowItem {
  id: string
  title: string
  subtitle?: string
  thumbnailUrl?: string | null
  badgeText?: string
  fallbackColor?: string
  fallbackEmoji?: string
  progressPct?: number
}

interface CardProps {
  item: TvRowItem
  index: number
  cardWidth: number
  titleSize: number
  onPress: (item: TvRowItem) => void
  onFocusItem: (index: number) => void
}

const TvPosterCard = memo(function TvPosterCard({
  item,
  index,
  cardWidth,
  titleSize,
  onPress,
  onFocusItem,
}: CardProps) {
  return (
    <TvFocusable
      onPress={() => onPress(item)}
      onFocus={() => onFocusItem(index)}
      focusScale={1.07}
      focusColor={TV_THEME.focusBorder}
      style={[styles.card, { width: cardWidth }]}
    >
      <View style={[styles.poster, { backgroundColor: item.fallbackColor ?? '#13233d' }]}>
        {item.thumbnailUrl ? (
          <OptimizedImage
            uri={item.thumbnailUrl}
            style={StyleSheet.absoluteFill}
            recyclingKey={item.id}
          />
        ) : (
          <Text style={styles.fallbackEmoji}>{item.fallbackEmoji ?? '🎬'}</Text>
        )}

        {/* Bottom gradient vignette */}
        <View style={styles.posterScrim} pointerEvents="none" />

        {/* Play indicator */}
        <View style={styles.playPill} pointerEvents="none">
          <Text style={styles.playPillIcon}>▶</Text>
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
  title: string
  emoji?: string
  items: TvRowItem[]
  metrics: TvLayoutMetrics
  onPressItem: (item: TvRowItem) => void
  onFocusRow?: () => void
}

/**
 * Horizontal Netflix-style streaming row with smooth D-pad index scrolling,
 * high-contrast 16:9 poster cards, and lightweight FlatList virtualization.
 */
export const TvContentRow = memo(function TvContentRow({
  title,
  emoji,
  items,
  metrics,
  onPressItem,
  onFocusRow,
}: RowProps) {
  const listRef = useRef<FlatList<TvRowItem> | null>(null)

  const handleFocusItem = useCallback(
    (index: number) => {
      onFocusRow?.()
      try {
        listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.22 })
      } catch {
        // Ignore before layout
      }
    },
    [onFocusRow],
  )

  if (items.length === 0) return null

  const itemStride = metrics.cardWidth + metrics.cardGap

  return (
    <View style={styles.rowSection}>
      <View style={[styles.rowHeader, { paddingHorizontal: metrics.overscanX }]}>
        <Text style={[styles.rowTitle, { fontSize: metrics.sectionTitleSize }]}>
          {emoji ? `${emoji} ` : ''}{title}
        </Text>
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
        ItemSeparatorComponent={() => <View style={{ width: metrics.cardGap }} />}
        initialNumToRender={5}
        maxToRenderPerBatch={5}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        onScrollToIndexFailed={() => {}}
        getItemLayout={(_, index) => ({
          length: itemStride,
          offset: itemStride * index,
          index,
        })}
        renderItem={({ item, index }) => (
          <TvPosterCard
            item={item}
            index={index}
            cardWidth={metrics.cardWidth}
            titleSize={metrics.cardTitleSize}
            onPress={onPressItem}
            onFocusItem={handleFocusItem}
          />
        )}
      />
    </View>
  )
})

const styles = StyleSheet.create({
  rowSection: {
    marginBottom: 14,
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
    color: TV_THEME.textMuted,
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden',
  },
  card: {
    borderRadius: 14,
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
    fontSize: 38,
  },
  posterScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '45%',
    backgroundColor: 'rgba(9, 13, 22, 0.45)',
  },
  playPill: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(9, 13, 22, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPillIcon: {
    color: '#ffffff',
    fontSize: 11,
    marginLeft: 2,
  },
  badge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(9, 13, 22, 0.82)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  badgeText: {
    color: TV_THEME.textPrimary,
    fontSize: 11,
    fontWeight: '800',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: TV_THEME.accent,
  },
  meta: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: TV_THEME.surface,
  },
  cardTitle: {
    color: TV_THEME.textPrimary,
    fontWeight: '800',
  },
  cardSubtitle: {
    color: TV_THEME.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
})
