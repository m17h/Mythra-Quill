/** word/theme/theme1.xml and theme references (w:themeColor, w:asciiTheme) in WordprocessingML parts. */
import { all, child, esc, tag, xml, type X } from './xml'
import type { DocTheme } from '../../model/schema'
import { DEFAULT_THEME, DML_SLOT, isHex, lumColor, shadeColor, themeColorRefs, THEME_SLOTS, tintColor, WML_SLOT, type ThemeSlot } from '../../model/themes'

export const THEME_TYPE = 'application/vnd.openxmlformats-officedocument.theme+xml'
const hex = (c: string) => c.replace('#', '').toUpperCase()
export function themeXml(t: DocTheme): string {
  const scheme = THEME_SLOTS.map(s => tag('a:' + DML_SLOT[s], {}, s === 'dark1' && t.colors.dark1 === '#000000' ? tag('a:sysClr', { val: 'windowText', lastClr: '000000' }) : s === 'light1' && t.colors.light1 === '#ffffff' ? tag('a:sysClr', { val: 'window', lastClr: 'FFFFFF' }) : tag('a:srgbClr', { val: hex(t.colors[s]) })))
  // a:clrScheme requires dk1 lt1 dk2 lt2 accent1-6 hlink folHlink, which is THEME_SLOTS order.
  const font = (name: string) => tag('a:latin', { typeface: name }) + tag('a:ea', { typeface: '' }) + tag('a:cs', { typeface: '' })
  const ph = (body = '') => tag('a:solidFill', {}, tag('a:schemeClr', { val: 'phClr' }, body)), line = (w: number) => tag('a:ln', { w, cap: 'flat', cmpd: 'sng', algn: 'ctr' }, ph() + tag('a:prstDash', { val: 'solid' }) + tag('a:miter', { lim: 800000 }))
  const format = tag('a:fmtScheme', { name: 'Office' }, tag('a:fillStyleLst', {}, ph().repeat(3)) + tag('a:lnStyleLst', {}, line(12700) + line(19050) + line(25400)) + tag('a:effectStyleLst', {}, tag('a:effectStyle', {}, tag('a:effectLst')).repeat(3)) + tag('a:bgFillStyleLst', {}, ph().repeat(3)))
  return xml(tag('a:theme', { 'xmlns:a': 'http://schemas.openxmlformats.org/drawingml/2006/main', name: t.name === 'Office' ? 'Office Theme' : t.name }, tag('a:themeElements', {}, tag('a:clrScheme', { name: t.name }, scheme.join('')) + tag('a:fontScheme', { name: t.name }, tag('a:majorFont', {}, font(t.fonts.heading)) + tag('a:minorFont', {}, font(t.fonts.body))) + format) + tag('a:objectDefaults') + tag('a:extraClrSchemeLst')))
}
/** Theme data of a file, or null when it has none (or is exactly the default theme). */
export function readTheme(tree?: X): DocTheme | null {
  const scheme = all(tree, 'clrScheme')[0]; if (!scheme) return null
  const colors = { ...DEFAULT_THEME.colors }
  for (const slot of THEME_SLOTS) { const c = child(scheme, DML_SLOT[slot])?.children[0], v = c?.name === 'sysClr' ? c.attrs.lastClr ?? (c.attrs.val === 'window' ? 'ffffff' : '000000') : c?.attrs.val; if (isHex('#' + v)) colors[slot] = '#' + v!.toLowerCase() }
  const face = (name: string) => child(child(all(tree, 'fontScheme')[0], name), 'latin')?.attrs.typeface
  const raw = scheme.attrs.name || all(tree, 'theme')[0]?.attrs.name || 'Custom', theme: DocTheme = { name: raw.slice(0, 100), colors, fonts: { heading: face('majorFont') || DEFAULT_THEME.fonts.heading, body: face('minorFont') || DEFAULT_THEME.fonts.body } }
  return THEME_SLOTS.every(s => colors[s] === DEFAULT_THEME.colors[s]) && theme.fonts.heading === DEFAULT_THEME.fonts.heading && theme.fonts.body === DEFAULT_THEME.fonts.body ? null : theme
}

const WML_KEYS = new Map<string, ThemeSlot>([...THEME_SLOTS.map(s => [WML_SLOT[s], s] as [string, ThemeSlot]), ...THEME_SLOTS.map(s => [s, s] as [string, ThemeSlot])])
const MAP_KEYS: Record<string, string> = { text1: 't1', text2: 't2', background1: 'bg1', background2: 'bg2' }
const CLR_MAP: Record<string, ThemeSlot> = { light1: 'light1', dark1: 'dark1', light2: 'light2', dark2: 'dark2' }
/** Resolve w:themeColor with its tint/shade byte to rrggbb. `mapping` = settings' w:clrSchemeMapping attributes. */
export function wmlThemeColor(theme: DocTheme, mapping: Record<string, string> | undefined, key?: string, tint?: string, shade?: string): string | undefined {
  if (!key) return undefined
  const mapped = mapping?.[MAP_KEYS[key] ?? ''], slot = (mapped && (CLR_MAP[mapped] ?? (mapped in theme.colors ? mapped as ThemeSlot : undefined))) || WML_KEYS.get(key)
  if (!slot) return undefined
  let c = theme.colors[slot]
  if (tint && /^[\da-f]{1,2}$/i.test(tint)) c = tintColor(c, parseInt(tint, 16) / 255)
  if (shade && /^[\da-f]{1,2}$/i.test(shade)) c = shadeColor(c, parseInt(shade, 16) / 255)
  return c.slice(1)
}

const EDGE = 'top|left|bottom|right|insideH|insideV|between|bar'
/** Add theme references next to the concrete values of a WordprocessingML part, so Word's own theme menu recolours it. */
export function withThemeRefs(source: string, t: DocTheme): string {
  const refs = themeColorRefs(t.colors)
  const attrs = (c: string, prefix: string) => {
    const ref = refs.get('#' + c.toLowerCase()); if (!ref) return ''
    const byte = ref.variant.byte.toString(16).toUpperCase().padStart(2, '0'), kind = ref.variant.kind
    return ` w:${prefix}${prefix === 'theme' ? 'Color' : ''}="${WML_SLOT[ref.slot]}"${kind === 'base' ? '' : ` w:${prefix}${kind === 'tint' ? 'Tint' : 'Shade'}="${byte}"`}`
  }
  const same = t.fonts.heading === t.fonts.body, major = esc(t.fonts.heading), minor = esc(t.fonts.body)
  const fonts = (s: string, heading: boolean) => s.replace(/<w:rFonts w:ascii="([^"]*)"/g, (m, name: string) => {
    const role = same ? name === minor ? heading ? 'major' : 'minor' : '' : name === major ? 'major' : name === minor ? 'minor' : ''
    return role ? `${m} w:asciiTheme="${role}HAnsi" w:hAnsiTheme="${role}HAnsi"` : m
  })
  let out = source
    .replace(/<w:color w:val="([\dA-Fa-f]{6})"/g, (m, c: string) => m + attrs(c, 'theme'))
    .replace(/<w:shd\b[^>]*?w:fill="([\dA-Fa-f]{6})"/g, (m, c: string) => m + attrs(c, 'themeFill'))
    .replace(new RegExp(`<w:(?:${EDGE})\\b[^>]*?w:color="([\\dA-Fa-f]{6})"`, 'g'), (m, c: string) => m + attrs(c, 'theme'))
  out = same ? out.replace(/<w:style\b[\s\S]*?<\/w:style>|<w:docDefaults>[\s\S]*?<\/w:docDefaults>/g, s => fonts(s, /w:styleId="(Heading[12]|Title|TOCHeading)"/.test(s.slice(0, 200)))) : out
  return same && /<w:styles\b/.test(source.slice(0, 200)) ? out : fonts(out, false)
}

/** Resolves DrawingML colours (a:srgbClr, a:schemeClr, a:sysClr, a:prstClr) with their modifiers. */
export type ColorReader = (container: X | undefined) => { hex: string; alpha: number } | undefined
const PRESET: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', orange: '#ffa500', purple: '#800080', dkGray: '#a9a9a9', ltGray: '#d3d3d3' }
export function colorReader(t: DocTheme): ColorReader {
  const slots: Record<string, ThemeSlot> = { tx1: 'dark1', bg1: 'light1', tx2: 'dark2', bg2: 'light2', phClr: 'accent1', ...Object.fromEntries(THEME_SLOTS.map(s => [DML_SLOT[s], s])) }
  return container => {
    const c = container && (/Clr$/.test(container.name) ? container : container.children.find(x => /Clr$/.test(x.name))); if (!c) return undefined
    let out = c.name === 'srgbClr' ? '#' + c.attrs.val : c.name === 'sysClr' ? '#' + (c.attrs.lastClr ?? (c.attrs.val === 'window' ? 'ffffff' : '000000')) : c.name === 'schemeClr' ? t.colors[slots[c.attrs.val] ?? 'accent1'] : c.name === 'prstClr' ? PRESET[c.attrs.val] ?? '#808080' : ''
    if (!isHex(out)) return undefined
    let alpha = 1, mod = 1, off = 0
    for (const m of c.children) {
      const v = Number(m.attrs.val) / 100000; if (!Number.isFinite(v)) continue
      if (m.name === 'alpha') alpha = Math.min(1, Math.max(0, v)); else if (m.name === 'lumMod') mod = v; else if (m.name === 'lumOff') off = v
      else if (m.name === 'tint') out = tintColor(out, v); else if (m.name === 'shade') out = shadeColor(out, v)
    }
    if (mod !== 1 || off) out = lumColor(out, mod, off)
    return { hex: out.toLowerCase(), alpha }
  }
}
