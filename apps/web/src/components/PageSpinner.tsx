/** Route-level loading indicator, shown instantly while a page's code/data is loading. */
export function PageSpinner({ label = 'Chargement…', dark = false }: { label?: string; dark?: boolean }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
      <div
        aria-hidden="true"
        className={`h-10 w-10 animate-spin rounded-full border-4 border-t-transparent ${dark ? 'border-sky-400' : 'border-[#1c90d8]'}`}
      />
      <span className={`text-sm font-bold ${dark ? 'text-slate-300' : 'text-slate-500'}`}>{label}</span>
    </div>
  )
}
