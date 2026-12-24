/** Reads the packed WordNet data (build/thesaurus/build.mjs) and answers lookups. DOM-free. */
import { baseForms, inflect, type Form, type PartOfSpeech } from './inflect'

export interface Meaning {
  pos: PartOfSpeech
  /** Dictionary form this meaning belongs to ("run" for "running"). */
  lemma: string
  definition: string
  /** Already in the form of the word that was looked up. */
  synonyms: string[]
  /** Close in meaning, or broader when a word has no real synonym. */
  related: string[]
  antonyms: string[]
}
export interface ThesaurusEntry { word: string; meanings: Meaning[] }

export class Thesaurus {
  private synsets: string[]
  private words = new Map<string, string>()
  constructor(data: string) {
    const split = data.indexOf('\n\n')
    this.synsets = data.slice(0, split).split('\n')
    for (const line of data.slice(split + 2).split('\n')) { const tab = line.indexOf('\t'); this.words.set(line.slice(0, tab), line.slice(tab + 1)) }
  }
  private senses(lemma: string): { line: string; pos: PartOfSpeech }[] {
    return (this.words.get(lemma)?.split(' ') ?? []).map(id => this.synsets[parseInt(id, 36)]).map(line => ({ line, pos: line[0] as PartOfSpeech }))
  }
  lookup(text: string): ThesaurusEntry {
    const word = text.trim().replaceAll('’', "'").replace(/'s$/, '').toLowerCase().replace(/\s+/g, ' ')
    const meanings: Meaning[] = [], seen = new Set<string>()
    for (const base of baseForms(word, (l, pos) => this.senses(l).some(s => s.pos === pos))) for (const { line, pos } of this.senses(base.lemma)) {
      if (base.pos && pos !== base.pos || seen.has(line)) continue
      seen.add(line)
      const form = (w: string): string => { const f: Form = base.form; return inflect(w, f) }
      const [, words, definition, antonyms, near] = line.split('|')
      const synonyms = words.split(';').filter(w => w !== base.lemma)
      const related = near ? near.split(' ').flatMap(id => this.synsets[parseInt(id, 36)].split('|')[1].split(';')).filter(w => w !== base.lemma && !synonyms.includes(w)) : []
      meanings.push({ pos, lemma: base.lemma, definition, synonyms: synonyms.map(form), related: [...new Set(related)].slice(0, 12).map(form), antonyms: antonyms ? antonyms.split(';').map(form) : [] })
    }
    return { word, meanings }
  }
}
