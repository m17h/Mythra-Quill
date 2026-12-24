/**
 * Word writes bullets, check marks and Greek letters in its symbol fonts as private-use characters
 * (U+F0B7 in "Symbol" is a bullet). Other programs and Macs show those as boxes, so the importers
 * turn them into the Unicode characters they stand for. A character without a match is kept as it is.
 */
import type { Mark, Node } from 'prosemirror-model'
import type { NumberingDef } from '../model/numbering'

const SYMBOL_20 = ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼'
const SYMBOL_A0 = '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪ 〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭'
const WINGDINGS: Record<number, string> = {
  0x20: ' ', 0x22: '✂', 0x23: '✁', 0x28: '☎', 0x29: '✆', 0x2a: '✉', 0x36: '⏳', 0x3e: '✇', 0x3f: '✍', 0x41: '✌', 0x45: '☜', 0x46: '☞', 0x47: '☝', 0x48: '☟',
  0x4a: '☺', 0x4c: '☹', 0x51: '✈', 0x52: '☼', 0x54: '❄', 0x56: '✞', 0x58: '✠', 0x59: '✡', 0x5a: '☪', 0x5b: '☯', 0x5d: '☸',
  0x6c: '●', 0x6d: '❍', 0x6e: '■', 0x6f: '□', 0x70: '◻', 0x71: '❑', 0x72: '❒', 0x73: '⬧', 0x74: '⧫', 0x75: '◆', 0x76: '❖', 0x77: '⬥', 0x78: '⌧', 0x7a: '⌘',
  0x80: '⓪', 0x8b: '⓿', 0x9e: '·', 0x9f: '•', 0xa0: '▪', 0xa1: '○', 0xa4: '◉', 0xa5: '◎', 0xa7: '▪', 0xa8: '◻', 0xaa: '✦', 0xab: '★', 0xac: '✶', 0xad: '✴', 0xae: '✹', 0xaf: '✵',
  0xb2: '⟡', 0xb5: '✪', 0xb6: '✰', 0xd5: '⌫', 0xd6: '⌦', 0xd8: '➢', 0xdc: '➲', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓', 0xe3: '↖', 0xe4: '↗', 0xe5: '↙', 0xe6: '↘', 0xe8: '➔',
  0xef: '⇦', 0xf0: '⇨', 0xf1: '⇧', 0xf2: '⇩', 0xf3: '⬄', 0xf4: '⇳', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑'
}
for (let i = 0; i < 12; i++) WINGDINGS[0x5e + i] = String.fromCodePoint(0x2648 + i) // zodiac
for (let i = 0; i < 10; i++) { WINGDINGS[0x81 + i] = String.fromCodePoint(0x2460 + i); WINGDINGS[0x8c + i] = String.fromCodePoint(0x2776 + i) }
const WINGDINGS_2: Record<number, string> = { 0x20: ' ', 0x4f: '✗', 0x50: '✓', 0x51: '☒', 0x52: '☑', 0x53: '☒', 0x54: '☒', 0x97: '●', 0x98: '•', 0xa2: '■', 0xa3: '□' }

const tableFor = (font: string): ((code: number) => string | undefined) | null =>
  /^symbol$/i.test(font) ? code => code >= 0xa0 ? [...SYMBOL_A0][code - 0xa0]?.trim() || undefined : [...SYMBOL_20][code - 0x20]
    : /^wingdings$/i.test(font) ? code => WINGDINGS[code]
      : /^wingdings 2$/i.test(font) ? code => WINGDINGS_2[code] : null

/** The Unicode text for characters set in a symbol font, or null when one of them has no match. */
export function symbolText(text: string, font: string | undefined | null): string | null {
  const table = font ? tableFor(font.trim()) : null
  if (!table) return null
  let out = ''
  for (const c of text) {
    const code = c.codePointAt(0)!
    const slot = code >= 0xf020 && code <= 0xf0ff ? code - 0xf000 : code >= 0x20 && code <= 0xff ? code : -1
    const match = slot < 0 ? c : table(slot)
    if (!match) return null
    out += match
  }
  return out
}

const PRIVATE = /[\uf020-\uf0ff]/

/** Bullets of imported lists, in place. */
export function unicodeBullets(defs: readonly NumberingDef[] | null | undefined): void {
  for (const def of defs ?? []) for (const level of def.levels) {
    if (level.format !== 'bullet') continue
    const text = symbolText(level.text, level.font)
    if (text !== null) { level.text = text; delete level.font }
    else if (level.text === '\uf0b7') { level.text = '•'; delete level.font }
  }
}

/** Text runs of an imported document: symbol-font characters become Unicode and lose the symbol font. */
export function unicodeSymbols(node: Node): Node {
  if (node.isText) {
    if (!PRIVATE.test(node.text!)) return node
    const font = node.marks.find((m: Mark) => m.type.name === 'font_family')
    const text = symbolText(node.text!, font?.attrs.name as string | undefined)
    return text === null ? node : node.type.schema.text(text, node.marks.filter(m => m !== font))
  }
  let changed = false
  const children: Node[] = []
  node.forEach(child => { const next = unicodeSymbols(child); if (next !== child) changed = true; children.push(next) })
  return changed ? node.type.create(node.attrs, children, node.marks) : node
}
