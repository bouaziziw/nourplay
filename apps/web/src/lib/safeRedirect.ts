/**
 * Redirection post-connexion : n'accepte qu'un chemin interne (« /… »), jamais un schéma
 * (javascript:, data:), une URL absolue, une URL relative au protocole (« //hôte ») ni une variante
 * avec antislash ou caractère de contrôle. Sinon, retourne le repli.
 */
export function safeRedirectPath(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback
  if (!raw.startsWith('/') || raw.startsWith('//')) return fallback
  try {
    const u = new URL(raw, 'https://app.invalid')
    if (u.origin !== 'https://app.invalid') return fallback
    return u.pathname + u.search + u.hash
  } catch {
    return fallback
  }
}
