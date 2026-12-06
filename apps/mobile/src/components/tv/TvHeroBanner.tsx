import React, { memo } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { TvFocusable } from '../TvFocusable'
import { OptimizedImage } from '../OptimizedImage'
import { TV_THEME, type TvLayoutMetrics } from '../../utils/tv'

interface Props {
  title: string
  subtitle?: string
  description: string
  badgeLabel: string
  badgeEmoji?: string
  backdropUri?: string | null
  metaItems?: string[]
  metrics: TvLayoutMetrics
  onPlay: () => void
  onMoreInfo: () => void
  hasPreferredFocus?: boolean
}

/**
 * Full-bleed Netflix-style Hero Banner for Android TV featuring a high-res backdrop visual,
 * multi-stop dark scrims for 10-foot legibility, and clear "Lire" / "Plus d'infos" buttons.
 */
export const TvHeroBanner = memo(function TvHeroBanner({
  title,
  subtitle,
  description,
  badgeLabel,
  badgeEmoji = '★',
  backdropUri,
  metaItems = [],
  metrics,
  onPlay,
  onMoreInfo,
  hasPreferredFocus = true,
}: Props) {
  return (
    <View style={[styles.container, { height: metrics.heroHeight }]}>
      {/* High-resolution background visual */}
      {backdropUri ? (
        <OptimizedImage
          uri={backdropUri}
          priority="high"
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={220}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.fallbackArt]}>
          <View style={styles.orbBlue} />
          <View style={styles.orbGold} />
        </View>
      )}

      {/* Layered cinema scrims for high contrast on any thumbnail */}
      <View style={styles.scrimTop} pointerEvents="none" />
      <View style={styles.scrimLeft} pointerEvents="none" />
      <View style={styles.scrimLeftDeep} pointerEvents="none" />
      <View style={styles.scrimBottom} pointerEvents="none" />

      {/* Hero Foreground Content */}
      <View
        style={[
          styles.content,
          {
            paddingHorizontal: metrics.overscanX,
            paddingBottom: Math.round(metrics.overscanY * 1.1),
          },
        ]}
      >
        {/* Featured Badge */}
        <View style={styles.badgeRow}>
          <View style={styles.featuredBadge}>
            <Text style={styles.featuredBadgeText}>
              {badgeEmoji} À LA UNE
            </Text>
          </View>
          <View style={styles.categoryPill}>
            <Text style={styles.categoryPillText}>{badgeLabel}</Text>
          </View>
          {metaItems.map((item) => (
            <View key={item} style={styles.metaChip}>
              <Text style={styles.metaChipText}>{item}</Text>
            </View>
          ))}
        </View>

        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}

        <Text
          style={[styles.title, { fontSize: metrics.heroTitleSize, lineHeight: Math.round(metrics.heroTitleSize * 1.15) }]}
          numberOfLines={2}
        >
          {title}
        </Text>

        <Text
          style={[styles.desc, { fontSize: metrics.heroBodySize, lineHeight: Math.round(metrics.heroBodySize * 1.45) }]}
          numberOfLines={3}
        >
          {description}
        </Text>

        {/* Primary Streaming Actions: Lire & Plus d'infos */}
        <View style={styles.actions}>
          <TvFocusable
            onPress={onPlay}
            hasTVPreferredFocus={hasPreferredFocus}
            focusColor={TV_THEME.gold}
            focusScale={1.06}
            style={styles.playBtn}
          >
            <Text style={styles.playBtnIcon}>▶</Text>
            <Text style={styles.playBtnText}>Lire</Text>
          </TvFocusable>

          <TvFocusable
            onPress={onMoreInfo}
            focusColor={TV_THEME.focusBorder}
            focusScale={1.06}
            style={styles.infoBtn}
          >
            <Text style={styles.infoBtnIcon}>ⓘ</Text>
            <Text style={styles.infoBtnText}>Plus d&apos;infos</Text>
          </TvFocusable>
        </View>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    width: '100%',
    position: 'relative',
    justifyContent: 'flex-end',
    backgroundColor: '#0f172a',
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomColor: TV_THEME.border,
  },
  fallbackArt: {
    backgroundColor: '#0d1b33',
    overflow: 'hidden',
  },
  orbBlue: {
    position: 'absolute',
    right: -60,
    top: -60,
    width: 380,
    height: 380,
    borderRadius: 190,
    backgroundColor: 'rgba(28, 144, 216, 0.28)',
  },
  orbGold: {
    position: 'absolute',
    right: 140,
    bottom: -80,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(251, 191, 36, 0.14)',
  },
  scrimTop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(9, 13, 22, 0.25)',
  },
  scrimLeft: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '72%',
    backgroundColor: 'rgba(9, 13, 22, 0.62)',
  },
  scrimLeftDeep: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '45%',
    backgroundColor: 'rgba(9, 13, 22, 0.52)',
  },
  scrimBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '58%',
    backgroundColor: 'rgba(9, 13, 22, 0.72)',
  },
  content: {
    zIndex: 5,
    maxWidth: 780,
    gap: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  featuredBadge: {
    backgroundColor: TV_THEME.gold,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  featuredBadgeText: {
    color: '#090D16',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  categoryPill: {
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  categoryPillText: {
    color: '#bae6fd',
    fontSize: 12,
    fontWeight: '800',
  },
  metaChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  metaChipText: {
    color: '#e2e8f0',
    fontSize: 12,
    fontWeight: '700',
  },
  subtitle: {
    color: '#93c5fd',
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  title: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  desc: {
    color: TV_THEME.textSecondary,
    fontWeight: '500',
    maxWidth: 640,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 8,
  },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: TV_THEME.primary,
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  playBtnIcon: {
    color: TV_THEME.primaryText,
    fontSize: 16,
    fontWeight: '900',
  },
  playBtnText: {
    color: TV_THEME.primaryText,
    fontSize: 17,
    fontWeight: '900',
  },
  infoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  infoBtnIcon: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '800',
  },
  infoBtnText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '800',
  },
})
