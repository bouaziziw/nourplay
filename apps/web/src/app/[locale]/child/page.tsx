'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useAuth } from '../../../hooks/useAuth'
import { useChildSession } from '../../../hooks/useChildSession'
import { PinModal } from '../../../components/PinModal'
import { api, ProfileSummary } from '../../../lib/api'
import { isTvDevice, useTvNavigation } from '../../../hooks/useTvNavigation'
import { Baby, Lock, Pause } from 'lucide-react'

const AGE_LABELS: Record<string, string> = {
  AGE_0_3: '0–3', AGE_4_6: '4–6', AGE_7_9: '7–9',
  AGE_10_12: '10–12', AGE_13_15: '13–15',
}

export default function ChildProfileSelector() {
  const locale = useLocale()
  const router = useRouter()
  const { token, loading: authLoading, lockParentMode } = useAuth()
  const { session, set: setSession } = useChildSession()
  const { isTv } = useTvNavigation({ enabled: false })
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<ProfileSummary | null>(null)

  useEffect(() => {
    if (!token) return
    api.users.profiles(token)
      .then(profs => {
        setProfiles(profs)

        // Only auto-select on cold start in TV mode when NO child session is set yet
        if (isTvDevice() && profs.length > 0 && !session) {
          const autoProfile = profs[0]
          lockParentMode()
          setSession({
            profileId: autoProfile.id,
            displayName: autoProfile.displayName,
            ageGroup: autoProfile.ageGroup,
            dailyLimitMin: autoProfile.dailyLimitMin,
            sessionLimitMin: autoProfile.sessionLimitMin,
            viewingSchedule: autoProfile.viewingSchedule,
            isViewingBlocked: autoProfile.isViewingBlocked,
          })
          router.replace(`/${locale}/child/playlists`)
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [token, locale, router, session, setSession, lockParentMode])

  const handlePinSuccess = (pin: string) => {
    if (!token || !selected) return Promise.reject()
    return api.users.verifyPin(token, selected.id, pin).then(() => {
      // Entering a child session must re-lock the parent area: leaving it requires the parent PIN/password.
      lockParentMode()
      setSession({
        profileId: selected.id,
        displayName: selected.displayName,
        ageGroup: selected.ageGroup,
        dailyLimitMin: selected.dailyLimitMin,
        sessionLimitMin: selected.sessionLimitMin,
        viewingSchedule: selected.viewingSchedule,
        isViewingBlocked: selected.isViewingBlocked,
      })
      router.push(`/${locale}/child/playlists`)
    })
  }

  if (authLoading || loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-10 w-10 border-4 border-[#1c90d8] border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <div className={`min-h-[70vh] flex flex-col items-center justify-center ${isTv ? 'bg-[#090d16] text-slate-50' : 'text-black bg-white'}`}>
      <div className="text-center mb-10">
        <h1 className={`text-3xl sm:text-5xl font-black ${isTv ? 'text-white' : 'text-black'}`}>Qui regarde ?</h1>
        <p className={`font-bold mt-3 text-sm sm:text-base ${isTv ? 'text-sky-400' : 'text-[#1c90d8]'}`}>
          Choisis ton profil pour commencer tes vidéos
        </p>
      </div>

      {profiles.length === 0 ? (
        <div className={`text-center p-8 rounded-3xl border max-w-md shadow-xl backdrop-blur-md ${isTv ? 'bg-[#162033] border-white/15' : 'bg-white/80 border-black/10'}`}>
          <Baby className="mx-auto mb-3 h-10 w-10 text-[#1c90d8]" strokeWidth={1.75} aria-hidden="true" />
          <p className={`font-bold mb-2 ${isTv ? 'text-white' : 'text-black'}`}>Aucun profil enfant disponible.</p>
          <p className={`text-sm ${isTv ? 'text-slate-300' : 'text-black'}`}>Demande à ton parent de créer un profil enfant.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-6 w-full max-w-3xl px-4">
          {profiles.map((p, idx) => (
            <button
              key={p.id}
              onClick={() => setSelected(p)}
              data-tv-focus={idx === 0 ? "primary" : undefined}
              tabIndex={0}
              className={`group flex flex-col items-center gap-3 p-5 rounded-3xl border transition-all duration-200 active:scale-95 focus:outline-none focus:ring-4 focus:ring-[#1c90d8] focus:scale-105 shadow-sm ${
                isTv
                  ? 'bg-[#162033] border-white/15 hover:border-sky-400'
                  : 'bg-white/70 border-black/10 hover:border-[#1c90d8] hover:shadow-xl'
              }`}
            >
              {/* No profile picture on this screen: a plain initial keeps it light and quick to scan. */}
              <div
                aria-hidden="true"
                className={`flex items-center justify-center rounded-full font-black transition-transform group-hover:scale-110 group-focus:scale-110 ${
                  isTv ? 'h-24 w-24 text-3xl bg-sky-500/20 text-sky-200' : 'h-20 w-20 text-2xl bg-[#1c90d8]/10 text-[#1c90d8]'
                }`}
              >
                {p.displayName.trim().charAt(0).toUpperCase() || '?'}
              </div>
              <div className="text-center">
                <p className={`font-black text-base transition-colors ${isTv ? 'text-white group-hover:text-sky-400' : 'text-black group-hover:text-[#1c90d8]'}`}>{p.displayName}</p>
                <p className={`text-xs font-extrabold mt-1 px-2.5 py-0.5 rounded-full border inline-block shadow-xs ${
                  isTv ? 'text-sky-300 bg-sky-500/20 border-sky-400/40' : 'text-[#1c90d8] bg-[#1c90d8]/10 border-[#1c90d8]/30'
                }`}>
                  {AGE_LABELS[p.ageGroup] ?? p.ageGroup} ans
                </p>
                {p.isViewingBlocked && (
                  <p className="inline-flex items-center gap-1 text-[11px] text-rose-400 font-extrabold mt-1 bg-rose-950/50 px-2 py-0.5 rounded-full border border-rose-500/30">
                    <Pause className="h-3 w-3" aria-hidden="true" /> En pause
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="mt-10 text-center">
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('nourplay:open-parent-unlock'))
          }}
          className={`inline-flex items-center gap-2 px-6 py-2.5 rounded-2xl text-sm font-extrabold transition-all shadow-xs active:scale-95 ${
            isTv
              ? 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-400/30'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
          }`}
        >
          <Lock className="h-4 w-4" aria-hidden="true" />
          <span>Accéder au Mode Parent</span>
        </button>
      </div>

      {selected && (
        <PinModal
          profileName={selected.displayName}
          onSubmit={handlePinSuccess}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}
