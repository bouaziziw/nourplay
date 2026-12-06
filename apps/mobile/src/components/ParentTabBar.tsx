import React, { useEffect, useState } from 'react'
import {
  Keyboard, Platform, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native'
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { computeLayoutMetrics } from '../utils/responsive'
import { TV_THEME } from '../utils/tv'
import { TvFocusable } from './TvFocusable'

const TAB_ICONS: Record<string, string> = {
  Home: '🏠',
  Playlists: '📋',
  Videos: '🎬',
  Account: '👤',
}

export function ParentTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [keyboardVisible, setKeyboardVisible] = useState(false)

  useEffect(() => {
    if (Platform.OS !== 'android') return
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true))
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false))
    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [])

  if (keyboardVisible) {
    return null
  }

  const metrics = computeLayoutMetrics(width, height, insets.bottom)

  return (
    <View
      style={[
        styles.outer,
        {
          paddingBottom: metrics.tabBarBottomPadding,
          paddingHorizontal: metrics.isCompact ? 8 : 14,
        },
      ]}
    >
      <View
        style={[
          styles.dock,
          metrics.tabBarContainerMaxWidth ? { maxWidth: metrics.tabBarContainerMaxWidth, alignSelf: 'center', width: '100%' } : null,
        ]}
      >
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key]
          const label =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : options.title ?? route.name
          const isFocused = state.index === index
          const icon = TAB_ICONS[route.name] ?? '•'

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            })

            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params)
            }
          }

          const onLongPress = () => {
            navigation.emit({
              type: 'tabLongPress',
              target: route.key,
            })
          }

          return (
            <TvFocusable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
              testID={options.tabBarButtonTestID}
              onPress={onPress}
              onLongPress={onLongPress}
              activeOpacity={0.75}
              focusColor={TV_THEME.focusAccent}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
              style={[
                styles.tabBtn,
                { minHeight: metrics.tabItemMinHeight },
                isFocused && styles.tabBtnActive,
              ]}
            >
              <Text style={[styles.icon, !isFocused && styles.iconInactive]}>{icon}</Text>
              <Text
                style={[
                  styles.label,
                  { fontSize: metrics.tabLabelFontSize },
                  isFocused ? styles.labelActive : styles.labelInactive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {label}
              </Text>
            </TvFocusable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  outer: {
    backgroundColor: '#ffffff',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderRadius: 20,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  tabBtnActive: {
    backgroundColor: '#e0f2fe',
  },
  icon: {
    fontSize: 20,
    marginBottom: 2,
  },
  iconInactive: {
    opacity: 0.65,
  },
  label: {
    fontWeight: '700',
    textAlign: 'center',
  },
  labelActive: {
    color: '#0369a1',
  },
  labelInactive: {
    color: '#64748b',
  },
})
