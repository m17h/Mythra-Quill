/** Content controls (w:sdt) and legacy form fields in .docx, both ways. */
import type { Mark } from 'prosemirror-model'
import { DEFAULT_DATE_FORMAT, DEFAULT_PLACEHOLDERS, controlDate, controlText, isoDate, type ControlAttrs, type ControlItem } from '../../model/controls'
import { parseDate } from '../../mailmerge/format'
import { all, child, esc, kids, on, tag, txt, val, w, type X } from './xml'

// ----- writing -----
/** Placeholder texts go to the glossary part, where Word looks them up when a control is emptied again. */
export class ControlWriter {
  private ids = new Set<number>()
  private next = 1
  private placeholders = new Map<string, string>()
  private id(old: string | null): number {
    const n = Number(old)
    if (old && Number.isInteger(n) && Math.abs(n) < 2 ** 31 && n !== 0 && !this.ids.has(n)) { this.ids.add(n); return n }
    while (this.ids.has(this.next)) this.next++
    this.ids.add(this.next)
    return this.next
  }
  private placeholder(text: string): string {
    let name = this.placeholders.get(text)
    if (!name) this.placeholders.set(text, name = `QuillPlaceholder${this.placeholders.size + 1}`)
    return name
  }
  xml(attrs: object, props: string, deleted: boolean): string {
    const a = attrs as ControlAttrs, check = a.controlType === 'checkbox', value = controlText(attrs), empty = !check && !value
    const shown = empty ? a.placeholder || DEFAULT_PLACEHOLDERS[a.controlType] || ' ' : value
    const rPr = check ? props + tag('w:rFonts', { 'w:ascii': 'MS Gothic', 'w:eastAsia': 'MS Gothic', 'w:hAnsi': 'MS Gothic', 'w:hint': 'eastAsia' }) : props
    const text = (s: string) => s.split('\n').map((line, i) => (i ? tag('w:br') : '') + line.split('\t').map((part, j) => (j ? tag('w:tab') : '') + (part ? tag(deleted ? 'w:delText' : 'w:t', { 'xml:space': 'preserve' }, esc(part)) : '')).join('')).join('')
    const items = (a.items ?? []).map(i => tag('w:listItem', { 'w:displayText': i.text, 'w:value': i.value })).join('')
    const date = a.controlType === 'date' ? controlDate(a.value) : null
    const type = check ? tag('w14:checkbox', {}, tag('w14:checked', { 'w14:val': a.checked ? 1 : 0 }) + tag('w14:checkedState', { 'w14:val': '2612', 'w14:font': 'MS Gothic' }) + tag('w14:uncheckedState', { 'w14:val': '2610', 'w14:font': 'MS Gothic' }))
      : a.controlType === 'dropdown' ? tag('w:dropDownList', { 'w:lastValue': a.value || undefined }, items) : a.controlType === 'combo' ? tag('w:comboBox', { 'w:lastValue': a.value || undefined }, items)
        : a.controlType === 'date' ? tag('w:date', { 'w:fullDate': date ? isoDate(date) + 'T00:00:00Z' : undefined }, w('dateFormat', a.dateFormat || DEFAULT_DATE_FORMAT) + w('lid', 'en-US') + w('storeMappedDataAs', 'dateTime') + w('calendar', 'gregorian'))
          : tag('w:text', { 'w:multiLine': a.multiLine ? 1 : undefined })
    const lock = a.locked && a.contentLocked ? 'sdtContentLocked' : a.locked ? 'sdtLocked' : a.contentLocked ? 'contentLocked' : ''
    const pr = (props ? tag('w:rPr', {}, props) : '') + (a.title ? w('alias', a.title) : '') + (a.tag ? w('tag', a.tag) : '') + w('id', this.id(a.id)) + (lock ? w('lock', lock) : '')
      + (!check && a.placeholder ? tag('w:placeholder', {}, w('docPart', this.placeholder(a.placeholder))) : '') + (empty ? tag('w:showingPlcHdr') : '') + type
    const look = empty ? props.replace(/<w:color [^>]*\/>/, '') + w('color', '666666') : rPr
    return tag('w:sdt', {}, tag('w:sdtPr', {}, pr) + tag('w:sdtContent', {}, tag('w:r', {}, (look ? tag('w:rPr', {}, look) : '') + text(shown))))
  }
  /** Body of word/glossary/document.xml, or '' when no control has a placeholder. */
  glossary(): string {
    if (!this.placeholders.size) return ''
    return tag('w:docParts', {}, [...this.placeholders].map(([text, name], i) => tag('w:docPart', {}, tag('w:docPartPr', {}, w('name', name) + tag('w:category', {}, w('name', 'General') + w('gallery', 'placeholder')) + tag('w:types', {}, w('type', 'bbPlcHdr')) + tag('w:behaviors', {}, w('behavior', 'content')) + w('guid', `{4D515549-4C4C-4000-8000-${(i + 1).toString(16).toUpperCase().padStart(12, '0')}}`))
      + tag('w:docPartBody', {}, tag('w:p', {}, tag('w:r', {}, tag('w:rPr', {}, w('color', '666666')) + tag('w:t', { 'xml:space': 'preserve' }, esc(text))))))).join(''))
  }
}

// ----- reading -----
const SIMPLE = new Set(['p', 'pPr', 'r', 'rPr', 't', 'delText', 'tab', 'br', 'cr', 'noBreakHyphen', 'proofErr', 'bookmarkStart', 'bookmarkEnd', 'lastRenderedPageBreak', '#text'])
const simple = (x: X): boolean => x.children.every(c => SIMPLE.has(c.name) && (c.name === 'pPr' || c.name === 'rPr' || c.name === '#text' || simple(c)))
const typeOf = (pr: X | undefined): { type: ControlAttrs['controlType']; x: X } | null => {
  for (const [name, type] of [['text', 'text'], ['checkbox', 'checkbox'], ['dropDownList', 'dropdown'], ['comboBox', 'combo'], ['date', 'date']] as const) { const x = child(pr, name); if (x) return { type, x } }
  return null
}
const runs = (x: X): X[] => x.children.flatMap(c => c.name === 'r' ? [c] : c.name === 'p' ? runs(c) : [])
const runText = (r: X): string => r.children.map(c => c.name === 't' || c.name === 'delText' ? txt(c) : c.name === 'tab' ? '\t' : c.name === 'br' || c.name === 'cr' ? '\n' : c.name === 'noBreakHyphen' ? '\u2011' : '').join('')
const itemsOf = (x: X): ControlItem[] => {
  const out: ControlItem[] = []
  for (const i of kids(x, 'listItem')) { const value = i.attrs.value ?? '', text = i.attrs.displayText ?? value; if (value && text && !out.some(o => o.value === value)) out.push({ text, value }) } // "Choose an item." has no value
  return out
}
/** True for controls the model has; rich text, pictures, groups and building blocks keep their content instead. */
export const isFillable = (sdt: X): boolean => { const c = child(sdt, 'sdtContent'); return !!typeOf(child(sdt, 'sdtPr')) && !!c && simple(c) && kids(c, 'p').length <= 1 }
export interface ReadControl { attrs: ControlAttrs; rPr: X | undefined }
/** `placeholderText` looks a w:docPart name up in the glossary part. */
export function readControl(sdt: X, placeholderText: (name: string) => string | undefined): ReadControl | null {
  if (!isFillable(sdt)) return null
  const pr = child(sdt, 'sdtPr')!, { type, x } = typeOf(pr)!, rs = runs(child(sdt, 'sdtContent')!), text = rs.map(runText).join('')
  const showing = on(child(pr, 'showingPlcHdr')), lock = val(pr, 'lock') ?? ''
  const attrs: ControlAttrs = {
    id: val(pr, 'id') ?? null, controlType: type, title: val(pr, 'alias') ?? '', tag: val(pr, 'tag') ?? '', value: '', checked: false, items: [], dateFormat: null, multiLine: false,
    placeholder: type === 'checkbox' ? '' : (showing ? text.trim() : '') || placeholderText(val(child(pr, 'placeholder'), 'docPart') ?? '') || DEFAULT_PLACEHOLDERS[type],
    locked: lock === 'sdtLocked' || lock === 'sdtContentLocked', contentLocked: lock === 'contentLocked' || lock === 'sdtContentLocked'
  }
  if (type === 'checkbox') attrs.checked = on(child(x, 'checked'))
  else if (type === 'text') { attrs.multiLine = ['1', 'true', 'on'].includes(x.attrs.multiLine) || text.includes('\n') && !showing; if (!showing) attrs.value = text }
  else if (type === 'date') {
    attrs.dateFormat = val(x, 'dateFormat') ?? DEFAULT_DATE_FORMAT
    const full = /^\d{4}-\d\d-\d\d/.exec(x.attrs.fullDate ?? '')?.[0]
    if (!showing) { attrs.value = full && controlDate(full) ? full : (d => d ? isoDate(d) : text)(parseDate(text)); if (controlText(attrs) !== text && text && !parseDate(text)) attrs.value = text }
  } else { attrs.items = itemsOf(x); if (!showing) attrs.value = attrs.items.find(i => i.text === text)?.value ?? (type === 'combo' || text ? text : x.attrs.lastValue ?? '') }
  // A drop-down whose text is not on its list keeps the text as an extra item, so nothing is lost.
  if (type === 'dropdown' && attrs.value && !attrs.items.some(i => i.value === attrs.value)) attrs.items.push({ text: attrs.value, value: attrs.value })
  const rPr = child(showing ? pr : rs.find(r => runText(r)) ?? pr, 'rPr')
  // The check mark's symbol font belongs to the glyph, not to the control.
  return { attrs, rPr: rPr && { ...rPr, children: rPr.children.filter(c => !(type === 'checkbox' && c.name === 'rFonts') && !(c.name === 'rStyle' && c.attrs.val === 'PlaceholderText')) } }
}
/** Legacy form fields (FORMTEXT, FORMCHECKBOX, FORMDROPDOWN) as controls. Calculated text fields stay fields. */
export function readFormField(type: string, data: X | undefined, result: string): ControlAttrs | null {
  const base = { id: null, title: val(data, 'name') ?? '', tag: val(data, 'name') ?? '', placeholder: '', value: '', checked: false, items: [] as ControlItem[], dateFormat: null as string | null, multiLine: false, locked: false, contentLocked: !!child(data, 'enabled') && !on(child(data, 'enabled')) }
  if (type === 'FORMCHECKBOX') { const box = child(data, 'checkBox'), set = child(box, 'checked') ?? child(box, 'default'); return { ...base, controlType: 'checkbox', checked: on(set) } }
  if (type === 'FORMDROPDOWN') {
    const list = child(data, 'ddList'), items = kids(list, 'listEntry').map(e => e.attrs.val ?? '').filter((v, i, a) => v.trim() && a.indexOf(v) === i).map(v => ({ text: v, value: v }))
    const index = Number(val(list, 'result') ?? val(list, 'default') ?? 0)
    return { ...base, controlType: 'dropdown', items, placeholder: DEFAULT_PLACEHOLDERS.dropdown, value: kids(list, 'listEntry')[index]?.attrs.val?.trim() ? kids(list, 'listEntry')[index].attrs.val : '' }
  }
  if (type !== 'FORMTEXT') return null
  const input = child(data, 'textInput'), kind = val(input, 'type') ?? 'regular', text = /^[\u2002\s]*$/.test(result) ? '' : result
  if (['calculated', 'currentDate', 'currentTime'].includes(kind)) return null
  if (kind === 'date') { const d = parseDate(text); return { ...base, controlType: 'date', dateFormat: val(input, 'format') || DEFAULT_DATE_FORMAT, placeholder: DEFAULT_PLACEHOLDERS.date, value: d ? isoDate(d) : text } }
  return { ...base, controlType: 'text', value: text, multiLine: true, placeholder: DEFAULT_PLACEHOLDERS.text }
}
export const isFormField = (type: string): boolean => type === 'FORMTEXT' || type === 'FORMCHECKBOX' || type === 'FORMDROPDOWN'

const WRAPPERS = new Set(['sdt', 'customXml', 'smartTag'])
/** Direct children by name, looking through content controls and custom XML around rows and cells. */
export function unwrapped(x: X, name: string): X[] {
  return x.children.flatMap(c => {
    if (c.name === name) return [c]
    if (!WRAPPERS.has(c.name)) return []
    const found = unwrapped(c.name === 'sdt' ? child(c, 'sdtContent') ?? c : c, name)
    // A fillable control around one cell moves inside it, around the text of its only paragraph.
    if (c.name === 'sdt' && name === 'tc' && found.length === 1 && typeOf(child(c, 'sdtPr'))) {
      const paragraphs = kids(found[0], 'p')
      if (paragraphs.length === 1 && !kids(found[0], 'tbl').length) return [{ ...found[0], children: found[0].children.map(b => b === paragraphs[0] ? controlInParagraph(c, b) : b) }]
    }
    return found
  })
}
/** The paragraph with its runs wrapped in the control again: block and cell controls become inline ones. */
export const controlInParagraph = (sdt: X, p: X): X => ({ ...p, children: [...kids(p, 'pPr'), { name: 'sdt', attrs: {}, text: '', children: [...kids(sdt, 'sdtPr'), { name: 'sdtContent', attrs: {}, text: '', children: p.children.filter(c => c.name !== 'pPr') }] }] })
/** Blocks with block-level controls resolved: fillable ones move into their paragraph, the rest are replaced by their content. */
export function unwrapBlocks(children: X[]): X[] {
  return children.flatMap(c => {
    if (c.name !== 'sdt') return [c]
    const content = child(c, 'sdtContent'), p = kids(content, 'p')
    return !content ? [] : isFillable(c) && p.length === 1 ? [controlInParagraph(c, p[0])] : unwrapBlocks(content.children)
  })
}
/** Placeholder texts by name from word/glossary/document.xml. */
export const readPlaceholders = (glossary: X | undefined): Map<string, string> => new Map(all(glossary, 'docPart').filter(d => child(d, 'docPartPr')).map(d => [val(child(d, 'docPartPr'), 'name') ?? '', all(child(d, 'docPartBody'), 't').map(txt).join('')]))
/** Placeholder grey is not formatting of the control. */
export const withoutPlaceholderColor = (marks: Mark[]): Mark[] => marks.filter(m => !(m.type.name === 'text_color' && /^#?(666666|808080)$/i.test(String(m.attrs.color))))
