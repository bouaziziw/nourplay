import React, {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useRef,
} from 'react'
import { View, Text, StyleSheet, findNodeHandle } from 'react-native'
import { TvFocusable } from '../TvFocusable'
import { Logo } from '../Logo'
import { ChildCountdownTimer } from '../ChildCountdownTimer'
import { TV_THEME, type TvLayoutMetrics } from '../../utils/tv'
import { Baby, Clapperboard, Heart, History, House, Lock, Popcorn, type LucideIcon } from 'lucide-react-native'

export type TvTabKey = 'home' | 'playlists' | 'videos' | 'favorites' | 'history'

interface TvNavItem {
  key: TvTabKey
  icon: LucideIcon
  label: string
  accent: string
}

const NAV_ITEMS: TvNavItem[] = [
  { key: 'home', icon: House, label: 'Accueil', accent: '#38BDF8' },
  { key: 'playlists', icon: Clapperboard, label: 'Playlists', accent: '#A78BFA' },
  { key: 'videos', icon: Popcorn, label: 'Vidéos', accent: '#34D399' },
  { key: 'favorites', icon: Heart, label: 'Favoris', accent: '#FB7185' },
  { key: 'history', icon: History, label: 'Historique', accent: '#FBBF24' },
]

export interface TvSidebarHandle {
  focusActiveTab: () => void
  getActiveTabNodeHandle: () => number | undefined
}

interface Props {
  activeTab: TvTabKey
  onSelectTab: (tab: TvTabKey) => void
  onOpenProfiles: () => void
  onOpenParent: () => void
  onMenuFocusChange?: (inMenu: boolean) => void
  contentFocusHandle?: number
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
 * Persistent Netflix/OOKOO-style left navigation rail for Android TV.
 * Always displays both clear icons and readable labels without overlapping content,
 * preventing Android FocusFinder horizontal traps and giving unambiguous 10-foot navigation.
 */
export const TvSidebar = memo(
  forwardRef<TvSidebarHandle, Props>(function TvSidebar(
    {
      activeTab,
      onSelectTab,
      onOpenProfiles,
      onOpenParent,
      onMenuFocusChange,
      contentFocusHandle,
      metrics,
      session,
      onTimerExpire,
    },
    ref,
  ) {
    const tabRefs = useRef<Record<TvTabKey, View | null>>({
      home: null,
      playlists: null,
      videos: null,
      favorites: null,
      history: null,
    })

    const getActiveTabNodeHandle = useCallback(() => {
      const node = tabRefs.current[activeTab]
      if (!node) return undefined
      const handle = findNodeHandle(node)
      return typeof handle === 'number' ? handle : undefined
    }, [activeTab])

    const focusActiveTab = useCallback(() => {
      const node = tabRefs.current[activeTab]
      try {
        ;(node as unknown as { focus?: () => void } | null)?.focus?.()
      } catch {
        // Ignore if unmounted
      }
    }, [activeTab])

    useImperativeHandle(
      ref,
      () => ({
        focusActiveTab,
        getActiveTabNodeHandle,
      }),
      [focusActiveTab, getActiveTabNodeHandle],
    )

    const handleFocus = useCallback(() => {
      onMenuFocusChange?.(true)
    }, [onMenuFocusChange])

    const handleBlur = useCallback(() => {
      onMenuFocusChange?.(false)
    }, [onMenuFocusChange])

    const padLeft = Math.round(metrics.overscanX * 0.45)
    const labelSize = Math.round(14 * Math.min(metrics.scale, 1.35))

    return (
      <View
        style={[
          styles.sidebar,
          {
            width: metrics.sidebarWidth,
            paddingTop: metrics.overscanY,
            paddingBottom: metrics.overscanY,
            paddingLeft: padLeft,
            paddingRight: 12,
          },
        ]}
      >
        {/* Brand + Active Child Profile */}
        <View style={styles.brandBlock}>
          <Logo size="sm" dark showText />
          {session ? (
            <View style={styles.profilePill}>
              <View style={styles.avatarDot}>
                <Text style={styles.avatarDotText}>
                  {session.displayName.slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <Text style={styles.profileName} numberOfLines={1}>
                {session.displayName}
              </Text>
            </View>
          ) : null}

          {session ? (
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

        {/* Main Navigation Links (Icons + Labels always visible) */}
        <View style={styles.navList}>
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.key
            return (
              <TvFocusable
                key={item.key}
                ref={(node) => {
                  tabRefs.current[item.key] = node
                }}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onPress={() => onSelectTab(item.key)}
                nextFocusRight={contentFocusHandle}
                focusScale={1.04}
                focusColor={TV_THEME.focusBorder}
                focusStyle={styles.navBtnFocused}
                style={[
                  styles.navBtn,
                  isActive && [
                    styles.navBtnActive,
                    { borderColor: item.accent, backgroundColor: 'rgba(56, 189, 248, 0.2)' },
                  ],
                ]}
                accessibilityLabel={item.label}
                accessibilityState={{ selected: isActive }}
              >
                <item.icon size={22} color={isActive ? item.accent : TV_THEME.textSecondary} strokeWidth={2.25} />
                <Text
                  style={[
                    styles.navLabel,
                    { fontSize: labelSize },
                    isActive && styles.navLabelActive,
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </TvFocusable>
            )
          })}
        </View>

        {/* Bottom Profile & Parent Gate */}
        <View style={styles.bottomActions}>
          <TvFocusable
            onFocus={handleFocus}
            onBlur={handleBlur}
            onPress={onOpenProfiles}
            nextFocusRight={contentFocusHandle}
            focusScale={1.04}
            focusColor={TV_THEME.focusAccent}
            focusStyle={styles.navBtnFocused}
            style={styles.navBtn}
            accessibilityLabel="Profils Enfants"
          >
            <Baby size={22} color={TV_THEME.textSecondary} strokeWidth={2.25} />
            <Text style={[styles.navLabel, { fontSize: labelSize }]} numberOfLines={1}>
              Profils
            </Text>
          </TvFocusable>

          <TvFocusable
            onFocus={handleFocus}
            onBlur={handleBlur}
            onPress={onOpenParent}
            nextFocusRight={contentFocusHandle}
            focusScale={1.04}
            focusColor={TV_THEME.gold}
            focusStyle={styles.parentBtnFocused}
            style={[styles.navBtn, styles.parentBtn]}
            accessibilityLabel="Mode Parent"
          >
            <Lock size={22} color={TV_THEME.gold} strokeWidth={2.25} />
            <Text style={[styles.navLabel, styles.parentLabel, { fontSize: labelSize }]} numberOfLines={1}>
              Parent
            </Text>
          </TvFocusable>
        </View>
      </View>
    )
  }),
)

const styles = StyleSheet.create({
  sidebar: {
    backgroundColor: TV_THEME.sidebarBg,
    borderRightWidth: 1,
    borderRightColor: TV_THEME.borderStrong,
    justifyContent: 'space-between',
    zIndex: 20,
  },
  brandBlock: {
    gap: 10,
    alignItems: 'flex-start',
  },
  profilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(28, 144, 216, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    borderRadius: 20,
    paddingVertical: 5,
    paddingHorizontal: 9,
    maxWidth: '100%',
  },
  avatarDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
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
    gap: 6,
    marginVertical: 12,
  },
  bottomActions: {
    gap: 8,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
  },
  navBtnActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.22)',
    borderColor: 'rgba(56, 189, 248, 0.5)',
  },
  navBtnFocused: {
    backgroundColor: 'rgba(56, 189, 248, 0.3)',
  },
  navLabel: {
    color: TV_THEME.textSecondary,
    fontWeight: '700',
    flexShrink: 1,
  },
  navLabelActive: {
    color: TV_THEME.textPrimary,
    fontWeight: '900',
  },
  parentBtn: {
    backgroundColor: 'rgba(251, 191, 36, 0.14)',
    borderColor: 'rgba(251, 191, 36, 0.35)',
  },
  parentBtnFocused: {
    backgroundColor: 'rgba(251, 191, 36, 0.28)',
  },
  parentLabel: {
    color: TV_THEME.gold,
    fontWeight: '800',
  },
})
