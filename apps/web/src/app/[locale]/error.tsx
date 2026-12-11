'use client'

import { useEffect } from 'react'
import { LoadError } from '@/components/LoadError'

/** Route-level error boundary: a rendering failure shows a recoverable message instead of a blank page. */
export default function LocaleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Keep a trace for support without sending anything about the user to a third party.
    console.error('[ui] route error', error.digest ?? '', error.message)
  }, [error])

  return (
    <main className="flex min-h-screen items-center justify-center bg-white p-4">
      <LoadError message="Une erreur est survenue." onRetry={reset} />
    </main>
  )
}
