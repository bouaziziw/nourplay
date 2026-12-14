import React from 'react'
import { View, Text, StyleSheet, StyleProp, TextStyle, ViewStyle } from 'react-native'
import type { LucideIcon } from 'lucide-react-native'

interface Props {
  icon: LucideIcon
  /** Icon size; defaults to the text's fontSize (or 16). */
  size?: number
  /** Icon colour; defaults to the text's colour. */
  color?: string
  gap?: number
  /** Icon after the label instead of before it. */
  iconAfter?: boolean
  fill?: boolean
  style?: StyleProp<TextStyle>
  containerStyle?: StyleProp<ViewStyle>
  numberOfLines?: number
  children?: React.ReactNode
}

/** A line of text with a modern vector icon, replacing the emoji prefixes. */
export function IconText({ icon: Icon, size, color, gap = 6, iconAfter, fill, style, containerStyle, numberOfLines, children }: Props) {
  const flat = StyleSheet.flatten(style) ?? {}
  const iconSize = size ?? (typeof flat.fontSize === 'number' ? Math.round(flat.fontSize * 1.15) : 16)
  const iconColor = color ?? (typeof flat.color === 'string' ? flat.color : '#ffffff')
  const icon = <Icon size={iconSize} color={iconColor} fill={fill ? iconColor : 'none'} strokeWidth={2.25} />
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap }, containerStyle]}>
      {iconAfter ? null : icon}
      {children != null && children !== '' ? <Text style={style} numberOfLines={numberOfLines}>{children}</Text> : null}
      {iconAfter ? icon : null}
    </View>
  )
}
