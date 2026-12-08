import React, { useState } from 'react'
import {
  StyleSheet,
  Text,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native'
import { TvFocusable } from './TvFocusable'
import { TvTextInput } from './TvTextInput'
import { isTVDevice, TV_THEME } from '../utils/tv'

interface PasswordInputProps extends Omit<TextInputProps, 'secureTextEntry'> {
  containerStyle?: ViewStyle
}

/**
 * Accessible password input with show/hide eye toggle for React Native & screen readers.
 */
export function PasswordInput({
  containerStyle,
  style,
  accessibilityLabel = 'Mot de passe',
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false)
  const isTV = isTVDevice()
  const toggleLabel = visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'

  return (
    <View style={[styles.wrap, containerStyle]}>
      <TvTextInput
        {...props}
        secureTextEntry={!visible}
        accessibilityLabel={accessibilityLabel}
        placeholderTextColor={props.placeholderTextColor ?? (isTV ? '#64748b' : '#9ca3af')}
        style={[styles.input, isTV && styles.tvInput, style]}
      />
      <TvFocusable
        onPress={() => setVisible(v => !v)}
        accessibilityRole="button"
        accessibilityLabel={toggleLabel}
        accessibilityState={{ checked: visible }}
        accessibilityHint="Appuyez deux fois pour afficher ou masquer le mot de passe"
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        focusColor={TV_THEME.focusAccent}
        style={styles.eyeBtn}
      >
        <Text style={styles.eyeIcon}>{visible ? '🙈' : '👁️'}</Text>
      </TvFocusable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    justifyContent: 'center',
    marginBottom: 16,
  },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingLeft: 12,
    paddingRight: 44,
    fontSize: 15,
    color: '#111827',
    backgroundColor: '#f9fafb',
  },
  tvInput: {
    height: 50,
    fontSize: 16,
    borderWidth: 2,
    borderColor: TV_THEME.borderStrong,
    backgroundColor: TV_THEME.surface,
    color: TV_THEME.textPrimary,
  },
  eyeBtn: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeIcon: {
    fontSize: 18,
  },
})
