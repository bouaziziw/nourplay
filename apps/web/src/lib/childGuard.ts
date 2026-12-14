/**
 * Route guard for the child area. It separates two questions that used to be mixed up:
 *  - is the ACCOUNT authenticated (token, restored silently from the refresh cookie)?
 *  - is a child PROFILE selected (local child session)?
 * Only a definitive loss of the account sends the user to the login page; picking, switching or
 * re-picking a child profile never does.
 */
export type ChildGuardAction = 'wait' | 'login' | 'profiles' | 'stay'

export interface ChildGuardInput {
  authLoading: boolean
  isUnlocking: boolean
  parentModeUnlocked: boolean
  hasToken: boolean
  /** The API was unreachable while restoring the session: the account is still signed in. */
  sessionUnavailable: boolean
  sessionHydrated: boolean
  hasChildSession: boolean
  isProfileSelector: boolean
}

export function childGuardAction(i: ChildGuardInput): ChildGuardAction {
  if (i.authLoading || i.isUnlocking || i.parentModeUnlocked) return 'wait'
  if (!i.hasToken) return i.sessionUnavailable ? 'wait' : 'login'
  if (!i.sessionHydrated) return 'wait'
  if (!i.hasChildSession && !i.isProfileSelector) return 'profiles'
  return 'stay'
}
