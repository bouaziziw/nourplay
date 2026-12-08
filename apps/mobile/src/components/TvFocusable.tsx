import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type NativeSyntheticEvent,
  type PressableProps,
  type StyleProp,
  type TargetedEvent,
  type ViewStyle,
} from 'react-native'
import { isTVDevice, TV_THEME } from '../utils/tv'

export interface TvFocusableProps extends Omit<PressableProps, 'style' | 'children'> {
  children: React.ReactNode
  style?: StyleProp<ViewStyle>
  /** Extra style applied only while focused on TV */
  focusStyle?: StyleProp<ViewStyle>
  /** Border highlight color when focused (defaults to high-contrast white on dark TV) */
  focusColor?: string
  /** Subtle scale factor when focused on TV (defaults to 1.05) */
  focusScale?: number
  /** Disable border ring when custom focus styling is rendered inside */
  hideFocusBorder?: boolean
  /** Touch feedback opacity on mobile presses (defaults to 0.85) */
  activeOpacity?: number
  /** Android/Apple TV preferred initial focus */
  hasTVPreferredFocus?: boolean
  /** Native Android D-pad focus overrides */
  nextFocusUp?: number
  nextFocusDown?: number
  nextFocusLeft?: number
  nextFocusRight?: number
  nextFocusForward?: number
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
 * Drop-in interactive wrapper built on Pressable (not TouchableOpacity, which strips
 * onFocus/onBlur in React Native 0.88+) so D-pad focus rings, scale animation,
 * elevation glow, and nextFocus* overrides work reliably on Android TV / Google TV
 * while keeping mobile touch behavior identical.
 */
export const TvFocusable = forwardRef<View, TvFocusableProps>(function TvFocusable(
  {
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
  },
  forwardedRef,
) {
  const [focused, setFocused] = useState(false)
  const isTV = isTVDevice()
  const scaleAnim = useRef(new Animated.Value(1)).current
  const innerRef = useRef<React.ComponentRef<typeof Pressable> | null>(null)

  useImperativeHandle(forwardedRef, () => innerRef.current as unknown as View, [])

  const handleFocus = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      setFocused(true)
      if (isTV && !disabled) {
        Animated.timing(scaleAnim, {
          toValue: focusScale,
          duration: 90,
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
          duration: 80,
          useNativeDriver: true,
        }).start()
      }
      onBlur?.(e)
    },
    [isTV, scaleAnim, onBlur],
  )

  const { outerStyle, innerStyle, fillsContainerWidth } = useMemo(
    () => splitLayoutAndVisualStyle(style),
    [style],
  )

  const showFocus = isTV && focused && !disabled
  const resolvedRadius = typeof innerStyle.borderRadius === 'number' ? innerStyle.borderRadius : 12

  return (
    <Animated.View
      style={[
        outerStyle,
        isTV && { transform: [{ scale: scaleAnim }] },
        showFocus && [
          styles.focusedContainer,
          {
            shadowColor: focusColor,
          },
        ],
      ]}
    >
      <Pressable
        ref={innerRef}
        {...rest}
        disabled={disabled}
        focusable={disabled ? false : focusable}
        onFocus={handleFocus}
        onBlur={handleBlur}
        style={({ pressed }) => [
          innerStyle,
          fillsContainerWidth && styles.fillWidth,
          pressed && !disabled && { opacity: activeOpacity },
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
      </Pressable>
    </Animated.View>
  )
})

const styles = StyleSheet.create({
  fillWidth: {
    width: '100%',
  },
  focusedContainer: {
    zIndex: 25,
    shadowOpacity: 0.72,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 16,
  },
  focusRing: {
    zIndex: 50,
    borderWidth: 4,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
  },
})
