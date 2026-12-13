/**
 * Comptes privilégiés (ADMIN / MODERATOR) définis par configuration, jamais en dur dans le code.
 * ADMIN_EMAILS et MODERATOR_EMAILS : listes séparées par des virgules.
 * Une promotion n'est appliquée qu'à un compte EXISTANT dont l'e-mail est vérifié.
 */
function parseList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
}

export function isConfiguredAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false
  return parseList(process.env.ADMIN_EMAILS).includes(email.trim().toLowerCase())
}

export function isConfiguredModeratorEmail(email: string | null | undefined): boolean {
  if (!email) return false
  return parseList(process.env.MODERATOR_EMAILS).includes(email.trim().toLowerCase())
}

/** Rôle à attribuer d'après la configuration, ou null. Exige un e-mail vérifié. */
export function configuredRoleFor(
  email: string | null | undefined,
  emailVerified: boolean,
): 'ADMIN' | 'MODERATOR' | null {
  if (!emailVerified) return null
  if (isConfiguredAdminEmail(email)) return 'ADMIN'
  if (isConfiguredModeratorEmail(email)) return 'MODERATOR'
  return null
}
