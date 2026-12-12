'use client'

interface LoadErrorProps {
  message?: string
  onRetry: () => void
  dark?: boolean
}

/** Shared "could not load" state: tells the user it failed (instead of showing a misleading empty state) and offers a retry. */
export function LoadError({ message = 'Impossible de charger cette page pour le moment.', onRetry, dark = false }: LoadErrorProps) {
  return (
    <div
      role="alert"
      className={`mx-auto max-w-md rounded-3xl border px-6 py-12 text-center shadow-sm ${
        dark ? 'border-white/10 bg-[#162033] text-white' : 'border-black/10 bg-white text-black'
      }`}
    >
      <p className="mb-3 text-4xl" aria-hidden="true">📡</p>
      <p className="font-bold">{message}</p>
      <p className={`mt-1 text-sm ${dark ? 'text-slate-400' : 'text-black/70'}`}>Vérifie ta connexion puis réessaie.</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-white hover:bg-primary-700"
      >
        Réessayer
      </button>
    </div>
  )
}
