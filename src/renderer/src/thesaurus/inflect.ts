/** English inflection for the thesaurus: find the base form of a word, and put synonyms in the same form. */
export type PartOfSpeech = 'n' | 'v' | 'a' | 'r'
export type Form = 'base' | 'plural' | 'third' | 'past' | 'participle' | 'ing' | 'comparative' | 'superlative'
export interface BaseForm { lemma: string; pos: PartOfSpeech | null; form: Form }

/** base past participle (participle left out when it equals the past). */
const VERBS = `arise arose arisen|awake awoke awoken|be was been|bear bore borne|beat beat beaten|become became become|begin began begun|bend bent|bet bet|bid bid|bind bound|bite bit bitten|bleed bled|blow blew blown|break broke broken|breed bred|bring brought|build built|burst burst|buy bought|cast cast|catch caught|choose chose chosen|cling clung|come came come|cost cost|creep crept|cut cut|deal dealt|dig dug|do did done|draw drew drawn|drink drank drunk|drive drove driven|eat ate eaten|fall fell fallen|feed fed|feel felt|fight fought|find found|flee fled|fling flung|fly flew flown|forbid forbade forbidden|forecast forecast|foresee foresaw foreseen|forget forgot forgotten|forgive forgave forgiven|freeze froze frozen|get got|give gave given|go went gone|grind ground|grow grew grown|hang hung|have had|hear heard|hide hid hidden|hit hit|hold held|hurt hurt|keep kept|know knew known|lay laid|lead led|leave left|lend lent|let let|lie lay lain|light lit|lose lost|make made|mean meant|meet met|mistake mistook mistaken|overcome overcame overcome|overtake overtook overtaken|partake partook partaken|pay paid|prove proved proven|put put|quit quit|read read|rend rent|rid rid|ride rode ridden|ring rang rung|rise rose risen|run ran run|say said|see saw seen|seek sought|sell sold|send sent|set set|sew sewed sewn|shake shook shaken|shed shed|shine shone|shoot shot|show showed shown|shrink shrank shrunk|shut shut|sing sang sung|sink sank sunk|sit sat|slay slew slain|sleep slept|slide slid|sling slung|slit slit|sow sowed sown|speak spoke spoken|speed sped|spend spent|spin spun|split split|spread spread|spring sprang sprung|stand stood|steal stole stolen|stick stuck|sting stung|strew strewed strewn|stride strode stridden|strike struck|string strung|strive strove striven|swear swore sworn|sweep swept|swell swelled swollen|swim swam swum|swing swung|take took taken|teach taught|tear tore torn|tell told|think thought|throw threw thrown|thrust thrust|tread trod trodden|undergo underwent undergone|understand understood|undertake undertook undertaken|upset upset|wake woke woken|wear wore worn|weave wove woven|weep wept|win won|wind wound|withdraw withdrew withdrawn|withhold withheld|withstand withstood|wring wrung|write wrote written`
const NOUNS = `man men|woman women|child children|person people|foot feet|tooth teeth|goose geese|mouse mice|louse lice|ox oxen|life lives|wife wives|knife knives|leaf leaves|half halves|self selves|shelf shelves|wolf wolves|loaf loaves|calf calves|thief thieves|scarf scarves|elf elves|crisis crises|analysis analyses|basis bases|thesis theses|hypothesis hypotheses|diagnosis diagnoses|emphasis emphases|oasis oases|axis axes|parenthesis parentheses|synopsis synopses|criterion criteria|phenomenon phenomena|datum data|medium media|bacterium bacteria|curriculum curricula|memorandum memoranda|stimulus stimuli|nucleus nuclei|radius radii|fungus fungi|cactus cacti|alumnus alumni|index indices|appendix appendices|matrix matrices|vertex vertices|hero heroes|potato potatoes|tomato tomatoes|echo echoes|veto vetoes|torpedo torpedoes|sheep sheep|fish fish|deer deer|species species|series series|aircraft aircraft|offspring offspring`
const COMPARED = `good better best|well better best|bad worse worst|badly worse worst|far farther farthest|little less least|many more most|much more most`
const verbs = new Map(VERBS.split('|').map(l => { const [b, past, part = past] = l.split(' '); return [b, { past, part }] }))
const nouns = new Map(NOUNS.split('|').map(l => l.split(' ') as [string, string]))
const compared = new Map(COMPARED.split('|').map(l => { const [b, more, most] = l.split(' '); return [b, { more, most }] }))

const VOWEL = /[aeiou]/, CVC = /^(?:[^aeiou]*|.*[^aeiou])[aeiou][bdgklmnprtvz]$/
/** Verbs of two or more syllables that still double their last letter ("admitted"). */
const DOUBLES = /(?:mit|fer|cur|pel|bel|gin|get|bet|set|cat|quip|tol|trol|stal|bid|lap|wrap|gram|run|put|cut|hit|quit|swim|upset|abet|debar|deter|inter|occur|allot|equip|omit)$/
const doubles = (w: string): boolean => CVC.test(w) && !/[aeiou]{2}.$/.test(w) && ((w.match(/[aeiouy]+/g)?.length ?? 0) === 1 || DOUBLES.test(w) && !/(offer|suffer|differ|benefit|profit|limit|visit|edit|credit|exit|target|budget|market|carpet|blanket|pocket|ticket|rocket|bracket)$/.test(w))
const addS = (w: string): string => /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/.test(w) ? `${w}es` : `${w}s`
const addEd = (w: string): string => w.endsWith('e') ? `${w}d` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ied` : doubles(w) ? `${w}${w.at(-1)}ed` : `${w}ed`
const addIng = (w: string): string => /ie$/.test(w) ? `${w.slice(0, -2)}ying` : /[^eoy]e$/.test(w) && w !== 'be' ? `${w.slice(0, -1)}ing` : doubles(w) ? `${w}${w.at(-1)}ing` : `${w}ing`
const compare = (w: string, end: 'er' | 'est'): string => {
  const syllables = w.match(/[aeiouy]+/g)?.length ?? 1, short = syllables - (/[^aeiouy]e$/.test(w) ? 1 : 0) <= 1
  if (!short && !/([^aeiou]y|[^l]le|ow)$/.test(w) || /(ed|ing|ful|less|ous|ly|al|ic)$/.test(w)) return `${end === 'er' ? 'more' : 'most'} ${w}`
  return w.endsWith('e') ? w + end.slice(1) : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}i${end}` : doubles(w) ? `${w}${w.at(-1)}${end}` : w + end
}

/** Put a dictionary word in another form. In phrases a verb changes its first word and a noun its last. */
export function inflect(lemma: string, form: Form): string {
  if (form === 'base') return lemma
  const words = lemma.split(' ')
  const change = (i: number, f: (w: string) => string): string => words.map((w, k) => k === i ? f(w) : w).join(' ')
  switch (form) {
    case 'plural': { const at = words.findIndex((w, i) => i > 0 && /^(of|in|on|to|for|at|with)$/.test(w)) - 1; return change(at >= 0 ? at : words.length - 1, w => nouns.get(w) ?? (/(?:wo|sales|police|fire|crafts|chair|gentle|work|business|states)man$/.test(w) ? `${w.slice(0, -2)}en` : addS(w))) }
    case 'third': return change(0, w => ({ be: 'is', have: 'has', do: 'does', go: 'goes' })[w] ?? addS(w))
    case 'past': return change(0, w => verbs.get(w)?.past ?? addEd(w))
    case 'participle': return change(0, w => verbs.get(w)?.part ?? addEd(w))
    case 'ing': return change(0, addIng)
    default: {
      const irregular = compared.get(lemma)
      return irregular ? form === 'comparative' ? irregular.more : irregular.most : compare(lemma, form === 'comparative' ? 'er' : 'est')
    }
  }
}

/** Possible dictionary forms of a lower-case word, itself first. `known` says whether the thesaurus has a word. */
export function baseForms(word: string, known: (lemma: string, pos: PartOfSpeech) => boolean): BaseForm[] {
  const out: BaseForm[] = [{ lemma: word, pos: null, form: 'base' }]
  const add = (lemma: string, pos: PartOfSpeech, form: Form): void => { if (lemma !== word && known(lemma, pos) && inflect(lemma, form) === word && !out.some(o => o.lemma === lemma && o.pos === pos)) out.push({ lemma, pos, form }) }
  for (const [b, v] of verbs) { if (v.past === word) add(b, 'v', 'past'); if (v.part === word) add(b, 'v', 'participle') }
  if (/^(is|are|am|were)$/.test(word) && known('be', 'v')) out.push({ lemma: 'be', pos: 'v', form: word === 'is' ? 'third' : word === 'were' ? 'past' : 'base' })
  for (const [b, p] of nouns) if (p === word) add(b, 'n', 'plural')
  for (const [b, c] of compared) { if (c.more === word) add(b, /^(well|badly)$/.test(b) ? 'r' : 'a', 'comparative'); if (c.most === word) add(b, /^(well|badly)$/.test(b) ? 'r' : 'a', 'superlative') }
  const stems = (suffix: string): string[] => {
    if (!word.endsWith(suffix) || word.length - suffix.length < 2) return []
    const s = word.slice(0, -suffix.length)
    return [s, `${s}e`, ...(s.endsWith('i') ? [`${s.slice(0, -1)}y`] : []), ...(s.endsWith('y') ? [`${s.slice(0, -1)}ie`] : []), ...(s.at(-1) === s.at(-2) ? [s.slice(0, -1)] : [])].filter(x => VOWEL.test(x) || x.includes('y'))
  }
  for (const s of new Set([...stems('s'), ...stems('es')])) { add(s, 'v', 'third'); add(s, 'n', 'plural') }
  for (const s of stems('ed')) { add(s, 'v', 'past') }
  for (const s of stems('ing')) add(s, 'v', 'ing')
  for (const s of stems('er')) { add(s, 'a', 'comparative'); add(s, 'r', 'comparative') }
  for (const s of stems('est')) { add(s, 'a', 'superlative'); add(s, 'r', 'superlative') }
  return out
}

/** Give `replacement` the capitals of `original` ("Quick" -> "Fast", "QUICK" -> "FAST"). */
export function matchCase(original: string, replacement: string): string {
  if (original.length > 1 && original === original.toUpperCase() && original !== original.toLowerCase()) return replacement.toUpperCase()
  return /^\p{Lu}/u.test(original) ? replacement.replace(/^\p{L}/u, c => c.toUpperCase()) : replacement
}
