import React, { useState, useCallback, useRef } from 'react'
import {
  Animated,
  TouchableOpacity,
  StyleSheet,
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
  /** Subtle scale factor when focused on TV (defaults to 1.06) */
  focusScale?: number
  /** Disable border ring when custom focus styling is rendered inside */
  hideFocusBorder?: boolean
}

/**
 * Drop-in TouchableOpacity replacement with smooth 60fps D-pad focus visuals on Android TV
 * (native-driver zoom animation, crisp highlight border, elevation) while keeping mobile touch identical.
 */
export function TvFocusable({
  children,
  style,
  focusStyle,
  focusColor = TV_THEME.focusBorder,
  focusScale = 1.06,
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
          duration: 110,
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
          duration: 100,
          useNativeDriver: true,
        }).start()
      }
      onBlur?.(e)
    },
    [isTV, scaleAnim, onBlur],
  )

  const showFocus = isTV && focused && !disabled

  return (
    <Animated.View
      style={[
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
          style,
          showFocus && !hideFocusBorder && [
            styles.focusedBase,
            { borderColor: focusColor, shadowColor: TV_THEME.focusAccent },
          ],
          showFocus && focusStyle,
        ]}
      >
        {children}
      </TouchableOpacity>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  focusedContainer: {
    zIndex: 20,
  },
  focusedBase: {
    borderWidth: 3,
    shadowOpacity: 0.55,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
})
