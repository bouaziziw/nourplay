import { api } from '../api'

/**
 * Sends the device timezone to the server, proving parent identity with the secret the parent
 * has just typed (account password or parent PIN). Best effort: a wrong secret (e.g. a child PIN
 * accepted by the unlock screen) or a network error is ignored and the previous zone is kept.
 * Call it only right after the parent authenticated, never from a child session.
 */
export function syncHouseholdTimezone(token: string, credential: string): void {
  let tz: string | undefined
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return
  }
  if (!tz || !credential) return
  api.users.updateTimezone(token, tz, credential).catch(() => {})
}
