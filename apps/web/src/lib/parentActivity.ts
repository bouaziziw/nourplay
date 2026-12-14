/**
 * Tracks deliberate user interaction so the API only renews the parent unlock for a parent who is really using
 * the app. Background polling (notifications, refresh…) must never keep an unattended dashboard unlocked.
 */
export const PARENT_ACTIVITY_WINDOW_MS = 5 * 60 * 1000

let lastInteractionAt = 0
let installed = false

export function markUserInteraction(now = Date.now()): void {
  lastInteractionAt = now
}

export function hasRecentUserInteraction(now = Date.now(), windowMs = PARENT_ACTIVITY_WINDOW_MS): boolean {
  return lastInteractionAt > 0 && now - lastInteractionAt <= windowMs
}

export function installUserInteractionTracking(target: Pick<Window, 'addEventListener'> | undefined): void {
  if (installed || !target) return
  installed = true
  for (const type of ['pointerdown', 'keydown', 'touchstart', 'wheel']) {
    target.addEventListener(type, () => markUserInteraction(), { passive: true, capture: true })
  }
}

/** Test helper. */
export function resetUserInteractionForTests(): void {
  lastInteractionAt = 0
}
