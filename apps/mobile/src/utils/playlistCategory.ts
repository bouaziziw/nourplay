export interface PlaylistCategoryDef {
  id: string
  label: string
  emoji: string
  desc: string
  themeCategory: 'stories' | 'animals' | 'fun' | 'learn' | 'creativity' | 'cartoons' | 'general'
}

export const PLAYLIST_CATEGORIES: PlaylistCategoryDef[] = [
  {
    id: 'stories',
    label: 'Histoires & Contes',
    emoji: '🌙',
    desc: 'Contes du soir, histoires des prophètes, récits de sagesse',
    themeCategory: 'stories',
  },
  {
    id: 'animals',
    label: 'Animaux & Nature',
    emoji: '🦁',
    desc: 'Le monde animal, safaris, faune et flore, découvertes nature',
    themeCategory: 'animals',
  },
  {
    id: 'fun',
    label: 'Comptines & Chansons',
    emoji: '🎵',
    desc: 'Musique pour enfants, danses, karaoké et comptines joyeuses',
    themeCategory: 'fun',
  },
  {
    id: 'learn',
    label: 'Éveil & Découverte',
    emoji: '🔤',
    desc: 'Alphabet, chiffres, sciences, langues et apprentissages ludiques',
    themeCategory: 'learn',
  },
  {
    id: 'creativity',
    label: 'Dessin & Créativité',
    emoji: '🎨',
    desc: 'Coloriage, travaux manuels, origami et peinture créative',
    themeCategory: 'creativity',
  },
  {
    id: 'cartoons',
    label: 'Dessins Animés & Aventure',
    emoji: '🚀',
    desc: 'Aventures héroïques, exploration spatiale et dessins animés',
    themeCategory: 'cartoons',
  },
  {
    id: 'general',
    label: 'Général & Famille',
    emoji: '🎬',
    desc: 'Vidéos familiales et sélection éducative variée',
    themeCategory: 'general',
  },
]

export interface LanguageOption {
  value: string
  label: string
  flag: string
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { value: 'fr', label: 'Français', flag: '🇫🇷' },
  { value: 'ar', label: 'Arabe (العربية)', flag: '🇸🇦' },
  { value: 'en', label: 'Anglais (English)', flag: '🇬🇧' },
  { value: 'es', label: 'Espagnol (Español)', flag: '🇪🇸' },
  { value: 'de', label: 'Allemand (Deutsch)', flag: '🇩🇪' },
  { value: 'it', label: 'Italien (Italiano)', flag: '🇮🇹' },
  { value: 'tr', label: 'Turc (Türkçe)', flag: '🇹🇷' },
  { value: 'multi', label: 'Multilingue', flag: '🌐' },
]

export const AGE_GROUPS = [
  { value: 'AGE_0_3', label: '0–3' },
  { value: 'AGE_4_6', label: '4–6' },
  { value: 'AGE_7_9', label: '7–9' },
  { value: 'AGE_10_12', label: '10–12' },
  { value: 'AGE_13_15', label: '13–15' },
] as const

export const VISIBILITY_OPTIONS: Array<{
  value: 'PRIVATE' | 'SHARED_USERS' | 'SHARED_LINK'
  label: string
  desc: string
}> = [
  { value: 'PRIVATE', label: 'Privée', desc: 'Visible uniquement par vous' },
  { value: 'SHARED_USERS', label: 'Partagée', desc: 'Partagée avec des utilisateurs spécifiques' },
  { value: 'SHARED_LINK', label: 'Lien public', desc: 'Accessible via un lien' },
]

const CAT_REGEX = /^\[cat:([a-zA-Z0-9_-]+)\]\s*/i

/**
 * Packs category identifier into the description string so it is persisted
 * transparently in the database without schema changes.
 */
export function packPlaylistDescription(category: string, userDescription?: string): string {
  const clean = (userDescription ?? '').replace(CAT_REGEX, '').trim()
  const resolvedCategory = category.trim() || 'general'
  return clean ? `[cat:${resolvedCategory}] ${clean}` : `[cat:${resolvedCategory}]`
}

function detectFallbackCategory(name: string, description: string): string {
  const text = `${name} ${description}`.toLowerCase()
  if (/(anim|lion|safari|zoo|jungle|dino|chat|chien|oiseau)/.test(text)) return 'animals'
  if (/(histoir|conte|nuit|dormir|sommeil|prophet|coran|islam|sourat|doua|ramadan)/.test(text)) return 'stories'
  if (/(chans|comptin|musique|chante|danse|karaoke|dessin|colori|peint|bricol|art)/.test(text)) return 'fun'
  if (/(apprend|alphabet|chiffre|nombre|ecole|science|espace|decouvert|anglais|arabe|lire|math|planete|fusee|univers)/.test(text)) return 'learn'
  return 'general'
}

/**
 * Extracts category and clean user description from raw description.
 * Falls back to semantic detection if no explicit [cat:...] tag is present.
 */
export function unpackPlaylistDescription(
  rawDescription?: string | null,
  name?: string,
): { category: string; cleanDescription: string } {
  const raw = rawDescription ?? ''
  const match = raw.match(CAT_REGEX)
  if (match) {
    const category = match[1].toLowerCase()
    const cleanDescription = raw.replace(CAT_REGEX, '').trim()
    return { category, cleanDescription }
  }

  return {
    category: detectFallbackCategory(name ?? '', raw),
    cleanDescription: raw.trim(),
  }
}

export function getCategoryBadge(categoryId: string): { label: string; emoji: string } {
  const cat = PLAYLIST_CATEGORIES.find(c => c.id === categoryId)
  if (cat) {
    return { label: cat.label, emoji: cat.emoji }
  }
  return { label: 'Général', emoji: '🎬' }
}

export function getLanguageBadge(langCode: string): { label: string; flag: string } {
  const opt = LANGUAGE_OPTIONS.find(l => l.value.toLowerCase() === langCode.toLowerCase())
  if (opt) return { label: opt.label, flag: opt.flag }
  return { label: langCode.toUpperCase(), flag: '🌐' }
}

/**
 * Validates that an optional external playlist/channel/video URL uses http(s).
 */
export function isValidExternalPlaylistUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * Parses a date-time string entered as "YYYY-MM-DD HH:mm" or ISO string into an ISO timestamp.
 * Returns null if invalid.
 */
export function parseScheduleInputToIso(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}$/.test(trimmed)
    ? trimmed.replace(/\s+/, 'T')
    : trimmed
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

export function formatScheduleInputValue(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
