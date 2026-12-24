/** Field codes with nested fields. The model writes a nested field as `{ MERGEFIELD City }` inside the outer code. */
import { esc, tag, txt, type X } from './xml'

const run = (body: string): string => tag('w:r', {}, body)
const char = (type: string): string => run(tag('w:fldChar', { 'w:fldCharType': type }))
/** Line breaks inside a code (address blocks have them) are w:cr, as Word writes them. */
const text = (s: string): string => s ? run(s.split('\n').map((line, i) => (i ? tag('w:cr') : '') + (line ? tag('w:instrText', { 'xml:space': 'preserve' }, esc(line)) : '')).join('')) : ''
export function instructionRuns(instruction: string): string {
  let out = '', plain = ''
  for (let i = 0; i < instruction.length; i++) {
    if (instruction[i] !== '{' || !/^\{\s*[A-Za-z=]/.test(instruction.slice(i))) { plain += instruction[i]; continue }
    let depth = 0, end = i
    for (; end < instruction.length; end++) { if (instruction[end] === '{') depth++; else if (instruction[end] === '}' && !--depth) break }
    if (end >= instruction.length) { plain += instruction[i]; continue }
    out += text(plain) + char('begin') + instructionRuns(` ${instruction.slice(i + 1, end).trim()} `) + char('separate') + char('end')
    plain = ''; i = end
  }
  return out + text(plain)
}
export const fieldXml = (instruction: string, result: string): string => char('begin') + instructionRuns(` ${instruction} `) + char('separate') + result + char('end')
/** Code of a w:fldSimple that sits inside another field's code. */
export const nestedSimple = (e: X): string => `{ ${(e.attrs.instr ?? txt(e)).trim()} }`
