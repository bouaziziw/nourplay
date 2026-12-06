import React, { memo, useState } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { TvFocusable } from '../TvFocusable'
import { Logo } from '../Logo'
import { ChildCountdownTimer } from '../ChildCountdownTimer'
import { TV_THEME, type TvLayoutMetrics } from '../../utils/tv'

export type TvTabKey = 'home' | 'playlists' | 'videos' | 'favorites' | 'history'

interface TvNavItem {
  key: TvTabKey
  icon: string
  label: string
}

const NAV_ITEMS: TvNavItem[] = [
  { key: 'home', icon: '🏠', label: 'Accueil' },
  { key: 'playlists', icon: '🎬', label: 'Playlists' },
  { key: 'videos', icon: '🍿', label: 'Vidéos' },
  { key: 'favorites', icon: '❤️', label: 'Favoris' },
  { key: 'history', icon: '⏱️', label: 'Historique' },
]

interface Props {
  activeTab: TvTabKey
  onSelectTab: (tab: TvTabKey) => void
  onOpenProfiles: () => void
  onOpenParent: () => void
  metrics: TvLayoutMetrics
  session: {
    profileId: string
    displayName: string
    dailyLimitMin: number | null
    sessionLimitMin: number | null
    activatedAt: number
  } | null
  onTimerExpire?: () => void
}

/**
 * Netflix-style left navigation rail for Android TV.
 * Automatically expands to reveal full labels when any sidebar item receives D-pad focus.
 */
export const TvSidebar = memo(function TvSidebar({
  activeTab,
  onSelectTab,
  onOpenProfiles,
  onOpenParent,
  metrics,
  session,
  onTimerExpire,
}: Props) {
  const [focusedCount, setFocusedCount] = useState(0)
  const expanded = focusedCount > 0

  const handleFocus = () => setFocusedCount((c) => c + 1)
  const handleBlur = () => setFocusedCount((c) => Math.max(0, c - 1))

  const width = expanded ? metrics.sidebarExpandedWidth : metrics.sidebarCollapsedWidth

  return (
    <View
      style={[
        styles.sidebar,
        {
          width,
          paddingTop: metrics.overscanY,
          paddingBottom: metrics.overscanY,
          paddingLeft: Math.round(metrics.overscanX * 0.45),
          paddingRight: 12,
        },
        expanded && styles.sidebarExpanded,
      ]}
    >
      {/* Brand + Child Profile */}
      <View style={styles.brandBlock}>
        <Logo size="sm" dark showText={expanded} />
        {session ? (
          <View style={[styles.profilePill, !expanded && styles.profilePillCompact]}>
            <View style={styles.avatarDot}>
              <Text style={styles.avatarDotText}>
                {session.displayName.slice(0, 1).toUpperCase()}
              </Text>
            </View>
            {expanded ? (
              <Text style={styles.profileName} numberOfLines={1}>
                {session.displayName}
              </Text>
            ) : null}
          </View>
        ) : null}

        {session && expanded ? (
          <View style={styles.timerWrap}>
            <ChildCountdownTimer
              sessionLimitMin={session.sessionLimitMin}
              dailyLimitMin={session.dailyLimitMin}
              activatedAt={session.activatedAt}
              dark
              onExpire={onTimerExpire}
            />
          </View>
        ) : null}
      </View>

      {/* Main Nav Links */}
      <View style={styles.navList}>
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.key
          return (
            <TvFocusable
              key={item.key}
              onFocus={handleFocus}
              onBlur={handleBlur}
              onPress={() => onSelectTab(item.key)}
              focusScale={1.04}
              focusColor={TV_THEME.focusBorder}
              style={[
                styles.navBtn,
                isActive && styles.navBtnActive,
                !expanded && styles.navBtnCompact,
              ]}
              accessibilityLabel={item.label}
            >
              <Text style={styles.navIcon}>{item.icon}</Text>
              {expanded ? (
                <Text
                  style={[styles.navLabel, isActive && styles.navLabelActive]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              ) : null}
            </TvFocusable>
          )
        })}
      </View>

      {/* Bottom System Actions: Profiles & Parent Mode */}
      <View style={styles.bottomActions}>
        <TvFocusable
          onFocus={handleFocus}
          onBlur={handleBlur}
          onPress={onOpenProfiles}
          focusScale={1.04}
          style={[styles.navBtn, !expanded && styles.navBtnCompact]}
          accessibilityLabel="Profils Enfants"
        >
          <Text style={styles.navIcon}>👶</Text>
          {expanded ? (
            <Text style={styles.navLabel} numberOfLines={1}>
              Profils
            </Text>
          ) : null}
        </TvFocusable>

        <TvFocusable
          onFocus={handleFocus}
          onBlur={handleBlur}
          onPress={onOpenParent}
          focusScale={1.04}
          focusColor={TV_THEME.gold}
          style={[styles.navBtn, styles.parentBtn, !expanded && styles.navBtnCompact]}
          accessibilityLabel="Mode Parent"
        >
          <Text style={styles.navIcon}>🔒</Text>
          {expanded ? (
            <Text style={[styles.navLabel, styles.parentLabel]} numberOfLines={1}>
              Parent
            </Text>
          ) : null}
        </TvFocusable>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  sidebar: {
    backgroundColor: TV_THEME.sidebarBg,
    borderRightWidth: 1,
    borderRightColor: TV_THEME.border,
    justifyContent: 'space-between',
    zIndex: 30,
  },
  sidebarExpanded: {
    borderRightColor: TV_THEME.borderStrong,
    shadowColor: '#000',
    shadowOpacity: 0.65,
    shadowRadius: 24,
    shadowOffset: { width: 8, height: 0 },
    elevation: 18,
  },
  brandBlock: {
    gap: 12,
    alignItems: 'flex-start',
  },
  profilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(28, 144, 216, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 20,
    paddingVertical: 5,
    paddingHorizontal: 8,
    maxWidth: '100%',
  },
  profilePillCompact: {
    paddingHorizontal: 5,
  },
  avatarDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: TV_THEME.brandBlue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarDotText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '900',
  },
  profileName: {
    color: TV_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  timerWrap: {
    marginTop: 2,
  },
  navList: {
    gap: 8,
    marginVertical: 16,
  },
  bottomActions: {
    gap: 8,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  navBtnCompact: {
    justifyContent: 'center',
    paddingHorizontal: 0,
  },
  navBtnActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.18)',
    borderColor: 'rgba(56, 189, 248, 0.35)',
  },
  navIcon: {
    fontSize: 18,
  },
  navLabel: {
    color: TV_THEME.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  navLabelActive: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
  },
  parentBtn: {
    backgroundColor: 'rgba(251, 191, 36, 0.12)',
    borderColor: 'rgba(251, 191, 36, 0.25)',
  },
  parentLabel: {
    color: TV_THEME.gold,
    fontWeight: '800',
  },
})
