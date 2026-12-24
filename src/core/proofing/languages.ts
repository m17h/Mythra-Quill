/** Proofing languages offered by Set Language (BCP 47 tags as Word stores them in w:lang). */
export const LANGUAGES: [tag: string, name: string][] = [
  ['en-US', 'English (United States)'], ['en-GB', 'English (United Kingdom)'], ['en-AU', 'English (Australia)'], ['en-CA', 'English (Canada)'], ['en-IN', 'English (India)'], ['en-IE', 'English (Ireland)'], ['en-NZ', 'English (New Zealand)'], ['en-ZA', 'English (South Africa)'],
  ['af-ZA', 'Afrikaans'], ['ar-SA', 'Arabic (Saudi Arabia)'], ['bg-BG', 'Bulgarian'], ['ca-ES', 'Catalan'], ['zh-CN', 'Chinese (Simplified)'], ['zh-TW', 'Chinese (Traditional)'], ['hr-HR', 'Croatian'], ['cs-CZ', 'Czech'], ['da-DK', 'Danish'],
  ['nl-BE', 'Dutch (Belgium)'], ['nl-NL', 'Dutch (Netherlands)'], ['et-EE', 'Estonian'], ['fi-FI', 'Finnish'], ['fr-CA', 'French (Canada)'], ['fr-FR', 'French (France)'], ['fr-CH', 'French (Switzerland)'], ['de-AT', 'German (Austria)'], ['de-DE', 'German (Germany)'], ['de-CH', 'German (Switzerland)'],
  ['el-GR', 'Greek'], ['he-IL', 'Hebrew'], ['hi-IN', 'Hindi'], ['hu-HU', 'Hungarian'], ['id-ID', 'Indonesian'], ['it-IT', 'Italian (Italy)'], ['it-CH', 'Italian (Switzerland)'], ['ja-JP', 'Japanese'], ['ko-KR', 'Korean'], ['lv-LV', 'Latvian'], ['lt-LT', 'Lithuanian'],
  ['nb-NO', 'Norwegian (Bokmål)'], ['nn-NO', 'Norwegian (Nynorsk)'], ['fa-IR', 'Persian'], ['pl-PL', 'Polish'], ['pt-BR', 'Portuguese (Brazil)'], ['pt-PT', 'Portuguese (Portugal)'], ['ro-RO', 'Romanian'], ['ru-RU', 'Russian'], ['sr-Latn-RS', 'Serbian (Latin)'],
  ['sk-SK', 'Slovak'], ['sl-SI', 'Slovenian'], ['es-MX', 'Spanish (Mexico)'], ['es-ES', 'Spanish (Spain)'], ['sv-SE', 'Swedish'], ['ta-IN', 'Tamil'], ['tr-TR', 'Turkish'], ['uk-UA', 'Ukrainian'], ['vi-VN', 'Vietnamese'], ['cy-GB', 'Welsh']
]
const NAMES = new Map(LANGUAGES.map(([tag, name]) => [tag.toLowerCase(), name]))
export const languageName = (tag: string): string => NAMES.get(tag.toLowerCase()) ?? tag
export const isEnglish = (tag: string): boolean => /^en(-|_|$)/i.test(tag)
export type Dialect = 'American' | 'British' | 'Australian' | 'Canadian' | 'Indian'
/** English dialect whose spelling a language uses. */
export function dialectOf(tag: string): Dialect {
  const region = tag.split(/[-_]/).at(-1)!.toUpperCase()
  return region === 'CA' ? 'Canadian' : region === 'AU' || region === 'NZ' ? 'Australian' : region === 'IN' ? 'Indian' : ['GB', 'IE', 'ZA', 'UK'].includes(region) ? 'British' : 'American'
}
/** A valid BCP 47-shaped tag (what Word accepts in w:lang). */
export const isLanguageTag = (tag: string): boolean => /^[a-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|\d{3}))?$/.test(tag)
