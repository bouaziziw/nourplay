import React, { useState, useCallback, useRef, useMemo } from 'react'
import {
  Animated,
  TouchableOpacity,
  StyleSheet,
  View,
  type TouchableOpacityProps,
  type StyleProp,
  type ViewStyle,
  type NativeSyntheticEvent,
  type TargetedEvent,
} from 'react-native'
import { isTVDevice, TV_THEME } from '../utils/tv'

export interface TvFocusableProps extends TouchableOpacityProps {
  children: React.ReactNode
  /** Extra style applied only while focused on TV */
  focusStyle?: StyleProp<ViewStyle>
  /** Border highlight color when focused (defaults to high-contrast white on dark TV) */
  focusColor?: string
  /** Subtle scale factor when focused on TV (defaults to 1.05) */
  focusScale?: number
  /** Disable border ring when custom focus styling is rendered inside */
  hideFocusBorder?: boolean
}

const OUTER_LAYOUT_KEYS = new Set([
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'minWidth',
  'maxWidth',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
  'marginStart',
  'marginEnd',
  'alignSelf',
  'position',
  'top',
  'bottom',
  'left',
  'right',
  'zIndex',
])

function splitLayoutAndVisualStyle(styleProp: StyleProp<ViewStyle>): {
  outerStyle: ViewStyle
  innerStyle: ViewStyle
  fillsContainerWidth: boolean
} {
  const flat = StyleSheet.flatten(styleProp) as Record<string, unknown> | undefined
  if (!flat) {
    return { outerStyle: {}, innerStyle: {}, fillsContainerWidth: false }
  }

  const outerStyle: Record<string, unknown> = {}
  const innerStyle: Record<string, unknown> = {}

  for (const [key, val] of Object.entries(flat)) {
    if (val === undefined) continue
    if (OUTER_LAYOUT_KEYS.has(key)) {
      outerStyle[key] = val
    } else {
      innerStyle[key] = val
    }
  }

  const fillsContainerWidth =
    outerStyle.width !== undefined ||
    outerStyle.flex !== undefined ||
    outerStyle.flexGrow !== undefined ||
    outerStyle.flexBasis !== undefined

  return {
    outerStyle: outerStyle as ViewStyle,
    innerStyle: innerStyle as ViewStyle,
    fillsContainerWidth,
  }
}

/**
 * Drop-in TouchableOpacity replacement with smooth 60fps D-pad focus visuals on Android TV
 * (native-driver zoom animation, non-shifting focus ring, high-contrast border) while keeping mobile touch identical.
 */
export function TvFocusable({
  children,
  style,
  focusStyle,
  focusColor = TV_THEME.focusBorder,
  focusScale = 1.05,
  hideFocusBorder = false,
  onFocus,
  onBlur,
  focusable = true,
  activeOpacity = 0.85,
  disabled,
  ...rest
}: TvFocusableProps) {
  const [focused, setFocused] = useState(false)
  const isTV = isTVDevice()
  const scaleAnim = useRef(new Animated.Value(1)).current

  const handleFocus = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      setFocused(true)
      if (isTV && !disabled) {
        Animated.timing(scaleAnim, {
          toValue: focusScale,
          duration: 95,
          useNativeDriver: true,
        }).start()
      }
      onFocus?.(e)
    },
    [isTV, disabled, focusScale, scaleAnim, onFocus],
  )

  const handleBlur = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      setFocused(false)
      if (isTV) {
        Animated.timing(scaleAnim, {
          toValue: 1,
          duration: 85,
          useNativeDriver: true,
        }).start()
      }
      onBlur?.(e)
    },
    [isTV, scaleAnim, onBlur],
  )

  const { outerStyle, innerStyle, fillsContainerWidth } = useMemo(
    () => splitLayoutAndVisualStyle(style as StyleProp<ViewStyle>),
    [style],
  )

  const showFocus = isTV && focused && !disabled
  const resolvedRadius = typeof innerStyle.borderRadius === 'number' ? innerStyle.borderRadius : 12

  return (
    <Animated.View
      style={[
        outerStyle,
        isTV && { transform: [{ scale: scaleAnim }] },
        showFocus && styles.focusedContainer,
      ]}
    >
      <TouchableOpacity
        {...rest}
        disabled={disabled}
        focusable={disabled ? false : focusable}
        activeOpacity={activeOpacity}
        onFocus={handleFocus}
        onBlur={handleBlur}
        style={[
          innerStyle,
          fillsContainerWidth && styles.fillWidth,
          showFocus && focusStyle,
        ]}
      >
        {children}
        {showFocus && !hideFocusBorder ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.focusRing,
              {
                borderColor: focusColor,
                borderRadius: resolvedRadius,
              },
            ]}
          />
        ) : null}
      </TouchableOpacity>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  fillWidth: {
    width: '100%',
  },
  focusedContainer: {
    zIndex: 20,
  },
  focusRing: {
    borderWidth: 3.5,
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
  },
})
