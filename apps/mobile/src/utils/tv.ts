import { useMemo } from 'react'
import { Platform, useWindowDimensions } from 'react-native'
import * as Device from 'expo-device'
import {
  TV_OVERSCAN,
  TV_THEME,
  computeTvLayoutMetrics,
  type TvLayoutMetrics,
  type TvResolutionTier,
} from './tvLayout'

export {
  TV_OVERSCAN,
  TV_THEME,
  computeTvLayoutMetrics,
  type TvLayoutMetrics,
  type TvResolutionTier,
}

/**
 * Detects Android TV / Google TV using React Native's UiModeManager check (`Platform.isTV`)
 * with `expo-device` (`DeviceType.TV` / Leanback feature check) as a secondary signal.
 */
export function isTVDevice(): boolean {
  return Boolean(Platform.isTV || Device.deviceType === Device.DeviceType.TV)
}

export function useIsTV(): boolean {
  return isTVDevice()
}

export function useTvLayoutMetrics(): TvLayoutMetrics {
  const { width, height } = useWindowDimensions()
  return useMemo(() => computeTvLayoutMetrics(width, height), [width, height])
}
