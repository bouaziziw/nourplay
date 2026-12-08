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
  accentColor?: string
  backdropUri?: string | null
  metaItems?: string[]
  metrics: TvLayoutMetrics
  onPlay: () => void
  onMoreInfo: () => void
  onFocusBanner?: () => void
  hasPreferredFocus?: boolean
  playButtonRef?: React.Ref<View>
  nextFocusLeftHandle?: number
  nextFocusDownHandle?: number
}

/**
 * Full-bleed Netflix/OOKOO-style Hero Banner for Android TV featuring a crisp backdrop visual,
 * low-overdraw cinema scrims for 10-foot legibility, and clear "Lire" / "Plus d'infos" buttons.
 */
export const TvHeroBanner = memo(function TvHeroBanner({
  title,
  subtitle,
  description,
  badgeLabel,
  badgeEmoji = '★',
  accentColor = TV_THEME.accent,
  backdropUri,
  metaItems = [],
  metrics,
  onPlay,
  onMoreInfo,
  onFocusBanner,
  hasPreferredFocus = true,
  playButtonRef,
  nextFocusLeftHandle,
  nextFocusDownHandle,
}: Props) {
  return (
    <View style={[styles.container, { height: metrics.heroHeight }]}>
      {/* Background visual */}
      {backdropUri ? (
        <OptimizedImage
          uri={backdropUri}
          variant="hero"
          priority="high"
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={180}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.fallbackArt]}>
          <View style={styles.orbBlue} />
          <View style={styles.orbGold} />
        </View>
      )}

      {/* Low-overdraw dual cinema scrims for high contrast */}
      <View style={styles.scrimLeft} pointerEvents="none" />
      <View style={styles.scrimBottom} pointerEvents="none" />

      {/* Hero Foreground Content */}
      <View
        style={[
          styles.content,
          {
            paddingHorizontal: metrics.overscanX,
            paddingBottom: Math.round(metrics.overscanY * 1.15),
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
          <View style={[styles.categoryPill, { borderColor: accentColor }]}>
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
          style={[
            styles.title,
            {
              fontSize: metrics.heroTitleSize,
              lineHeight: Math.round(metrics.heroTitleSize * 1.15),
            },
          ]}
          numberOfLines={2}
        >
          {title}
        </Text>

        <Text
          style={[
            styles.desc,
            {
              fontSize: metrics.heroBodySize,
              lineHeight: Math.round(metrics.heroBodySize * 1.42),
            },
          ]}
          numberOfLines={2}
        >
          {description}
        </Text>

        {/* Primary Streaming Actions: Lire & Plus d'infos */}
        <View style={styles.actions}>
          <TvFocusable
            ref={playButtonRef}
            onPress={onPlay}
            onFocus={onFocusBanner}
            hasTVPreferredFocus={hasPreferredFocus}
            nextFocusLeft={nextFocusLeftHandle}
            nextFocusDown={nextFocusDownHandle}
            focusColor={TV_THEME.focusBorder}
            focusScale={1.08}
            style={styles.playBtn}
          >
            <Text style={styles.playBtnIcon}>▶</Text>
            <Text style={styles.playBtnText}>Lire</Text>
          </TvFocusable>

          <TvFocusable
            onPress={onMoreInfo}
            onFocus={onFocusBanner}
            nextFocusDown={nextFocusDownHandle}
            focusColor={TV_THEME.gold}
            focusScale={1.08}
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
    backgroundColor: 'rgba(251, 191, 36, 0.16)',
  },
  scrimLeft: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '68%',
    backgroundColor: 'rgba(9, 13, 22, 0.72)',
  },
  scrimBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '62%',
    backgroundColor: 'rgba(9, 13, 22, 0.74)',
  },
  content: {
    zIndex: 5,
    maxWidth: 760,
    gap: 9,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  featuredBadge: {
    backgroundColor: TV_THEME.gold,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 8,
  },
  featuredBadgeText: {
    color: '#090D16',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  categoryPill: {
    backgroundColor: 'rgba(56, 189, 248, 0.22)',
    borderWidth: 1.5,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 8,
  },
  categoryPillText: {
    color: '#e0f2fe',
    fontSize: 12,
    fontWeight: '800',
  },
  metaChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  metaChipText: {
    color: '#f1f5f9',
    fontSize: 12,
    fontWeight: '700',
  },
  subtitle: {
    color: '#7dd3fc',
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
    maxWidth: 620,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 8,
  },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: TV_THEME.gold,
    paddingHorizontal: 30,
    paddingVertical: 14,
    borderRadius: 14,
  },
  playBtnIcon: {
    color: TV_THEME.primaryText,
    fontSize: 17,
    fontWeight: '900',
  },
  playBtnText: {
    color: TV_THEME.primaryText,
    fontSize: 18,
    fontWeight: '900',
  },
  infoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 26,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.34)',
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
