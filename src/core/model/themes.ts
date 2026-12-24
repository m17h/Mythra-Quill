/**
 * Document themes: colours + heading/body fonts (Word theme1.xml). Colours in the document are stored as
 * concrete #rrggbb values; a value belongs to the theme when it equals a theme colour or one of the tints
 * Word offers for it. That lets theme changes recolour existing content and lets .docx export write
 * w:themeColor references without a second colour representation in the model.
 */
import type { DocTheme } from './schema'

export type ThemeColors = DocTheme['colors']
export type ThemeSlot = keyof ThemeColors
export const THEME_SLOTS: ThemeSlot[] = ['dark1', 'light1', 'dark2', 'light2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hyperlink', 'followedHyperlink']
/** Column order of Word's colour picker. */
export const PALETTE_SLOTS: ThemeSlot[] = ['light1', 'dark1', 'light2', 'dark2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']
export const SLOT_LABELS: Record<ThemeSlot, string> = { dark1: 'Text 1', light1: 'Background 1', dark2: 'Text 2', light2: 'Background 2', accent1: 'Accent 1', accent2: 'Accent 2', accent3: 'Accent 3', accent4: 'Accent 4', accent5: 'Accent 5', accent6: 'Accent 6', hyperlink: 'Hyperlink', followedHyperlink: 'Followed Hyperlink' }
/** Slot names used by WordprocessingML (w:themeColor) and DrawingML (a:clrScheme / a:schemeClr). */
export const WML_SLOT: Record<ThemeSlot, string> = { dark1: 'text1', light1: 'background1', dark2: 'text2', light2: 'background2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hyperlink: 'hyperlink', followedHyperlink: 'followedHyperlink' }
export const DML_SLOT: Record<ThemeSlot, string> = { dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hyperlink: 'hlink', followedHyperlink: 'folHlink' }

const colors = (dark2: string, light2: string, accents: string, hyperlink: string, followedHyperlink: string): ThemeColors => {
  const a = accents.split(' ').map(c => '#' + c)
  return { dark1: '#000000', light1: '#ffffff', dark2: '#' + dark2, light2: '#' + light2, accent1: a[0], accent2: a[1], accent3: a[2], accent4: a[3], accent5: a[4], accent6: a[5], hyperlink: '#' + hyperlink, followedHyperlink: '#' + followedHyperlink }
}
const theme = (name: string, heading: string, body: string, c: ThemeColors): DocTheme => ({ name, colors: c, fonts: { heading, body } })

/** Built-in themes. The first one matches the default style sheet (and Word's current default).
 *  All twelve colours of a theme differ (links by a hair from an accent), because colours are matched by value. */
export const THEMES: DocTheme[] = [
  theme('Office', 'Aptos Display', 'Aptos', colors('0e2841', 'e8e8e8', '156082 e97132 196b24 0f9ed5 a02b93 4ea72e', '467886', '96607d')),
  theme('Office Classic', 'Calibri Light', 'Calibri', colors('44546a', 'e7e6e6', '4472c4 ed7d31 a5a5a5 ffc000 5b9bd5 70ad47', '0563c1', '954f72')),
  theme('Harbor', 'Georgia', 'Calibri', colors('12324a', 'e6eef2', '1f6f8b d9822b 2f9c95 c8553d 6c7f93 7ba05b', '1f6f8c', '6b5b95')),
  theme('Evergreen', 'Georgia', 'Georgia', colors('1e3a2f', 'eef2ea', '2f6b4f c9a227 8a9a5b b5651d 4f7c8a 7a5c61', '2f6b50', '7a5c62')),
  theme('Terracotta', 'Palatino Linotype', 'Palatino Linotype', colors('4a2c20', 'f6ede4', 'b5532d 3e6c74 d98e4a 7c8c5a 9a3b3b c7a252', 'a3481f', '7a5548')),
  theme('Plum', 'Century Gothic', 'Century Gothic', colors('34204a', 'f1ecf5', '6b3fa0 b0418c 3d8da8 e07a5f 7f86c9 5c9e76', '6b3fa1', '8c5a86')),
  theme('Graphite', 'Arial', 'Arial', colors('2b2f36', 'ecedef', '3f4854 c05746 6e7b8b 4c8577 9aa5b1 d1a054', '2f5d8a', '6b5876')),
  theme('Nordic', 'Segoe UI Semibold', 'Segoe UI', colors('22384f', 'e9eff5', '3b6ea5 e0a458 5fa8d3 c8553d 7fb7a3 62718a', '2f6fb0', '75628f')),
  theme('Scholar', 'Garamond', 'Garamond', colors('3b1f24', 'f3eee7', '7b2d3a 2e4a62 a67c37 5b7553 8c6a5d 4b4e6d', '2e4a63', '7b5570')),
  theme('Festival', 'Trebuchet MS', 'Trebuchet MS', colors('1d2d5c', 'f3f1fa', '2d5fd2 e0407b f28f3b 2fa084 8e44ad f2c14e', '2d5fd3', '8e44ae')),
  theme('Studio', 'Gill Sans MT', 'Gill Sans MT', colors('26343c', 'eef1ee', '0f766e f97354 334e68 e3b23c 7c9885 a4508b', '0f766f', '86608e'))
]
export const DEFAULT_THEME = THEMES[0]
/** Font pairs offered in the Theme Fonts menu besides the themes' own. */
export const FONT_PAIRS: { name: string; heading: string; body: string }[] = [
  ...THEMES.map(t => ({ name: t.name, ...t.fonts })),
  { name: 'Times New Roman – Arial', heading: 'Arial', body: 'Times New Roman' },
  { name: 'Verdana – Georgia', heading: 'Verdana', body: 'Georgia' },
  { name: 'Cambria – Calibri', heading: 'Cambria', body: 'Calibri' }
].filter((p, i, list) => list.findIndex(o => o.heading === p.heading && o.body === p.body) === i)

/** The theme of a document (settings.theme, or the default Office theme). */
export function themeOf(settings: { theme?: DocTheme | null } | null | undefined): DocTheme { return settings?.theme ?? DEFAULT_THEME }
export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)

// ----- colour math (Word tints/shades work on HSL lightness) -----
export function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  if (!d) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}
export function hslToHex(h: number, s: number, l: number, round: (v: number) => number = Math.round): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return '#' + [r, g, b].map(v => round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, '0')).join('')
}
/** DrawingML lumMod/lumOff (fractions). */
export function lumColor(hex: string, mod: number, off = 0): string { const [h, s, l] = hexToHsl(hex); return hslToHex(h, s, Math.min(1, Math.max(0, l * mod + off))) }
// Word cuts tints and shades down to whole values (accent 1 #156082 "Darker 25%" is #0F4761); DrawingML rounds.
const wordColor = (hex: string, mod: number, off: number): string => { const [h, s, l] = hexToHsl(hex); return hslToHex(h, s, Math.min(1, l * mod + off), v => Math.floor(v + 1e-4)) }
/** Word w:themeTint: 0 = white, 1 = unchanged. */
export const tintColor = (hex: string, t: number): string => wordColor(hex, t, 1 - t)
/** Word w:themeShade: 0 = black, 1 = unchanged. */
export const shadeColor = (hex: string, s: number): string => wordColor(hex, s, 0)
/** Linear mix of two colours (0 = a, 1 = b). */
export function mixColor(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}
/** Relative luminance, for choosing readable text colours. */
export function luminance(hex: string): number {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * f(n >> 16 & 255) + 0.7152 * f(n >> 8 & 255) + 0.0722 * f(n & 255)
}
export const readableOn = (hex: string): string => isHex(hex) && luminance(hex) > 0.36 ? '#000000' : '#ffffff'

/** One of Word's variants of a theme colour: a tint or shade byte (as written in w:themeTint/w:themeShade). */
export interface ColorVariant { kind: 'base' | 'tint' | 'shade'; byte: number; label: string }
const v = (kind: 'tint' | 'shade', byte: number, label: string): ColorVariant => ({ kind, byte, label })
const BASE: ColorVariant = { kind: 'base', byte: 255, label: '' }
const NORMAL_VARIANTS = [v('tint', 0x33, 'Lighter 80%'), v('tint', 0x66, 'Lighter 60%'), v('tint', 0x99, 'Lighter 40%'), v('shade', 0xbf, 'Darker 25%'), v('shade', 0x80, 'Darker 50%')]
const BLACK_VARIANTS = [v('tint', 0x80, 'Lighter 50%'), v('tint', 0xa6, 'Lighter 35%'), v('tint', 0xbf, 'Lighter 25%'), v('tint', 0xd9, 'Lighter 15%'), v('tint', 0xf2, 'Lighter 5%')]
const WHITE_VARIANTS = [v('shade', 0xf2, 'Darker 5%'), v('shade', 0xd9, 'Darker 15%'), v('shade', 0xbf, 'Darker 25%'), v('shade', 0xa6, 'Darker 35%'), v('shade', 0x80, 'Darker 50%')]
const LIGHT_VARIANTS = [v('shade', 0xe6, 'Darker 10%'), v('shade', 0xbf, 'Darker 25%'), v('shade', 0x80, 'Darker 50%'), v('shade', 0x40, 'Darker 75%'), v('shade', 0x1a, 'Darker 90%')]
const DARK_VARIANTS = [v('tint', 0x1a, 'Lighter 90%'), v('tint', 0x33, 'Lighter 80%'), v('tint', 0x80, 'Lighter 50%'), v('tint', 0xbf, 'Lighter 25%'), v('tint', 0xe6, 'Lighter 10%')]
/** The five tints/shades Word offers under a theme colour, by its lightness. */
export function colorVariants(hex: string): ColorVariant[] {
  const l = hexToHsl(hex)[2]
  return l === 0 ? BLACK_VARIANTS : l === 1 ? WHITE_VARIANTS : l > 0.8 ? LIGHT_VARIANTS : l < 0.2 ? DARK_VARIANTS : NORMAL_VARIANTS
}
export function applyVariant(hex: string, x: ColorVariant): string { return x.kind === 'base' ? hex.toLowerCase() : x.kind === 'tint' ? tintColor(hex, x.byte / 255) : shadeColor(hex, x.byte / 255) }

export interface ThemeColorRef { slot: ThemeSlot; variant: ColorVariant }
const refCache = new WeakMap<ThemeColors, Map<string, ThemeColorRef>>()
/** Every theme-derived colour value of a theme -> its slot and tint. Base colours win over tints; earlier slots win. */
export function themeColorRefs(c: ThemeColors): Map<string, ThemeColorRef> {
  let map = refCache.get(c)
  if (map) return map
  map = new Map()
  const add = (hex: string, ref: ThemeColorRef) => { if (!map!.has(hex)) map!.set(hex, ref) }
  const slots = THEME_SLOTS.filter(s => isHex(c[s]))
  for (const slot of slots) add(c[slot].toLowerCase(), { slot, variant: BASE })
  for (const slot of slots) {
    // Every tint of every family is recognised: styles use tints that the picker does not show for that slot.
    const own = colorVariants(c[slot])
    for (const x of own) add(applyVariant(c[slot], x), { slot, variant: x })
  }
  for (const slot of slots) if (!['dark1', 'light1'].includes(slot)) for (const x of NORMAL_VARIANTS) add(applyVariant(c[slot], x), { slot, variant: x })
  refCache.set(c, map)
  return map
}
export const themeColorRef = (t: DocTheme, hex: string): ThemeColorRef | undefined => themeColorRefs(t.colors).get(hex.toLowerCase())
export function paletteOf(t: DocTheme): { slot: ThemeSlot; label: string; color: string; variants: { color: string; label: string }[] }[] {
  return PALETTE_SLOTS.map(slot => ({ slot, label: SLOT_LABELS[slot], color: t.colors[slot], variants: colorVariants(t.colors[slot]).map(x => ({ color: applyVariant(t.colors[slot], x), label: x.label })) }))
}
export const accentsOf = (t: DocTheme): string[] => [1, 2, 3, 4, 5, 6].map(i => t.colors[`accent${i}` as ThemeSlot])

/** Colour mapping used when `from` is replaced by `to`; only values that change are listed. */
export function themeColorMap(from: DocTheme, to: DocTheme): Map<string, string> {
  const map = new Map<string, string>()
  for (const [hex, ref] of themeColorRefs(from.colors)) { const next = applyVariant(to.colors[ref.slot], ref.variant); if (next !== hex) map.set(hex, next) }
  return map
}
const TEXT_KEYS = new Set(['text', 'src', 'alt', 'title', 'name', 'id', 'latex', 'instruction', 'result', 'value', 'placeholder', 'tag', 'href', 'categories', 'description'])
/** Deep copy of attribute JSON with theme colours replaced. Returns the same object when nothing changed. */
export function recolor<T>(value: T, map: Map<string, string>, key = ''): T {
  if (typeof value === 'string') return (isHex(value) && !TEXT_KEYS.has(key) ? map.get(value.toLowerCase()) ?? value : value) as T
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) { let changed = false; const out = value.map(x => { const n = recolor(x, map, key); if (n !== x) changed = true; return n }); return (changed ? out : value) as T }
  let changed = false
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(value)) { out[k] = recolor(x, map, k); if (out[k] !== x) changed = true }
  return (changed ? out : value) as T
}

/** Validate theme data coming from tools or files. */
export function checkTheme(t: DocTheme): DocTheme {
  if (!t || typeof t.name !== 'string' || !t.name.trim() || t.name.length > 100) throw new Error('A theme needs a name.')
  for (const slot of THEME_SLOTS) if (!isHex(t.colors?.[slot])) throw new Error(`Theme colour ${slot} must be #rrggbb.`)
  for (const k of ['heading', 'body'] as const) if (typeof t.fonts?.[k] !== 'string' || !t.fonts[k].trim() || t.fonts[k].length > 200) throw new Error(`Theme ${k} font is required.`)
  return t
}
