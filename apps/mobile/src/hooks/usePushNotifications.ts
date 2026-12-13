import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import type * as NotificationsTypes from 'expo-notifications'
import * as Device from 'expo-device'
import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { api } from '../api'

const PUSH_TOKEN_KEY = 'nourplay_push_token'

// Couleur d'accentuation NourPlay
const BRAND_COLOR = '#1c90d8'

const isExpoGo =
  Constants.executionEnvironment === 'storeClient' ||
  Constants.appOwnership === 'expo'

let handlerConfigured = false
// Token Expo enregistré pour la session courante : sert à le retirer à la déconnexion.
let registeredPushToken: string | null = null

const PENDING_RELEASE_KEY = 'nourplay_push_release_pending'

/**
 * Retire ce téléphone des notifications du compte qui se déconnecte. Sans session ni jeton de compte : le
 * jeton push est marqué « à retirer » (stockage sécurisé) puis envoyé ; s'il échoue (hors ligne), il reste
 * en attente et `flushPendingPushRelease` le réessaie au prochain démarrage.
 */
export async function releasePushToken(): Promise<void> {
  const token = registeredPushToken ?? (await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null))
  registeredPushToken = null
  await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY).catch(() => {})
  if (token) await SecureStore.setItemAsync(PENDING_RELEASE_KEY, token).catch(() => {})
  await flushPendingPushRelease()
}

/** Réessaie un retrait resté en attente (téléphone hors ligne à la déconnexion). Silencieux en cas d'échec. */
export async function flushPendingPushRelease(): Promise<void> {
  const pending = await SecureStore.getItemAsync(PENDING_RELEASE_KEY).catch(() => null)
  if (!pending) return
  try {
    await api.deviceTokens.release(pending)
    await SecureStore.deleteItemAsync(PENDING_RELEASE_KEY).catch(() => {})
  } catch {
    // Toujours hors ligne : le jeton reste en attente.
  }
}

function getNotificationsModule(): typeof NotificationsTypes | null {
  if (isExpoGo) {
    // Expo Go (SDK 53+) ne supporte plus les notifications push distantes sur Android
    // et émet des avertissements au chargement de `expo-notifications`.
    return null
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-notifications') as typeof NotificationsTypes
    if (!handlerConfigured) {
      handlerConfigured = true
      mod.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      })
    }
    return mod
  } catch {
    return null
  }
}

/**
 * Envoie une notification locale immédiate sur l'appareil pour alerter
 * le parent ou l'enfant lorsque le temps d'écran autorisé est écoulé.
 */
export async function sendLocalScreenTimeNotification(profileName: string): Promise<void> {
  const Notifications = getNotificationsModule()
  if (!Notifications) return
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Temps d’écran écoulé ⏰',
        body: `La session de visionnage de ${profileName} est terminée pour aujourd'hui.`,
        sound: 'default',
        color: BRAND_COLOR,
        data: { type: 'SCREEN_TIME_ALERT', profileName },
      },
      trigger: null, // Déclenchement instantané
    })
  } catch (err) {
    console.warn('Impossible d’émettre la notification locale de temps d’écran :', err)
  }
}

export function usePushNotifications(accessToken: string | null) {
  const registeredRef = useRef(false)

  useEffect(() => {
    // Déconnecté : on réarme l'enregistrement pour le prochain compte (le flag n'est plus collant) et on
    // réessaie un retrait resté en attente.
    if (!accessToken) {
      registeredRef.current = false
      void flushPendingPushRelease()
      return
    }
    if (registeredRef.current || isExpoGo) return

    registerForPushNotificationsAsync(accessToken)
      .then(token => {
        if (!token) return
        registeredRef.current = true
        registeredPushToken = token
        void SecureStore.setItemAsync(PUSH_TOKEN_KEY, token).catch(() => {})
      })
      .catch(err => console.warn('Échec enregistrement push token :', err))
  }, [accessToken])

  // Écoute de la réception de notifications (development build / production uniquement)
  useEffect(() => {
    const Notifications = getNotificationsModule()
    if (!Notifications) return

    const receivedSubscription = Notifications.addNotificationReceivedListener(notification => {
      const data = notification.request.content.data
      if (data?.type === 'SCREEN_TIME_ALERT') {
        console.log('[Notification Reçue] Alerte temps d’écran :', notification.request.content.body)
      }
    })

    const responseSubscription = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data
      console.log('[Notification Cliquée] Interaction utilisateur :', data)
    })

    return () => {
      receivedSubscription.remove()
      responseSubscription.remove()
    }
  }, [])
}

async function registerForPushNotificationsAsync(accessToken: string): Promise<string | null> {
  const Notifications = getNotificationsModule()
  if (!Notifications) return null

  // Les notifications push Expo nécessitent un appareil physique
  if (!Device.isDevice) return null

  type PermResponse = { granted: boolean; canAskAgain: boolean }
  const existingPerms = (await Notifications.getPermissionsAsync()) as unknown as PermResponse

  let finalGranted = existingPerms.granted

  if (!existingPerms.granted && existingPerms.canAskAgain) {
    const { granted } = (await Notifications.requestPermissionsAsync()) as unknown as PermResponse
    finalGranted = granted
  }

  if (!finalGranted) return null

  // Configuration des canaux de notification sur Android
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'NourPlay',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: BRAND_COLOR,
    })

    await Notifications.setNotificationChannelAsync('screen-time', {
      name: 'Contrôle parental et temps d’écran',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      vibrationPattern: [0, 350, 200, 350],
      lightColor: '#ef4444',
    })
  }

  // Récupération de l'identifiant de projet Expo (EAS ou Config locale)
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId ??
    undefined

  const tokenData = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
  const token = tokenData.data
  const platform = Platform.OS === 'ios' ? 'ios' : 'android'

  // Le même téléphone se reconnecte : annuler un retrait en attente, sinon il supprimerait ce nouvel abonnement.
  await SecureStore.deleteItemAsync(PENDING_RELEASE_KEY).catch(() => {})
  await api.deviceTokens.register(accessToken, { token, platform })
  return token
}
