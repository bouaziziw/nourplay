import { defineRouting } from 'next-intl/routing'
import { locales, defaultLocale } from '@nourplay/i18n'

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: 'as-needed',
  // next-intl 4 defaults to a session cookie: keep the language choice for a year, as before.
  localeCookie: { maxAge: 60 * 60 * 24 * 365 },
})
