'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import { Logo } from '@nourplay/ui'
import { useAuth } from '../../../hooks/useAuth'
import { useChildSession, isWithinSchedule, isDailyLimitReached } from '../../../hooks/useChildSession'
import { api } from '../../../lib/api'
import { VIEWING_DENIAL_COPY, type ViewingDenialKind } from '../../../lib/viewingDenial'
import { ParentUnlockModal } from '../../../components/ParentUnlockModal'
import { ChildCountdownTimer } from '../../../components/ChildCountdownTimer'
import { useTvNavigation, setTvModeEnabled } from '../../../hooks/useTvNavigation'
import { useChildRealtime } from '../../../hooks/useChildRealtime'

function ChildGuard({ children }: { children: React.ReactNode }) {
  const { session, hydrated, clear, updateViewingBlocked, applyRemoteState, isSessionExpired } = useChildSession()
  const { token, loading: authLoading, unlockParentMode, parentModeUnlocked } = useAuth()
  const { isTv, showTvHelper } = useTvNavigation()
  const router = useRouter()
  const locale = useLocale()
  const pathname = usePathname()
  const [dailyWatchedSec, setDailyWatchedSec] = useState<number | null>(null)
  const [isViewingBlocked, setIsViewingBlocked] = useState<boolean>(Boolean(session?.isViewingBlocked))
  // Exact server reason (pause / schedule / bedtime); null falls back to the plain pause wording.
  const [denialKind, setDenialKind] = useState<ViewingDenialKind | null>(null)
  const [unlockOpen, setUnlockOpen] = useState(false)
  const [isUnlocking, setIsUnlocking] = useState(false)

  const isProfileSelector = pathname === `/${locale}/child`
  const isPlaylistsPage = pathname === `/${locale}/child/playlists`

  useEffect(() => {
    document.documentElement.classList.add('child-theme')
    document.body.classList.add('child-theme')
    return () => {
      document.documentElement.classList.remove('child-theme')
      document.body.classList.remove('child-theme')
    }
  }, [])

  useEffect(() => {
    if (authLoading || isUnlocking || parentModeUnlocked) return
    if (!token) {
      router.replace(`/${locale}/auth/login`)
      return
    }
    if (!hydrated) return
    if (!session && !isProfileSelector) {
      router.replace(`/${locale}/child`)
    }
  }, [authLoading, isUnlocking, parentModeUnlocked, token, hydrated, session, isProfileSelector, router, locale])

  const handleParentUnlock = async (secret: string) => {
    setIsUnlocking(true)
    try {
      await unlockParentMode(secret)
      const targetProfileId = session?.profileId
      if (targetProfileId && token && (isViewingBlocked || session?.isViewingBlocked)) {
        try {
          await api.users.setViewingBlocked(token, targetProfileId, false)
          updateViewingBlocked(false)
          setIsViewingBlocked(false)
        } catch {
          // ignore if backend call fails
        }
      }
      if (targetProfileId) {
        router.replace(`/${locale}/dashboard/profiles/${targetProfileId}`)
      } else {
        router.replace(`/${locale}/dashboard`)
      }
    } catch (err) {
      setIsUnlocking(false)
      throw err
    }
  }

  useEffect(() => {
    const handleOpenUnlock = () => setUnlockOpen(true)
    const handleTvBack = (e: Event) => {
      if (unlockOpen) {
        e.preventDefault()
        setUnlockOpen(false)
      }
    }
    window.addEventListener('nourplay:open-parent-unlock', handleOpenUnlock)
    window.addEventListener('nourplay:tv-back', handleTvBack)
    return () => {
      window.removeEventListener('nourplay:open-parent-unlock', handleOpenUnlock)
      window.removeEventListener('nourplay:tv-back', handleTvBack)
    }
  }, [unlockOpen])

  useEffect(() => {
    if (session?.isViewingBlocked !== undefined) {
      setIsViewingBlocked(Boolean(session.isViewingBlocked))
    }
  }, [session?.isViewingBlocked])

  // Server state is the source of truth. Socket events make changes instant (block, unblock,
  // timer/limits); a short poll + resync on reconnect/online/visible covers every gap.
  const profileIdForSync = session?.profileId
  useChildRealtime({
    token,
    profileId: profileIdForSync,
    sync: async () => {
      if (!token || !profileIdForSync) return
      try {
        const [profile, daily] = await Promise.all([
          api.users.getProfile(token, profileIdForSync),
          api.users.getDailyWatchTime(token, profileIdForSync),
        ])
        // Pause parentale OU règle serveur (plage horaire, heure du coucher) : même écran de blocage.
        const blocked = Boolean(profile.isViewingBlocked) || Boolean(profile.viewingDenial)
        setIsViewingBlocked(blocked)
        setDenialKind(profile.viewingDenial ?? null)
        setDailyWatchedSec(daily.watchedSec)
        applyRemoteState({
          isViewingBlocked: blocked,
          dailyLimitMin: profile.dailyLimitMin,
          sessionLimitMin: profile.sessionLimitMin,
          viewingSchedule: profile.viewingSchedule,
        })
      } catch {
        // Fail open on transient errors: the next tick retries; the server still enforces on playback.
      }
    },
  })

  if (authLoading || !token || !hydrated) {
    return (
      <div className={`min-h-screen flex items-center justify-center ${isTv ? 'bg-[#090d16]' : 'bg-white'}`}>
        <div className="animate-spin h-8 w-8 border-4 border-sky-400 border-t-transparent rounded-full" />
      </div>
    )
  }

  if (session && !isProfileSelector) {
    if (isViewingBlocked || session.isViewingBlocked) {
      return (
        <BlockingScreen
          isTv={isTv}
          title={`${VIEWING_DENIAL_COPY[denialKind ?? 'BLOCKED'].title} ${VIEWING_DENIAL_COPY[denialKind ?? 'BLOCKED'].emoji}`}
          message={VIEWING_DENIAL_COPY[denialKind ?? 'BLOCKED'].message}
          onExit={() => { clear(); router.replace(`/${locale}/child`) }}
          onParentUnlock={() => setUnlockOpen(true)}
          unlockOpen={unlockOpen}
          onUnlockClose={() => setUnlockOpen(false)}
          onUnlockSubmit={handleParentUnlock}
        />
      )
    }

    if (!isWithinSchedule(session.viewingSchedule)) {
      return (
        <BlockingScreen
          isTv={isTv}
          title="Pas maintenant 🌙"
          message="La lecture vidéo n'est pas disponible à cette heure."
          onExit={() => { clear(); router.replace(`/${locale}/child`) }}
          onParentUnlock={() => setUnlockOpen(true)}
          unlockOpen={unlockOpen}
          onUnlockClose={() => setUnlockOpen(false)}
          onUnlockSubmit={handleParentUnlock}
        />
      )
    }

    if (isSessionExpired()) {
      return (
        <BlockingScreen
          isTv={isTv}
          title="Temps écoulé ⏰"
          message={`La session de ${session.displayName} est terminée pour aujourd'hui.`}
          onExit={() => { clear(); router.replace(`/${locale}/child`) }}
          onParentUnlock={() => setUnlockOpen(true)}
          unlockOpen={unlockOpen}
          onUnlockClose={() => setUnlockOpen(false)}
          onUnlockSubmit={handleParentUnlock}
        />
      )
    }

    if (dailyWatchedSec !== null && isDailyLimitReached(session.dailyLimitMin, dailyWatchedSec)) {
      return (
        <BlockingScreen
          isTv={isTv}
          title="Objectif du jour atteint 🌟"
          message={`${session.displayName} a atteint sa limite de visionnage pour aujourd'hui. À demain !`}
          onExit={() => { clear(); router.replace(`/${locale}/child`) }}
          onParentUnlock={() => setUnlockOpen(true)}
          unlockOpen={unlockOpen}
          onUnlockClose={() => setUnlockOpen(false)}
          onUnlockSubmit={handleParentUnlock}
        />
      )
    }
  }

  return (
    <div
      className={`min-h-screen selection:bg-sky-500 selection:text-white relative ${
        isTv ? 'bg-[#090d16] text-slate-50' : 'bg-white text-black'
      }`}
    >
      {/* ── Top Navigation Bar (Adaptive Dark Cinema in TV Mode, Light in Web/Mobile) ── */}
      {token && (
        <header
          className={`sticky top-0 z-40 backdrop-blur-md flex items-center justify-between transition-colors ${
            isTv
              ? 'bg-[#090d16]/90 border-b border-white/10 tv-overscan h-20'
              : 'bg-white/95 border-b border-slate-200/80 px-4 sm:px-8 h-16 sm:h-20'
          }`}
        >
          {/* Gauche : Logo NourPlay & Liens de navigation */}
          <div className="flex items-center gap-4 sm:gap-8">
            <Link href={`/${locale}/child/playlists`} className="shrink-0 flex items-center gap-2 hover:opacity-95 transition-opacity">
              <Logo size="sm" theme={isTv ? 'dark' : 'light'} subtitle={isTv ? 'TV' : undefined} />
            </Link>

            {session && (
              <nav aria-label="Navigation Enfant" className="flex items-center gap-2 sm:gap-4" data-tv-row="header-nav">
                <Link
                  href={`/${locale}/child/playlists`}
                  className={`text-sm sm:text-base font-bold transition-all px-4 py-1.5 rounded-lg ${
                    isPlaylistsPage
                      ? isTv
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'bg-[#0284c7] text-white shadow-sm'
                      : isTv
                      ? 'text-slate-300 hover:text-white hover:bg-white/10'
                      : 'text-black hover:text-[#1c90d8]'
                  }`}
                >
                  Accueil
                </Link>
                <Link
                  href={`/${locale}/child/playlists`}
                  className={`text-sm sm:text-base font-bold transition-colors px-3 py-1.5 rounded-lg ${
                    pathname.startsWith(`/${locale}/child/playlists/`)
                      ? isTv
                        ? 'text-sky-400 bg-white/10'
                        : 'text-[#1c90d8]'
                      : isTv
                      ? 'text-slate-300 hover:text-white hover:bg-white/10'
                      : 'text-black hover:text-[#1c90d8]'
                  }`}
                >
                  Playlists
                </Link>
                <Link
                  href={`/${locale}/child`}
                  className={`text-sm sm:text-base font-bold transition-colors px-3 py-1.5 rounded-lg ${
                    isProfileSelector
                      ? isTv
                        ? 'text-sky-400 bg-white/10'
                        : 'text-[#1c90d8]'
                      : isTv
                      ? 'text-slate-300 hover:text-white hover:bg-white/10'
                      : 'text-black hover:text-[#1c90d8]'
                  }`}
                >
                  Profils Enfants
                </Link>
                <Link
                  href={`/${locale}/child/favorites`}
                  title="Mes favoris"
                  aria-label="Mes favoris"
                  className={`flex items-center gap-1.5 text-sm sm:text-base font-bold transition-colors px-3 py-1.5 rounded-lg ${
                    pathname === `/${locale}/child/favorites`
                      ? 'text-rose-400 bg-rose-500/10'
                      : isTv
                      ? 'text-slate-300 hover:text-rose-400 hover:bg-white/10'
                      : 'text-black hover:text-rose-500'
                  }`}
                >
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                  </svg>
                  <span className="hidden md:inline">Favoris</span>
                </Link>
                {isTv && (
                  <Link
                    href={`/${locale}/child/history`}
                    className={`text-sm sm:text-base font-bold transition-colors px-3 py-1.5 rounded-lg ${
                      pathname === `/${locale}/child/history`
                        ? 'text-sky-400 bg-white/10'
                        : 'text-slate-300 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    Historique
                  </Link>
                )}
              </nav>
            )}
          </div>

          {/* Droite : Timer conditionnel, Mon profil, Mode Parent */}
          <div className="flex items-center gap-2.5 sm:gap-4" data-tv-row="header-actions">
            {session && (
              <>
                <ChildCountdownTimer
                  sessionLimitMin={session.sessionLimitMin}
                  dailyLimitMin={session.dailyLimitMin}
                  activatedAt={session.activatedAt}
                  dailyWatchedSec={dailyWatchedSec}
                  onExpire={() => {
                    if (token && session.profileId) {
                      void api.users.notifySessionExpired(token, session.profileId).catch(() => {})
                    }
                    setDailyWatchedSec(prev => (prev ?? 0) + 1)
                  }}
                />

                <div className={`flex items-center gap-2 pl-1 sm:pl-2 ${isTv ? 'text-slate-100' : 'text-black'}`}>
                  <div
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#1c90d8] border border-[#1c90d8]/30 flex items-center justify-center text-xs sm:text-sm font-black text-white shadow-sm"
                    title={session.displayName}
                  >
                    {session.displayName.slice(0, 1).toUpperCase()}
                  </div>
                  <span className={`text-xs sm:text-sm font-bold hidden sm:inline ${isTv ? 'text-slate-100' : 'text-black'}`}>
                    {session.displayName}
                  </span>
                </div>
              </>
            )}

            {isTv && (
              <button
                type="button"
                onClick={() => setTvModeEnabled(false)}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-slate-200 border border-white/10 transition-all"
                title="Quitter l'interface TV"
              >
                <span>🖥️</span>
                <span>Web</span>
              </button>
            )}

            <button
              onClick={() => setUnlockOpen(true)}
              tabIndex={0}
              className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-all shadow-md active:scale-95 ${
                isTv
                  ? 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-400/30'
                  : 'bg-[#1c90d8] hover:bg-[#1479be] text-white border border-[#1c90d8]/20'
              }`}
              title="Accéder au Mode Parent"
            >
              <span>🔒</span>
              <span>Mode Parent</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Content */}
      <main
        className={
          isTv
            ? 'mx-auto w-full max-w-none tv-overscan py-6'
            : isPlaylistsPage
            ? 'mx-auto w-full max-w-none px-4 py-6 sm:px-6 lg:px-8'
            : 'w-full max-w-none mx-auto px-4 py-6'
        }
      >
        {children}
      </main>

      {/* Modal Déverrouillage Mode Parent */}
      {unlockOpen && (
        <ParentUnlockModal onSubmit={handleParentUnlock} onClose={() => setUnlockOpen(false)} />
      )}

      {/* Helper Télécommande TV */}
      {isTv && showTvHelper && (
        <aside
          aria-label="Aide navigation télécommande TV"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-full bg-slate-900/90 text-white px-5 py-2 text-xs font-black shadow-2xl backdrop-blur-md border border-white/20 flex items-center gap-3 pointer-events-none"
        >
          <span className="flex items-center gap-1.5 text-sky-400">
            <span>📺</span>
            <span>Mode TV</span>
          </span>
          <span className="text-gray-500">|</span>
          <span>[▲▼◀▶] Déplacer</span>
          <span className="text-gray-500">|</span>
          <span className="text-emerald-400">[OK] Choisir</span>
          <span className="text-gray-500">|</span>
          <span className="text-amber-300">[Retour] Précédent</span>
        </aside>
      )}
    </div>
  )
}

function BlockingScreen({
  isTv = false,
  title,
  message,
  onExit,
  onParentUnlock,
  unlockOpen,
  onUnlockClose,
  onUnlockSubmit,
}: {
  isTv?: boolean
  title: string
  message: string
  onExit: () => void
  onParentUnlock: () => void
  unlockOpen: boolean
  onUnlockClose: () => void
  onUnlockSubmit: (password: string) => Promise<void>
}) {
  const locale = useLocale()
  return (
    <>
      <div className={`min-h-screen flex items-center justify-center p-4 ${isTv ? 'bg-[#090d16]' : 'bg-white'}`}>
        <div
          className={`text-center max-w-sm p-8 rounded-3xl border shadow-xl backdrop-blur-md ${
            isTv ? 'bg-slate-900 border-white/15 text-slate-50' : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <p className="text-5xl mb-4">{title.slice(-2)}</p>
          <h2 className={`text-xl font-bold mb-2 ${isTv ? 'text-white' : 'text-slate-900'}`}>
            {title.slice(0, -2).trim()}
          </h2>
          <p className={`text-sm mb-6 ${isTv ? 'text-slate-300' : 'text-slate-600'}`}>{message}</p>

          {/* Bouton principal : Accéder au Mode Parent */}
          <button
            onClick={onParentUnlock}
            data-tv-focus="primary"
            tabIndex={0}
            className="w-full bg-[#1c90d8] hover:bg-[#1572ad] text-white font-black px-6 py-3 rounded-2xl transition-transform active:scale-95 shadow-xl flex items-center justify-center gap-2"
          >
            <span>🔒</span>
            <span>Accéder au Mode Parent</span>
          </button>

          {/* Bouton secondaire : Changer de profil */}
          <button
            onClick={onExit}
            data-tv-focus="secondary"
            tabIndex={0}
            className={`mt-3 w-full font-bold px-4 py-2.5 rounded-xl transition-colors text-sm ${
              isTv ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            Changer de profil
          </button>

          {/* Lien de secours : Page de connexion */}
          <Link
            href={`/${locale}/auth/login`}
            className={`mt-4 block text-xs font-semibold hover:text-[#1c90d8] underline underline-offset-2 transition-colors ${
              isTv ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            Se connecter avec un autre compte
          </Link>
        </div>
      </div>
      {unlockOpen && (
        <ParentUnlockModal onSubmit={onUnlockSubmit} onClose={onUnlockClose} />
      )}
    </>
  )
}

export default function ChildLayout({ children }: { children: React.ReactNode }) {
  return (
    <ChildGuard>
      {children}
    </ChildGuard>
  )
}
