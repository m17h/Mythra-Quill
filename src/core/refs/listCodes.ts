/** Generated lists (toc nodes) as Word field codes: TOC, TOC \c, INDEX, BIBLIOGRAPHY. */
import type { IndexOptions } from './indexEntries'

export type ListKind = 'toc' | 'figures' | 'index' | 'bibliography'
export interface TocOptions {
  /** First heading level (\o "2-4"). */
  from?: number
  /** Extra styles and the level they appear at (\t). */
  styleLevels?: Record<string, number>
  /** Paragraphs with an outline level count too (\u). Default true. */
  outline?: boolean
  /** Built-in heading styles count (\o). Default true. */
  headings?: boolean
  /** Built-in look last applied. */
  look?: string
}
export interface FiguresOptions { label: string; /** Leave "Figure 1" out (\a). */ captionOnly?: boolean }
export type ListOptions = TocOptions & Partial<FiguresOptions> & IndexOptions
export interface ListAttrs { kind: ListKind; options: ListOptions | null; levels: number; hyperlinks: boolean; showPageNumbers: boolean; leader: string }
export const optionsOf = (attrs: { options?: unknown }): ListOptions => (attrs.options && typeof attrs.options === 'object' ? attrs.options : {}) as ListOptions

/** SEQ identifiers cannot hold spaces; Word writes them as underscores. */
export const sequenceName = (label: string): string => label.trim().replace(/\s+/g, '_')
export const labelOfSequence = (name: string): string => name.replace(/_/g, ' ')

export function listCode(a: ListAttrs, styleName: (id: string) => string = id => id): string {
  const o = optionsOf(a), q = (s: string) => `"${s.replace(/"/g, '')}"`
  if (a.kind === 'bibliography') return 'BIBLIOGRAPHY'
  if (a.kind === 'index') return `INDEX${o.rightAlign && !o.runIn ? ' \\e "\t"' : ''}${o.runIn ? ' \\r' : ''}${o.headings ? ' \\h "A"' : ''} \\c "${o.columns ?? 1}"${o.type ? ` \\f ${q(o.type)}` : ''} \\z "1033"`
  if (a.kind === 'figures') return `TOC${a.hyperlinks ? ' \\h' : ''} \\z${a.showPageNumbers ? '' : ' \\n'} ${o.captionOnly ? '\\a' : '\\c'} ${q(sequenceName(o.label ?? 'Figure'))}`
  const styles = Object.entries(o.styleLevels ?? {}).filter(([, l]) => l >= 1 && l <= 9)
  return `TOC${o.headings === false ? '' : ` \\o "${o.from ?? 1}-${a.levels}"`}${a.hyperlinks ? ' \\h' : ''} \\z${styles.length ? ` \\t ${q(styles.map(([id, l]) => `${styleName(id)},${l}`).join(','))}` : ''}${a.showPageNumbers ? '' : ' \\n'}${o.outline === false ? '' : ' \\u'}`
}

export function parseListCode(instruction: string, styleId: (name: string) => string | undefined = n => n): (Pick<ListAttrs, 'kind' | 'options' | 'levels' | 'hyperlinks' | 'showPageNumbers'>) | null {
  const type = /^\s*([A-Za-z]+)/.exec(instruction)?.[1].toUpperCase(), sw = new Map<string, string>()
  const re = /\\([a-zA-Z])(?:\s*(?:"([^"]*)"|([^\s"\\]+)))?/g
  for (let m = re.exec(instruction); m; m = re.exec(instruction)) sw.set(m[1].toLowerCase(), m[2] ?? m[3] ?? '')
  const range = (v: string | undefined): [number, number] | null => { const m = /(\d)\s*-\s*(\d)/.exec(v ?? ''); return m ? [Number(m[1]), Number(m[2])] : null }
  if (type === 'BIBLIOGRAPHY') return { kind: 'bibliography', options: null, levels: 1, hyperlinks: true, showPageNumbers: false }
  if (type === 'INDEX') return { kind: 'index', levels: 9, hyperlinks: false, showPageNumbers: true, options: { columns: Math.max(1, Math.min(4, Number(sw.get('c') ?? 1) || 1)), ...(sw.has('r') ? { runIn: true } : {}), ...(/\t/.test(sw.get('e') ?? '') ? { rightAlign: true } : {}), ...(/[A-Za-z]/.test(sw.get('h') ?? '') ? { headings: true } : {}), ...(sw.get('f') ? { type: sw.get('f') } : {}) } }
  if (type !== 'TOC') return null
  const shared = { hyperlinks: sw.has('h'), showPageNumbers: !sw.has('n') }
  const label = sw.get('c') || sw.get('a')
  if (label) return { kind: 'figures', levels: 1, ...shared, options: { label: labelOfSequence(label), ...(sw.get('c') ? {} : { captionOnly: true }) } }
  const options: ListOptions = {}, o = sw.has('o') ? range(sw.get('o')) ?? [1, 9] : null
  if (sw.has('o')) { if (o![0] > 1) options.from = o![0] } else options.headings = false
  const styleLevels: Record<string, number> = {}
  // Word uses the list separator of the author's locale, so both , and ; occur.
  const parts = (sw.get('t') ?? '').split(/[,;]/).map(s => s.trim())
  for (let i = 0; i + 1 < parts.length; i += 2) { const level = Number(parts[i + 1]), id = styleId(parts[i]); if (id && level >= 1 && level <= 9) styleLevels[id] = level }
  if (Object.keys(styleLevels).length) options.styleLevels = styleLevels
  if (!sw.has('u') && (sw.has('o') || Object.keys(styleLevels).length)) options.outline = false
  // Neither \o, \t nor \u: Word's bare TOC uses the heading styles.
  if (options.headings === false && options.outline !== false && !sw.has('u')) delete options.headings
  return { kind: 'toc', levels: o?.[1] ?? Math.max(3, ...Object.values(styleLevels)), ...shared, options: Object.keys(options).length ? options : null }
}
