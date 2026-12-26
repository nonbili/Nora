import { getLocales } from 'expo-localization'
import i18n from 'i18next'
import { resolveI18nLanguageFromExpoLocale } from '@/lib/i18n'
import { settings$ } from '@/states/settings'

/** For what runs in the background, where no page is shown that sets the language. */
export async function ensureAppLanguage() {
  const language = settings$.language.get() || resolveI18nLanguageFromExpoLocale(getLocales()[0]) || 'en'
  if (i18n.language !== language) await i18n.changeLanguage(language)
}
