/** Searching help topics, and turning their light markup into parts to draw. */
import { fold } from '@renderer/search/fuzzy'
import { HELP_TOPICS, type HelpTopic } from './topics'

const plain = (t: HelpTopic): string => fold(t.body.join(' ').replace(/\*\*|\{key:[^}]+\}/g, ''))
let index: { topic: HelpTopic; title: string; keywords: string; body: string }[] | null = null

/** Topics that contain the words of the query, those with all of them first; titles count most, then keywords, then the text. */
export function searchHelp(query: string): HelpTopic[] {
  index ??= HELP_TOPICS.map(topic => ({ topic, title: fold(topic.title), keywords: fold(`${topic.keywords ?? ''} ${topic.section}`), body: plain(topic) }))
  const words = fold(query).split(/[^\p{L}\p{N}^]+/u).filter(w => w && !STOP.has(w))
  if (!words.length) return []
  const at = (text: string, w: string): boolean => text.startsWith(w) || text.includes(` ${w}`)
  return index.map(e => {
    let score = 0, found = 0
    for (const w of words) {
      const s = at(e.title, w) ? 10 : at(e.keywords, w) ? 6 : at(e.body, w) ? 3 : w.length > 3 && e.body.includes(w) ? 1 : 0
      if (s) found++
      score += s
    }
    return { e, score, found }
  }).filter(x => x.found > words.length / 2).sort((a, b) => b.found - a.found || b.score - a.score).map(x => x.e.topic)
}
const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'how', 'do', 'i', 'my', 'is', 'can', 'with', 'and', 'for', 'what', 'where'])

export type Inline = { text: string; bold?: boolean } | { key: string }
/** "Press **Home** or {key:edit.find}" as parts. */
export function inlineParts(s: string): Inline[] {
  return s.split(/(\*\*[^*]+\*\*|\{key:[\w.]+\})/).filter(Boolean).map(p => p.startsWith('**') ? { text: p.slice(2, -2), bold: true } : p.startsWith('{key:') ? { key: p.slice(5, -1) } : { text: p })
}
export type HelpBlock = { kind: 'p'; text: string } | { kind: 'ul' | 'ol'; items: string[] }
export function blocksOf(body: string[]): HelpBlock[] {
  const out: HelpBlock[] = []
  for (const line of body) {
    const m = /^(- |\d+\. )(.*)$/.exec(line), last = out.at(-1)
    if (!m) { out.push({ kind: 'p', text: line }); continue }
    const kind = m[1] === '- ' ? 'ul' : 'ol'
    if (last?.kind === kind) last.items.push(m[2]); else out.push({ kind, items: [m[2]] })
  }
  return out
}
