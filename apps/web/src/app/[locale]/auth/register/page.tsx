'use client'

import { useState, useEffect, FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { api, ApiError } from '../../../../lib/api'
import { PasswordInput } from '../../../../components/PasswordInput'

export default function RegisterPage() {
  const t = useTranslations('auth')
  const locale = useLocale()
  const router = useRouter()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'PARENT' | 'TEACHER'>('PARENT')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [emailSent, setEmailSent] = useState(true)
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendError, setResendError] = useState<string | null>(null)

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  const passwordStrength = (() => {
    if (password.length < 8) return 0
    let score = 0
    if (password.length >= 12) score++
    if (/[A-Z]/.test(password)) score++
    if (/\d/.test(password)) score++
    if (/[@$!%*?&]/.test(password)) score++
    return score
  })()

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await api.auth.register({ email, password, role, locale })
      if (res && typeof (res as { emailSent?: boolean }).emailSent === 'boolean') {
        setEmailSent((res as { emailSent?: boolean }).emailSent !== false)
      }
      setDone(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur lors de la création du compte')
    } finally {
      setLoading(false)
    }
  }

  if (done) {
    return (
      <div className="text-center">
        <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg className="w-8 h-8 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-gray-900 mb-2">Compte créé !</h2>
        {emailSent ? (
          <p className="text-gray-500 text-sm">Un email de vérification a été envoyé à <strong>{email}</strong>. Vérifiez votre boîte de réception.</p>
        ) : (
          <p className="text-amber-700 bg-amber-50 rounded-xl p-3 text-sm">
            Votre compte a été créé. Toutefois, l&apos;envoi automatique de l&apos;email a rencontré un délai. Vous pouvez cliquer sur <strong>Renvoyer</strong> ci-dessous pour déclencher un nouvel envoi.
          </p>
        )}
        <div className="mt-4">
          <button
            type="button"
            onClick={async () => {
              setResending(true)
              setResendError(null)
              try {
                await api.auth.resendVerification({ email })
                setResent(true)
                setResendCooldown(60)
              } catch (err) {
                setResendError(err instanceof ApiError ? err.message : "Erreur lors de l'envoi de l'email.")
              } finally {
                setResending(false)
              }
            }}
            disabled={resending || resendCooldown > 0}
            className="text-sm font-medium text-primary hover:underline disabled:opacity-50"
          >
            {resending
              ? 'Envoi en cours…'
              : resendCooldown > 0
                ? `Email renvoyé ! Renvoyer dans ${resendCooldown}s`
                : resent
                  ? 'Renvoyer l’e-mail d’activation'
                  : 'Vous n\'avez pas reçu l\'email ? Renvoyer l\'e-mail d\'activation'}
          </button>
          {resendError && (
            <p className="text-xs text-red-600 mt-2">{resendError}</p>
          )}
        </div>
        <Link href={`/${locale}/auth/login`} className="mt-6 inline-block text-primary text-sm font-medium hover:underline">
          Retour à la connexion
        </Link>
      </div>
    )
  }

  const strengthColors = ['bg-gray-200', 'bg-red-400', 'bg-amber-400', 'bg-yellow-400', 'bg-green-500']
  const strengthLabels = ['', 'Faible', 'Moyen', 'Bien', 'Fort']

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h2 className="text-xl font-semibold text-gray-900 mb-6">{t('register')}</h2>

      {error && <div role="alert" className="bg-red-50 text-red-700 text-sm px-4 py-3 rounded-lg mb-4">{error}</div>}

      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Je suis</label>
          <div className="grid grid-cols-2 gap-2">
            {(['PARENT', 'TEACHER'] as const).map(r => (
              <button key={r} type="button" onClick={() => setRole(r)}
                className={`h-10 rounded-xl border text-sm font-semibold transition-all ${role === r ? 'border-primary bg-sky-50 text-sky-800 shadow-sm' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}
              >
                {r === 'PARENT' ? 'Un parent' : 'Un enseignant'}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">{t('email')}</label>
          <input id="email" type="email" autoComplete="email" required
            value={email} onChange={e => setEmail(e.target.value)}
            className="w-full h-10 rounded-xl border border-gray-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">{t('password')}</label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            required
            minLength={12}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          {password.length > 0 && (
            <div className="mt-2">
              <div className="flex gap-1">
                {[1,2,3,4].map(i => (
                  <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= passwordStrength ? strengthColors[passwordStrength] : 'bg-gray-200'}`} />
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-1">{strengthLabels[passwordStrength]} — min. 12 caractères, 1 majuscule, 1 chiffre, 1 spécial</p>
            </div>
          )}
        </div>
      </div>

      <p className="mt-4 text-xs text-gray-500">
        En créant un compte, vous acceptez nos{' '}
        <Link href={`/${locale}/legal/cgu`} className="underline hover:text-gray-600">CGU</Link> et notre{' '}
        <Link href={`/${locale}/legal/privacy`} className="underline hover:text-gray-600">politique de confidentialité</Link>.
      </p>

      <button type="submit" disabled={loading}
        className="mt-4 w-full h-11 bg-primary text-white rounded-xl font-semibold text-sm hover:bg-primary-600 disabled:opacity-50 transition-all shadow-md shadow-sky-950/10 active:scale-[0.99]"
      >
        {loading ? 'Création…' : t('register')}
      </button>

      <p className="mt-4 text-center text-sm text-gray-500">
        Déjà un compte ?{' '}
        <Link href={`/${locale}/auth/login`} className="text-primary font-semibold hover:underline">{t('login')}</Link>
      </p>
    </form>
  )
}
