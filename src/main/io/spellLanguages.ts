import { app, type Session } from 'electron'

/**
 * Point the system spelling checker at the languages a document uses, after the computer's own. macOS
 * detects languages itself. Tags without a dictionary fall back to the same language elsewhere.
 */
export function setSpellLanguages(session: Session, languages: string[]): void {
  if (process.platform === 'darwin') return
  const available = session.availableSpellCheckerLanguages
  const find = (tag: string): string | undefined => available.find(l => l.toLowerCase() === tag.toLowerCase()) ?? available.find(l => l.split('-')[0] === tag.split('-')[0].toLowerCase())
  const chosen = [...new Set([...languages, app.getLocale(), 'en-US'].map(find).filter(l => l !== undefined))]
  if (chosen.length) session.setSpellCheckerLanguages(chosen)
}
