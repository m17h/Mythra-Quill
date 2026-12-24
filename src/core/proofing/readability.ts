/** Word Count statistics beyond counting: sentences, readability scores, reading and speaking time. */
import type { Node as PMNode } from 'prosemirror-model'
import { blocksFromJSON } from '../model/document'
import { proofText } from './text'

export interface TextStatistics {
  words: number; characters: number; charactersNoSpaces: number; paragraphs: number
  sentences: number; wordsPerSentence: number
  /** English only; null when there is too little text or the document is in another language. */
  readingEase: number | null; gradeLevel: number | null
  readingMinutes: number; speakingMinutes: number
}

/** English syllable estimate (vowel groups with the usual silent-e and suffix corrections). */
export function syllables(word: string): number {
  let w = word.toLowerCase().replace(/[’']s$/, '').replace(/[^a-z]/g, '')
  if (!w) return 1
  if (w.length <= 3) return 1
  let extra = 0
  if (/(ia|io|ua|eo|iu)(?!n$|ns$|r$|us$)/.test(w) && !/(tion|sion|cial|tial|cious|tious|gion|qua|gua|que)/.test(w)) extra++
  if (/[^aeiou]le[sd]?$/.test(w)) extra++
  w = w.replace(/(?:[^laeiouy]es|[^td]ed|[^laeiouy]e|le[sd]?)$/, m => m.length > 1 && /^[^aeiou]/.test(m) ? m[0] : '').replace(/^y/, '')
  const groups = w.match(/[aeiouy]{1,2}/g)?.length ?? 0
  return Math.max(1, groups + extra)
}

const ABBREVIATION = /(?:^|\s)(?:[A-Za-z]|mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|no|fig|al|inc|ltd|co|corp|dept|approx|est|vol|pp|ch|sec|a\.m|p\.m|u\.s)\.$/i
/** Offsets of each sentence in `text` (trailing spaces belong to the sentence before them). */
export function sentenceRanges(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  let start = 0
  for (const m of text.matchAll(/[.!?…]+["'”’)\]]*(?=\s|$)\s*|\n+/g)) {
    const end = m.index + m[0].length
    const upto = text.slice(start, m.index + 1)
    if (m[0].startsWith('.') && !m[0].startsWith('..') && end < text.length && (ABBREVIATION.test(upto) || /^\p{Ll}/u.test(text.slice(end)))) continue
    if (/[\p{L}\p{N}]/u.test(text.slice(start, end))) { out.push({ start, end }); start = end }
  }
  if (/[\p{L}\p{N}]/u.test(text.slice(start))) out.push({ start, end: text.length })
  return out
}

export interface StatisticsOptions { includeNotes?: boolean; includeTextBoxes?: boolean; english?: boolean }
/** Paragraph texts of a document or fragment in reading order, optionally with note bodies and text boxes. */
export function paragraphTexts(node: PMNode, opts: StatisticsOptions = {}): string[] {
  const out: string[] = []
  const visit = (root: PMNode): void => {
    root.descendants(n => {
      if (n.type.name !== 'paragraph') return true
      out.push(proofText(n).text.replaceAll('\ufffc', ''))
      n.forEach(child => {
        if (child.marks.some(m => m.type.name === 'deletion')) return
        if (opts.includeNotes && child.type.name === 'footnote') for (const block of blocksFromJSON(child.attrs.content)) visit(block.type.name === 'paragraph' ? root.type.schema.nodes.section.create(null, block) : block)
        if (opts.includeTextBoxes && child.type.name === 'shape' && child.attrs.text) out.push(...String(child.attrs.text).split('\n'))
      })
      return false
    })
  }
  visit(node)
  return out
}

export function statisticsOf(texts: string[], english = true): TextStatistics {
  let words = 0, characters = 0, noSpaces = 0, paragraphs = 0, sentences = 0, syllableCount = 0, proseWords = 0
  for (const text of texts) {
    if (text.trim()) paragraphs++
    const found = text.match(/[^\s—–]+/g) ?? []
    words += found.length
    characters += text.length
    noSpaces += text.replace(/\s/g, '').length
    const spoken = found.filter(w => /[\p{L}\p{N}]/u.test(w))
    if (!spoken.length) continue
    proseWords += spoken.length
    sentences += Math.max(1, sentenceRanges(text).length)
    if (english) for (const w of spoken) syllableCount += /\p{L}/u.test(w) ? w.split(/[-/]/).reduce((n, part) => n + (part ? syllables(part) : 0), 0) : 1
  }
  const perSentence = sentences ? proseWords / sentences : 0, perWord = proseWords ? syllableCount / proseWords : 0
  const round = (n: number) => Math.round(n * 10) / 10
  const scored = english && proseWords > 0
  return {
    words, characters, charactersNoSpaces: noSpaces, paragraphs, sentences, wordsPerSentence: round(perSentence),
    readingEase: scored ? round(Math.max(0, Math.min(100, 206.835 - 1.015 * perSentence - 84.6 * perWord))) : null,
    gradeLevel: scored ? round(Math.max(0, 0.39 * perSentence + 11.8 * perWord - 15.59)) : null,
    // Average adult silent reading and presentation speeds.
    readingMinutes: words / 238, speakingMinutes: words / 140
  }
}
export const textStatistics = (node: PMNode, opts: StatisticsOptions = {}): TextStatistics => statisticsOf(paragraphTexts(node, opts), opts.english ?? true)

/** "2 min 30 sec", "45 sec", "1 hr 5 min". */
export function formatDuration(minutes: number): string {
  const seconds = Math.round(minutes * 60)
  if (seconds < 60) return `${seconds} sec`
  if (seconds < 3600) { const s = seconds % 60; return `${Math.floor(seconds / 60)} min${s ? ` ${s} sec` : ''}` }
  const m = Math.round((seconds % 3600) / 60)
  return `${Math.floor(seconds / 3600)} hr${m ? ` ${m} min` : ''}`
}
