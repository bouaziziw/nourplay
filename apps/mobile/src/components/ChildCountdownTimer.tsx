import React, { useEffect, useState, useCallback, useRef } from 'react'
import { View, Text, StyleSheet, StyleProp, ViewStyle, TextStyle } from 'react-native'
import { useIsTV } from '../utils/tv'
import { IconText } from './IconText'
import { Clock } from 'lucide-react-native'

interface Props {
  sessionLimitMin: number | null
  activatedAt: number
  dailyLimitMin?: number | null
  dark?: boolean
  onExpire?: () => void
}

function formatTime(totalSec: number): string {
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60

  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m`
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function ChildCountdownTimer({
  sessionLimitMin,
  activatedAt,
  dailyLimitMin = null,
  dark,
  onExpire,
}: Props) {
  const isTV = useIsTV()
  const isDark = dark ?? isTV
  const hasLimit = Boolean(sessionLimitMin || dailyLimitMin)

  const calculateRemaining = useCallback(() => {
    const elapsedSec = Math.floor((Date.now() - activatedAt) / 1000)
    let sessionRemainingSec = Infinity

    if (sessionLimitMin && sessionLimitMin > 0) {
      sessionRemainingSec = Math.max(0, sessionLimitMin * 60 - elapsedSec)
    }

    return sessionRemainingSec === Infinity ? null : sessionRemainingSec
  }, [activatedAt, sessionLimitMin])

  const [remainingSec, setRemainingSec] = useState<number | null>(calculateRemaining)
  const expiredRef = useRef(false)

  useEffect(() => {
    expiredRef.current = false
  }, [activatedAt, sessionLimitMin])

  useEffect(() => {
    if (!hasLimit) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let cancelled = false

    const scheduleNext = () => {
      if (cancelled) return
      const remaining = calculateRemaining()
      setRemainingSec(remaining)
      if (remaining !== null && remaining <= 0 && !expiredRef.current) {
        expiredRef.current = true
        onExpire?.()
        return
      }
      // Update every 15s when plenty of time remains (> 5m), every 1s in final 5 minutes
      const intervalMs = remaining !== null && remaining > 300 ? 15000 : 1000
      timer = setTimeout(scheduleNext, intervalMs)
    }

    scheduleNext()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [hasLimit, calculateRemaining, onExpire])

  if (!hasLimit || remainingSec === null) return null

  const isCritical = remainingSec <= 60
  const isWarning = remainingSec > 60 && remainingSec <= 300

  let containerStyle: StyleProp<ViewStyle> = isDark ? styles.containerNormalDark : styles.containerNormal
  let textStyle: StyleProp<TextStyle> = isDark ? styles.textNormalDark : styles.textNormal

  if (isCritical) {
    containerStyle = styles.containerCritical
    textStyle = styles.textCritical
  } else if (isWarning) {
    containerStyle = styles.containerWarning
    textStyle = styles.textWarning
  }

  return (
    <View style={[styles.badge, containerStyle]}>
      <IconText icon={Clock} style={textStyle} gap={4}>{formatTime(remainingSec)}</IconText>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 1,
  },
  containerNormal: {
    backgroundColor: 'rgba(28, 144, 216, 0.15)',
    borderColor: 'rgba(28, 144, 216, 0.35)',
  },
  containerNormalDark: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderColor: 'rgba(56, 189, 248, 0.4)',
  },
  textNormal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#000000',
  },
  textNormalDark: {
    fontSize: 12,
    fontWeight: '800',
    color: '#e0f2fe',
  },
  containerWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    borderColor: 'rgba(245, 158, 11, 0.4)',
  },
  textWarning: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fbbf24',
  },
  containerCritical: {
    backgroundColor: 'rgba(239, 68, 68, 0.25)',
    borderColor: 'rgba(239, 68, 68, 0.5)',
  },
  textCritical: {
    fontSize: 12,
    fontWeight: '800',
    color: '#f87171',
  },
})
