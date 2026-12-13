'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useAuth } from '../../../../hooks/useAuth'
import { api, ApiError, GdprRequest, NotificationPreference } from '../../../../lib/api'
import { LocaleSwitcher } from '../../../../components/LocaleSwitcher'
import { usePushNotifications } from '../../../../hooks/usePushNotifications'
import { RemoteImage } from '../../../../components/RemoteImage'
import { PasswordInput } from '../../../../components/PasswordInput'

const NOTIF_EVENT_LABELS: Record<string, string> = {
  VIDEO_WATCHED: 'Vidéo regardée par un enfant',
  PLAYLIST_VIDEO_CHANGED: 'Ajout ou suppression dans une playlist',
  BLOCKED_CONTENT_ATTEMPT: 'Tentative d’accès à un contenu bloqué',
  SCREEN_TIME_EXCEEDED: 'Dépassement du temps d’écran',
  CHILD_LOGIN: 'Connexion d’un profil enfant',
  APPROVAL_REQUESTED: 'Demande d’approbation parentale',
}

function RequestStatus({ req }: { req: GdprRequest }) {
  const STATUS_LABEL: Record<string, string> = {
    PENDING: 'En attente',
    PROCESSING: 'En cours de traitement',
    COMPLETED: 'Complété',
    FAILED: 'Échoué',
  }
  const STATUS_COLOR: Record<string, string> = {
    PENDING: 'text-amber-600',
    PROCESSING: 'text-blue-600',
    COMPLETED: 'text-green-600',
    FAILED: 'text-red-600',
  }
  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm">
      <p className="font-medium text-gray-800">{req.type === 'EXPORT' ? 'Export de données' : 'Suppression de compte'}</p>
      <p className={`text-xs mt-0.5 ${STATUS_COLOR[req.status] ?? 'text-gray-500'}`}>{STATUS_LABEL[req.status] ?? req.status}</p>
      <p className="text-xs text-gray-400 mt-0.5">
        Demandé le {new Date(req.requestedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
    </div>
  )
}

export default function AccountPage() {
  const locale = useLocale()
  const router = useRouter()
  const { user, token, logout, reloadUser } = useAuth()
  const [exportReq, setExportReq] = useState<GdprRequest | null>(null)
  const [deleteReq, setDeleteReq] = useState<GdprRequest | null>(null)
  const [requesting, setRequesting] = useState<'export' | 'delete' | null>(null)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Profile info editing state
  const [emailInput, setEmailInput] = useState('')
  const [savingInfo, setSavingInfo] = useState(false)
  const [emailSuccess, setEmailSuccess] = useState('')
  const [emailError, setEmailError] = useState('')

  useEffect(() => {
    if (user?.email) setEmailInput(user.email)
  }, [user?.email])

  const handleUpdateInfo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token) return
    setSavingInfo(true)
    setEmailError('')
    setEmailSuccess('')
    try {
      const nextEmail = emailInput.trim().toLowerCase()
      const changed = nextEmail !== (user?.email ?? '').toLowerCase()
      await api.users.updateMe(token, { email: nextEmail })
      if (changed) {
        // The server re-opens verification on a new address and ends every session: tell the user why they
        // are signed out and what to do, then sign out cleanly.
        setEmailSuccess(`Un e-mail de validation a été envoyé à ${nextEmail}. Vous allez être déconnecté : cliquez sur le lien reçu pour réactiver votre compte, puis reconnectez-vous.`)
        setTimeout(() => { void logout().finally(() => router.replace(`/${locale}/auth/login?emailChanged=1`)) }, 6000)
        return
      }
      await reloadUser()
      setEmailSuccess('Vos informations ont été mises à jour avec succès.')
      setTimeout(() => setEmailSuccess(''), 4000)
    } catch (err: unknown) {
      setEmailError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.')
    } finally {
      setSavingInfo(false)
    }
  }

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordSuccess, setPasswordSuccess] = useState('')
  const [passwordError, setPasswordError] = useState('')

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token) return
    if (newPassword.length < 8) {
      setPasswordError('Le nouveau mot de passe doit comporter au moins 8 caractères.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Les nouveaux mots de passe ne correspondent pas.')
      return
    }
    setSavingPassword(true)
    setPasswordError('')
    setPasswordSuccess('')
    try {
      const res = await api.users.changePassword(token, {
        currentPassword: currentPassword || undefined,
        newPassword,
      })
      setPasswordSuccess(res.message || 'Votre mot de passe a été modifié avec succès.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setTimeout(() => setPasswordSuccess(''), 4000)
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : 'Erreur lors du changement de mot de passe.')
    } finally {
      setSavingPassword(false)
    }
  }

  const { permission: pushPermission, subscribed: pushSubscribed, loading: pushLoading, subscribe: pushSubscribe, unsubscribe: pushUnsubscribe } = usePushNotifications(token)

  // Weekly digest toggle
  const [digestEnabled, setDigestEnabled] = useState<boolean | null>(null)
  const digestValue = digestEnabled ?? (user?.weeklyDigestEnabled ?? true)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreference[]>([])
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false)
  const [notifPrefsSaved, setNotifPrefsSaved] = useState(false)

  useEffect(() => {
    if (!token) return
    api.notifications.getPreferences(token).then(setNotifPrefs).catch(() => {})
  }, [token])

  const updatePrefField = (
    eventType: string,
    patch: Partial<Pick<NotificationPreference, 'inAppEnabled' | 'emailEnabled' | 'pushEnabled' | 'frequency'>>,
  ) => {
    setNotifPrefs(prev => prev.map(p => (p.eventType === eventType ? { ...p, ...patch } : p)))
  }

  const handleSaveNotifPrefs = async () => {
    if (!token || savingNotifPrefs) return
    setSavingNotifPrefs(true)
    setNotifPrefsSaved(false)
    try {
      const updated = await api.notifications.updatePreferences(token, notifPrefs)
      setNotifPrefs(updated)
      setNotifPrefsSaved(true)
      setTimeout(() => setNotifPrefsSaved(false), 2500)
    } finally {
      setSavingNotifPrefs(false)
    }
  }

  const handleToggleDigest = async () => {
    if (!token) return
    const next = !digestValue
    setDigestEnabled(next)
    try {
      await api.users.setDigestPreference(token, next)
    } catch {
      setDigestEnabled(!next)
    }
  }

  // 2FA state — override tracks optimistic updates after enable/disable
  const [twoFaOverride, setTwoFaOverride] = useState<boolean | null>(null)
  const twoFaEnabled = twoFaOverride ?? (user?.twoFactorEnabled ?? false)
  const [totpSetup, setTotpSetup] = useState<{ qrCode: string; secret: string } | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [totpError, setTotpError] = useState('')
  const [totpLoading, setTotpLoading] = useState(false)
  const [showDisable, setShowDisable] = useState(false)
  useEffect(() => {
    if (user?.twoFactorEnabled !== undefined) setTwoFaOverride(null)
  }, [user?.twoFactorEnabled])

  const handleInit2fa = async () => {
    if (!token) return
    setTotpLoading(true)
    setTotpError('')
    try {
      const res = await api.auth.initTotp(token)
      setTotpSetup({ qrCode: res.qrCode, secret: res.secret })
      setTotpCode('')
    } catch (e) {
      setTotpError(e instanceof ApiError ? e.message : 'Erreur lors de l\'initialisation.')
    } finally {
      setTotpLoading(false)
    }
  }

  const handleEnable2fa = async () => {
    if (!token || totpCode.length !== 6) return
    setTotpLoading(true)
    setTotpError('')
    try {
      await api.auth.enableTotp(token, totpCode)
      setTwoFaOverride(true)
      setTotpSetup(null)
      setTotpCode('')
    } catch (e) {
      setTotpError(e instanceof ApiError ? e.message : 'Code incorrect.')
    } finally {
      setTotpLoading(false)
    }
  }

  const handleDisable2fa = async () => {
    if (!token || totpCode.length !== 6) return
    setTotpLoading(true)
    setTotpError('')
    try {
      await api.auth.disableTotp(token, totpCode)
      setTwoFaOverride(false)
      setShowDisable(false)
      setTotpCode('')
    } catch (e) {
      setTotpError(e instanceof ApiError ? e.message : 'Code incorrect.')
    } finally {
      setTotpLoading(false)
    }
  }

  const handleExport = async () => {
    if (!token) return
    setRequesting('export')
    setError('')
    try {
      const req = await api.gdpr.requestExport(token)
      setExportReq(req)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erreur lors de la demande.')
    } finally {
      setRequesting(null)
    }
  }

  const handleDelete = async () => {
    if (!token) return
    setRequesting('delete')
    setError('')
    try {
      const req = await api.gdpr.requestDeletion(token)
      setDeleteReq(req)
      setConfirmDelete(false)
      await logout()
      router.replace(`/${locale}/auth/login`)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erreur lors de la demande.')
    } finally {
      setRequesting(null)
    }
  }

  return (
    <div className="w-full space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Mon compte</h1>
        <p className="text-sm text-gray-500 mt-1">Informations et droits RGPD</p>
      </div>

      {/* Profile info */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900">Informations du compte</h2>
          <p className="text-xs text-gray-500 mt-0.5">Consultez et modifiez les informations associées à votre compte.</p>
        </div>

        {emailSuccess && (
          <div className="bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-sm text-green-700">
            {emailSuccess}
          </div>
        )}
        {emailError && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
            {emailError}
          </div>
        )}

        <form onSubmit={handleUpdateInfo} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Adresse email</label>
            <div className="flex gap-2">
              <input
                type="email"
                value={emailInput}
                onChange={e => setEmailInput(e.target.value)}
                required
                placeholder="votre.email@exemple.com"
                className="flex-1 h-10 px-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              />
              <button
                type="submit"
                disabled={savingInfo || !emailInput || emailInput === user?.email}
                className="h-10 px-4 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                {savingInfo ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </div>

          <div className="flex justify-between items-center text-sm pt-2 border-t border-gray-100">
            <span className="text-gray-500">Rôle sur la plateforme</span>
            <span className="text-gray-900 font-medium capitalize px-2.5 py-0.5 rounded-full bg-gray-100 text-xs">
              {user?.role?.toLowerCase()}
            </span>
          </div>
        </form>
      </div>

      {/* Security — Mot de passe */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900">Mot de passe</h2>
          <p className="text-xs text-gray-500 mt-0.5">Modifiez le mot de passe utilisé pour vous connecter à NourPlay.</p>
        </div>

        {passwordSuccess && (
          <div className="bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-sm text-green-700">
            {passwordSuccess}
          </div>
        )}
        {passwordError && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
            {passwordError}
          </div>
        )}

        <form onSubmit={handleChangePassword} className="space-y-3">
          <div>
            <label htmlFor="current-pwd" className="block text-xs font-medium text-gray-700 mb-1">Mot de passe actuel</label>
            <PasswordInput
              id="current-pwd"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              required
              inputClassName="w-full h-10 px-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-pwd" className="block text-xs font-medium text-gray-700 mb-1">Nouveau mot de passe</label>
              <PasswordInput
                id="new-pwd"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="Au moins 8 caractères"
                required
                minLength={8}
                inputClassName="w-full h-10 px-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              />
            </div>
            <div>
              <label htmlFor="confirm-pwd" className="block text-xs font-medium text-gray-700 mb-1">Confirmer le nouveau mot de passe</label>
              <PasswordInput
                id="confirm-pwd"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Confirmez le mot de passe"
                required
                minLength={8}
                inputClassName="w-full h-10 px-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={savingPassword || !newPassword || !confirmPassword}
              className="h-10 px-4 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {savingPassword ? 'Modification…' : 'Mettre à jour le mot de passe'}
            </button>
          </div>
        </form>
      </div>

      {/* Security — 2FA */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-5">
        <div>
          <h2 className="font-semibold text-gray-900">Sécurité</h2>
          <p className="text-xs text-gray-500 mt-1">Renforcez la sécurité de votre compte avec la double authentification.</p>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-800">Double authentification (2FA)</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {twoFaEnabled ? 'Activée — votre compte est protégé.' : 'Désactivée — recommandée pour sécuriser votre accès.'}
            </p>
          </div>
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${twoFaEnabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
            {twoFaEnabled ? 'Activée' : 'Désactivée'}
          </span>
        </div>

        {totpError && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">{totpError}</div>
        )}

        {!twoFaEnabled && !totpSetup && (
          <button
            onClick={handleInit2fa}
            disabled={totpLoading}
            className="h-9 px-4 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {totpLoading ? 'Chargement…' : 'Activer la 2FA'}
          </button>
        )}

        {!twoFaEnabled && totpSetup && (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">
              Scannez ce QR code avec votre application d&apos;authentification (Google Authenticator, Authy…), puis entrez le code généré.
            </p>
            <RemoteImage src={totpSetup.qrCode} alt="QR Code 2FA" width={160} height={160} className="w-40 h-40 rounded-xl border border-gray-200" />
            <div className="bg-gray-50 rounded-lg px-3 py-2">
              <p className="text-xs text-gray-500 mb-0.5">Ou entrez le code manuellement :</p>
              <code className="text-xs font-mono text-gray-800 break-all select-all">{totpSetup.secret}</code>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Code de vérification</label>
                <input
                  type="text" inputMode="numeric" pattern="\d{6}" maxLength={6}
                  value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-36 h-10 rounded-lg border border-gray-300 px-3 text-center text-xl tracking-widest font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleEnable2fa}
                  disabled={totpLoading || totpCode.length !== 6}
                  className="h-9 px-4 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                >
                  {totpLoading ? 'Vérification…' : 'Confirmer et activer'}
                </button>
                <button
                  onClick={() => { setTotpSetup(null); setTotpCode(''); setTotpError('') }}
                  className="h-9 px-4 border border-gray-200 text-gray-600 text-sm rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        )}

        {twoFaEnabled && !showDisable && (
          <button
            onClick={() => { setShowDisable(true); setTotpCode(''); setTotpError('') }}
            className="h-9 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 transition-colors"
          >
            Désactiver la 2FA
          </button>
        )}

        {twoFaEnabled && showDisable && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
            <p className="text-sm font-medium text-amber-800">
              Entrez votre code TOTP actuel pour désactiver la double authentification.
            </p>
            <input
              type="text" inputMode="numeric" pattern="\d{6}" maxLength={6}
              value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="w-36 h-10 rounded-lg border border-amber-300 px-3 text-center text-xl tracking-widest font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <div className="flex gap-2">
              <button
                onClick={handleDisable2fa}
                disabled={totpLoading || totpCode.length !== 6}
                className="h-9 px-4 bg-red-600 text-white text-sm font-medium rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {totpLoading ? 'Désactivation…' : 'Désactiver'}
              </button>
              <button
                onClick={() => { setShowDisable(false); setTotpCode(''); setTotpError('') }}
                className="h-9 px-4 border border-gray-200 text-gray-600 text-sm rounded-lg hover:bg-gray-50 transition-colors"
              >
                Annuler
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Language */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-1">Langue / Language</h2>
        <p className="text-xs text-gray-500 mb-4">Choisissez la langue de l&apos;interface. Change also the language of emails you receive.</p>
        <LocaleSwitcher />
      </div>

      {/* Notifications */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900 mb-1">Notifications</h2>
          <p className="text-xs text-gray-500">Gérez les emails et alertes que NourPlay vous envoie.</p>
        </div>

        {/* Weekly digest toggle */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-800">Résumé hebdomadaire</p>
            <p className="text-xs text-gray-500 mt-0.5">
              Reçoit chaque lundi un résumé de l&apos;activité de vos enfants.
            </p>
          </div>
          <button
            onClick={handleToggleDigest}
            role="switch"
            aria-checked={digestValue}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
              digestValue ? 'bg-indigo-600' : 'bg-gray-200'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${
                digestValue ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="border-t border-gray-100" />

        {/* Push notifications */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-800">Notifications push</p>
            <p className="text-xs text-gray-500 mt-0.5">
              Recevez une alerte instantanée quand un enfant demande une autorisation parentale.
            </p>
            {pushPermission === 'denied' && (
              <p className="text-xs text-red-500 mt-1">Notifications bloquées par le navigateur. Autorisez-les dans les paramètres.</p>
            )}
            {pushPermission === 'unsupported' && (
              <p className="text-xs text-gray-400 mt-1">Non disponible dans ce navigateur.</p>
            )}
          </div>
          {pushPermission !== 'unsupported' && (
            <button
              onClick={pushSubscribed ? pushUnsubscribe : pushSubscribe}
              disabled={pushLoading || pushPermission === 'denied'}
              className={`flex-shrink-0 h-8 px-3 text-xs font-medium rounded-lg transition-colors disabled:opacity-50 ${
                pushSubscribed
                  ? 'border border-gray-300 text-gray-600 hover:bg-gray-50'
                  : 'bg-indigo-600 text-white hover:bg-indigo-700'
              }`}
            >
              {pushLoading ? '…' : pushSubscribed ? 'Désactiver' : 'Activer'}
            </button>
          )}
        </div>

        {notifPrefs.length > 0 && (
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-gray-800">Alertes parentales configurables</p>
                <p className="text-xs text-gray-500">Choisissez les canaux et la fréquence de regroupement par événement.</p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveNotifPrefs()}
                disabled={savingNotifPrefs}
                className="h-8 px-3 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-50"
              >
                {notifPrefsSaved ? '✓ Enregistré' : savingNotifPrefs ? '…' : 'Enregistrer'}
              </button>
            </div>
            <div className="space-y-2">
              {notifPrefs.map(pref => (
                <div key={pref.eventType} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-gray-50 border border-gray-100 text-xs">
                  <span className="font-medium text-gray-800 flex-1 min-w-[200px]">
                    {NOTIF_EVENT_LABELS[pref.eventType] ?? pref.eventType}
                  </span>
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pref.inAppEnabled}
                        onChange={e => updatePrefField(pref.eventType, { inAppEnabled: e.target.checked })}
                      />
                      In-app
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pref.pushEnabled}
                        onChange={e => updatePrefField(pref.eventType, { pushEnabled: e.target.checked })}
                      />
                      Push
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pref.emailEnabled}
                        onChange={e => updatePrefField(pref.eventType, { emailEnabled: e.target.checked })}
                      />
                      E-mail
                    </label>
                    <select
                      value={pref.frequency}
                      onChange={e => updatePrefField(pref.eventType, { frequency: e.target.value as NotificationPreference['frequency'] })}
                      className="h-7 px-2 border border-gray-300 rounded-lg bg-white text-xs"
                    >
                      <option value="INSTANT">Instantané</option>
                      <option value="DAILY">Résumé quotidien</option>
                      <option value="WEEKLY">Résumé hebdo</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* GDPR rights */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-5">
        <div>
          <h2 className="font-semibold text-gray-900">Vos droits RGPD</h2>
          <p className="text-xs text-gray-500 mt-1">
            Conformément au RGPD et à la loi Informatique et Libertés, vous disposez des droits suivants sur vos données personnelles.
          </p>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        {/* Export */}
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-medium text-gray-800">Droit d&apos;accès — Export de données</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Téléchargez une copie de toutes vos données personnelles stockées sur NourPlay.
            </p>
          </div>
          {exportReq ? (
            <RequestStatus req={exportReq} />
          ) : (
            <button
              onClick={handleExport}
              disabled={requesting !== null}
              className="h-9 px-4 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {requesting === 'export' ? 'Demande en cours…' : 'Demander un export'}
            </button>
          )}
        </div>

        <div className="border-t border-gray-100" />

        {/* Deletion */}
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-medium text-gray-800">Droit à l&apos;effacement — Suppression du compte</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Demandez la suppression définitive de votre compte et de toutes vos données. Cette action est irréversible.
            </p>
          </div>
          {deleteReq ? (
            <RequestStatus req={deleteReq} />
          ) : confirmDelete ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-3">
              <p className="text-sm text-red-700 font-medium">
                Confirmer la suppression de votre compte ?
              </p>
              <p className="text-xs text-red-600">
                Toutes vos données (profils, playlists, historique) seront supprimées de façon permanente. Vous serez déconnecté immédiatement.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={handleDelete}
                  disabled={requesting !== null}
                  className="h-9 px-4 bg-red-600 text-white text-sm font-medium rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors"
                >
                  {requesting === 'delete' ? 'Suppression…' : 'Oui, supprimer mon compte'}
                </button>
                <button
                  onClick={() => setConfirmDelete(false)}
                  className="h-9 px-4 border border-gray-300 text-gray-600 text-sm rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Annuler
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              className="h-9 px-4 border border-red-300 text-red-600 text-sm font-medium rounded-lg hover:bg-red-50 transition-colors"
            >
              Supprimer mon compte
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
