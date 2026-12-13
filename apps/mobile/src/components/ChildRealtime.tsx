import React, { useContext } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { api } from '../api'
import { AuthContext } from '../hooks/useAuth'
import { ChildSessionContext } from '../hooks/useChildSession'
import { useChildRealtime } from '../hooks/useChildRealtime'
import { TvFocusable } from './TvFocusable'
import { VIEWING_DENIAL_COPY } from '../utils/viewingDenial'
import { TV_THEME, useIsTV } from '../utils/tv'

/**
 * Mounted for the whole child experience (phone + Android TV). Server state is the source of
 * truth: it re-reads the profile on socket events, reconnects, app resume and a short poll, and
 * writes block / limits / schedule into the child session so every screen reacts.
 */
export function ChildRealtimeBridge() {
  const auth = useContext(AuthContext)
  const childCtx = useContext(ChildSessionContext)
  const token = auth?.token ?? null
  const profileId = childCtx?.session?.profileId

  useChildRealtime({
    token,
    profileId,
    sync: async () => {
      if (!token || !profileId || !childCtx) return
      try {
        const profile = await api.users.getProfile(token, profileId)
        childCtx.applyRemoteState({
          isViewingBlocked: Boolean(profile.isViewingBlocked) || Boolean(profile.viewingDenial),
          viewingDenial: profile.viewingDenial ?? null,
          dailyLimitMin: profile.dailyLimitMin,
          sessionLimitMin: profile.sessionLimitMin,
          viewingSchedule: profile.viewingSchedule,
        })
      } catch {
        // Transient failure: keep current state, the next tick retries. The server still
        // refuses playback for a blocked profile.
      }
    },
  })

  return null
}

/** Replaces the child navigator while a parent has paused viewing, which also stops playback. */
export function ChildBlockedView() {
  const childCtx = useContext(ChildSessionContext)
  const isTV = useIsTV()
  // Exact reason from the server rule (pause / schedule / bedtime); a plain pause is the fallback.
  const copy = VIEWING_DENIAL_COPY[childCtx?.session?.viewingDenial ?? 'BLOCKED']
  return (
    <View style={[styles.container, isTV && styles.containerTV]} accessibilityRole="alert">
      <Text style={styles.icon}>{copy.emoji}</Text>
      <Text style={[styles.title, isTV && styles.titleTV]}>{copy.title}</Text>
      <Text style={[styles.message, isTV && styles.messageTV]}>{copy.message}</Text>
      <TvFocusable
        style={[styles.button, isTV && styles.buttonTV]}
        focusColor={TV_THEME.gold}
        onPress={() => void childCtx?.clear()}
        hasTVPreferredFocus
      >
        <Text style={styles.buttonText}>Changer de profil</Text>
      </TvFocusable>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff', padding: 24 },
  containerTV: { backgroundColor: TV_THEME.bg },
  icon: { fontSize: 56, marginBottom: 12 },
  title: { fontSize: 24, fontWeight: '800', color: '#0f172a', marginBottom: 8, textAlign: 'center' },
  titleTV: { fontSize: 40, color: TV_THEME.textPrimary },
  message: { fontSize: 16, color: '#475569', textAlign: 'center', marginBottom: 24 },
  messageTV: { fontSize: 24, color: TV_THEME.textPrimary },
  button: { minHeight: 48, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 14, backgroundColor: '#1c90d8', alignItems: 'center', justifyContent: 'center' },
  buttonTV: { minHeight: 64, paddingHorizontal: 40 },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
})
