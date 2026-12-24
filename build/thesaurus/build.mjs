// Builds src/renderer/src/thesaurus/wordnet.txt.gz from the WordNet database files.
//   npm pack wordnet-db@3.1.14   (unpack it somewhere outside the repo)
//   node build/thesaurus/build.mjs <folder with data.noun, index.sense, ...>
// Format, after gunzip: "synsets\n\nwords". A synset line is
//   part of speech | word;word;... | definition | antonyms;... | ids of similar or broader synsets
// and a word line is "word id id ..." with the most common meaning first. Ids are base-36 line numbers.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const dir = process.argv[2]
if (!dir) throw new Error('Pass the folder that holds the WordNet files (data.noun, index.sense, ...).')
const lines = name => readFileSync(join(dir, name), 'latin1').split('\n').filter(l => l && l[0] !== ' ')
const POS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' }
const synsets = new Map()
for (const [file, pos] of Object.entries(POS)) for (const line of lines(`data.${file}`)) {
  const [data, gloss = ''] = line.split(' | '), f = data.split(' ')
  const count = parseInt(f[3], 16), words = [], pointers = []
  for (let i = 0; i < count; i++) words.push(f[4 + i * 2].replace(/\((a|p|ip)\)$/, '').replaceAll('_', ' '))
  let at = 4 + count * 2
  const n = Number(f[at++])
  for (let i = 0; i < n; i++, at += 4) pointers.push({ type: f[at], target: `${f[at + 2] === 's' ? 'a' : f[at + 2]}${f[at + 1]}`, from: parseInt(f[at + 3].slice(0, 2), 16), to: parseInt(f[at + 3].slice(2), 16) })
  // The definition without its example sentences.
  const definition = gloss.trim().replace(/;\s*".*$/, '').replace(/^"[^"]*"\s*;?\s*/, '').replaceAll('|', '/').trim()
  synsets.set(pos + f[0], { pos, words, pointers, definition })
}
const plain = w => /^\p{Ll}[\p{L}' .-]*$/u.test(w) && !/\d/.test(w)
for (const [id, s] of synsets) {
  const related = type => s.pointers.filter(p => type.includes(p.type)).map(p => p.target)
  if (related(['@i']).length || !s.words.some(plain)) { synsets.delete(id); continue }
  s.antonyms = [...new Set(s.pointers.filter(p => p.type === '!').map(p => synsets.get(p.target)?.words[p.to - 1]).filter(w => w && plain(w)))]
  s.words = s.words.filter(plain)
  s.near = related(['&']).slice(0, 8)
  if (s.words.length === 1 && !s.near.length) s.near = related(['@']).slice(0, 1)
}
// A phrase with neither synonyms nor antonyms gives nobody anything to choose from.
for (const [id, s] of synsets) if (s.words.length === 1 && s.words[0].includes(' ') && !s.antonyms.length) synsets.delete(id)
const ids = new Map([...synsets.keys()].map((id, i) => [id, i]))
const index = new Map()
const SENSE = { 1: 'n', 2: 'v', 3: 'a', 4: 'r', 5: 'a' }
for (const line of lines('index.sense')) {
  const [key, offset, sense, tags] = line.split(' '), [lemma, rest] = key.split('%'), id = SENSE[rest[0]] + offset
  const s = synsets.get(id), word = lemma.replaceAll('_', ' ')
  if (!s || !s.words.some(w => w.toLowerCase() === word)) continue
  if (!index.has(word)) index.set(word, new Map())
  index.get(word).set(id, { tags: Number(tags), sense: Number(sense) })
}
const b36 = id => ids.get(id).toString(36)
const synsetText = [...synsets.values()].map(s => `${s.pos}|${s.words.join(';')}|${s.definition}|${s.antonyms.join(';')}|${s.near.filter(id => ids.has(id)).map(b36).join(' ')}`).join('\n')
const wordText = [...index].sort(([a], [b]) => a < b ? -1 : 1).map(([w, senses]) => `${w}\t${[...senses].sort(([, a], [, b]) => b.tags - a.tags || a.sense - b.sense).map(([id]) => b36(id)).join(' ')}`).join('\n')
const out = join(import.meta.dirname, '../../src/renderer/src/thesaurus/wordnet.txt.gz')
const gz = gzipSync(Buffer.from(`${synsetText}\n\n${wordText}`, 'utf8'), { level: 9 })
gz[9] = 255 // same bytes whatever system built it
writeFileSync(out, gz)
console.log(`${synsets.size} meanings, ${index.size} words, ${(gz.length / 1e6).toFixed(2)} MB`)
