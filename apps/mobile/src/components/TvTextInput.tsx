import React, { forwardRef, useCallback, useState } from 'react'
import {
  StyleSheet,
  TextInput,
  type NativeSyntheticEvent,
  type TargetedEvent,
  type TextInputFocusEvent,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native'
import { isTVDevice, TV_THEME } from '../utils/tv'

export interface TvTextInputProps extends TextInputProps {
  focusColor?: string
}

/**
 * TextInput with clear high-contrast D-pad focus border & glow on Android TV,
 * keeping mobile appearance unchanged.
 */
export const TvTextInput: React.ForwardRefExoticComponent<
  TvTextInputProps & React.RefAttributes<TextInputInstance>
> = forwardRef<TextInputInstance, TvTextInputProps>(function TvTextInput(
  { style, focusColor = TV_THEME.focusAccent, onFocus, onBlur, ...rest },
  ref,
) {
  const [focused, setFocused] = useState(false)
  const isTV = isTVDevice()

  const handleFocus = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      setFocused(true)
      onFocus?.(e as unknown as TextInputFocusEvent)
    },
    [onFocus],
  )

  const handleBlur = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      setFocused(false)
      onBlur?.(e as unknown as TextInputFocusEvent)
    },
    [onBlur],
  )

  return (
    <TextInput
      ref={ref}
      {...rest}
      onFocus={handleFocus}
      onBlur={handleBlur}
      style={[
        style,
        isTV && focused && [
          styles.focusedInput,
          { borderColor: focusColor, shadowColor: focusColor },
        ],
      ]}
    />
  )
})

const styles = StyleSheet.create({
  focusedInput: {
    borderWidth: 3,
    shadowOpacity: 0.55,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
})
