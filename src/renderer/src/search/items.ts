/**
 * Everything command search can offer. Built from the live command registry and the ribbon's own menus
 * every time the box opens, so commands and menu entries added elsewhere show up without registering here.
 */
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '@core/model/document'
import { allCommands, getCommand, isChecked, isEnabled, run } from '@renderer/commands/registry'
import { commandGroup, commandInfo, FILE_COMMANDS, plainLabel } from '@renderer/commands/commandInfo'
import { FONT_SIZES } from '@renderer/toolbar/fonts'
import * as ribbonMenus from '@renderer/toolbar/menus'
import type { MenuItem } from '@renderer/state/ui'
import { fileCommand } from '@renderer/util/native'
import { fold, matchScore } from './fuzzy'

export interface SearchItem {
  /** Stable key (also the recent-list entry): command id, plus the argument when there is one. */
  key: string
  command: string
  arg?: unknown
  title: string
  group: string
  keywords?: string
  description?: string
  shortcut?: string
  /** Swatch shown instead of the icon (colour choices). */
  swatch?: string
}

export const itemKey = (command: string, arg?: unknown): string => arg === undefined ? command : `${command}#${JSON.stringify(arg)}`

/** Names in front of menu entries whose command label is too short to stand alone. */
const PREFIX: Record<string, string> = {
  'layout.paper': 'Page Size', 'layout.marginsPreset': 'Margins', 'layout.columnsPreset': 'Columns', 'layout.orientation': 'Orientation', 'layout.lineNumbers': 'Line Numbers', 'layout.vAlign': 'Vertical Alignment',
  'picture.wrap': 'Wrap Text', 'picture.positionPreset': 'Picture Position', 'picture.align': 'Align Picture', 'picture.order': 'Arrange Picture', 'picture.rotate': 'Picture', 'table.autofit': 'Table', 'table.borders': 'Table Borders',
  'insert.sectionBreak': 'Section Break', 'insert.pageNumber': 'Page Number', 'insert.dropCap': 'Drop Cap', 'format.charSpacing': 'Character Spacing', 'format.changeCase': 'Change Case', 'format.lineSpacing': 'Line Spacing', 'insert.symbol': 'Symbol'
}
/** Extra words for entries of a menu (the entry itself rarely says "landscape page"). */
const MENU_KEYWORDS: Record<string, string> = {
  'layout.paper': 'paper', 'layout.marginsPreset': 'page edges', 'layout.orientation': 'landscape portrait page sideways', 'layout.columnsPreset': 'newspaper', 'format.borderPreset': 'paragraph box line', 'review.markup': 'track changes display',
  'design.watermarkPreset': 'draft background', 'design.paragraphSpacing': 'document', 'format.changeCase': 'capital letters', 'picture.wrap': 'image float square tight', 'insert.sectionBreak': 'new section'
}
const COLORS: [string, string][] = [['Black', '#000000'], ['Dark Red', '#C00000'], ['Red', '#FF0000'], ['Orange', '#FFC000'], ['Yellow', '#FFFF00'], ['Light Green', '#92D050'], ['Green', '#00B050'], ['Light Blue', '#00B0F0'], ['Blue', '#0070C0'], ['Dark Blue', '#002060'], ['Purple', '#7030A0'], ['White', '#FFFFFF']]
const HIGHLIGHTS: [string, string][] = [['Yellow', '#FFFF00'], ['Bright Green', '#00FF00'], ['Turquoise', '#00FFFF'], ['Pink', '#FF00FF'], ['Blue', '#0000FF'], ['Red', '#FF0000'], ['Gray', '#C0C0C0']]
const ZOOMS = [0.5, 0.75, 1.25, 1.5, 2]

function flatten(items: MenuItem[], out: MenuItem[] = []): MenuItem[] {
  for (const it of items) { if (it.submenu) flatten(it.submenu, out); else if (it.command && it.arg !== undefined && it.arg !== null && it.label) out.push(it) }
  return out
}

/** Commands, their choices and the ribbon's menu entries (not the document's own styles or text). */
export function commandItems(): SearchItem[] {
  const out: SearchItem[] = [], seen = new Set<string>()
  // A menu entry that says the same as a command already listed adds nothing.
  const add = (it: SearchItem) => { if (!seen.has(it.key) && !(it.arg !== undefined && seen.has(`=${it.title}`))) { seen.add(it.key).add(`=${it.title}`); out.push(it) } }
  for (const f of FILE_COMMANDS) add({ key: f.id, command: f.id, title: plainLabel(f.title) + (f.title.endsWith('…') ? '…' : ''), group: 'File', keywords: f.keywords, description: f.description, shortcut: f.shortcut })
  for (const def of allCommands()) {
    const info = commandInfo(def)
    if (info.internal) continue
    const group = commandGroup(def.id)
    if (!info.needsArg) add({ key: def.id, command: def.id, title: info.title, group, keywords: info.keywords, description: info.description, shortcut: def.shortcut })
    for (const c of def.choices?.() ?? []) add({ key: itemKey(def.id, c.arg), command: def.id, arg: c.arg, title: `${plainLabel(info.title)}: ${plainLabel(c.label)}`, group, keywords: [info.keywords, c.keywords].filter(Boolean).join(' ') })
  }
  for (const [name, build] of Object.entries(ribbonMenus)) {
    if (!name.endsWith('Menu') || typeof build !== 'function' || build.length > 0) continue
    let items: MenuItem[] = []
    try { items = flatten((build as () => MenuItem[])()) } catch { /* a menu that needs a selection */ }
    for (const it of items) {
      const def = getCommand(it.command!)
      if (!def || commandInfo(def).internal) continue
      const label = plainLabel(it.label!.split('   ·   ')[0].replace(/\s{2,}/g, ' '))
      const prefix = PREFIX[def.id] ?? (def.label === label ? '' : plainLabel(def.label))
      // "Underline: Double Underline" reads better as "Double Underline".
      const title = !prefix || fold(label).includes(fold(prefix)) ? label : `${prefix}: ${label}`
      add({ key: itemKey(def.id, it.arg), command: def.id, arg: it.arg, title, group: commandGroup(def.id), keywords: MENU_KEYWORDS[def.id] })
    }
  }
  for (const [name, hex] of COLORS) add({ key: itemKey('format.fontColor', hex), command: 'format.fontColor', arg: hex, title: `Font Color: ${name}`, group: 'Formatting', keywords: 'text colour', swatch: hex })
  for (const [name, hex] of HIGHLIGHTS) add({ key: itemKey('format.highlight', hex), command: 'format.highlight', arg: hex, title: `Highlight: ${name}`, group: 'Formatting', keywords: 'marker background colour', swatch: hex })
  for (const s of FONT_SIZES) add({ key: itemKey('format.fontSize', Number(s)), command: 'format.fontSize', arg: Number(s), title: `Font Size: ${s}`, group: 'Formatting', keywords: 'text points pt' })
  for (const z of ZOOMS) add({ key: itemKey('view.zoomTo', z), command: 'view.zoomTo', arg: z, title: `Zoom to ${z * 100}%`, group: 'View' })
  return out.filter(it => it.command.startsWith('file.') || getCommand(it.command))
}

/** The document's styles as "Style: Title" entries. */
export function styleItems(doc: PMNode): SearchItem[] {
  return docAttrs(doc).styles.styles.filter(s => s.type !== 'table' && !s.hidden).map(s => ({ key: itemKey('format.style', s.id), command: 'format.style', arg: s.id, title: `Style: ${s.name}`, group: 'Styles', keywords: 'apply' }))
}
export const fontItem = (name: string): SearchItem => ({ key: itemKey('format.fontFamily', name), command: 'format.fontFamily', arg: name, title: `Font: ${name}`, group: 'Formatting', keywords: 'typeface' })

export function itemEnabled(it: SearchItem): boolean {
  return it.command.startsWith('file.') && !getCommand(it.command) ? true : isEnabled(it.command, it.arg)
}
export const itemChecked = (it: SearchItem): boolean => it.arg === undefined && isChecked(it.command)
export function runItem(it: SearchItem): void {
  if (it.command.startsWith('file.') && !getCommand(it.command)) fileCommand(it.command, it.arg)
  else run(it.command, it.arg)
}

/** Best matches first. Available commands and recently used ones rank above equal matches that are not. */
export function rankItems(items: SearchItem[], query: string, recent: string[], enabled: (it: SearchItem) => boolean = itemEnabled, limit = 9): SearchItem[] {
  const scored: { it: SearchItem; score: number }[] = []
  for (const it of items) {
    let score = matchScore(query, it.title, `${it.keywords ?? ''} ${it.group}`)
    if (!score) continue
    // A plain command beats one entry of its menu ("Underline" before "Underline: Dotted").
    if (it.arg !== undefined) score -= 6
    const used = recent.indexOf(it.key)
    if (used >= 0) score += 14 - Math.min(10, used)
    scored.push({ it, score })
  }
  scored.sort((a, b) => b.score - a.score)
  // Availability runs editor dry runs: only ask for the ones that could be shown.
  const top = scored.slice(0, limit * 3).map(s => enabled(s.it) ? s : { ...s, score: s.score - 25 })
  top.sort((a, b) => b.score - a.score)
  return top.slice(0, limit).map(s => s.it)
}

export interface TextHit { from: number; to: number; before: string; match: string; after: string }
/** The first few places the text occurs in the document. Stops as soon as it has them. */
export function textHits(doc: PMNode, query: string, limit = 3): TextHit[] {
  const q = query.trim().toLowerCase(), out: TextHit[] = []
  if (q.length < 2) return out
  doc.descendants((n, pos) => {
    if (out.length >= limit) return false
    if (n.type.name !== 'paragraph') return true
    const text = n.textBetween(0, n.content.size, undefined, '\ufffc'), lower = text.toLowerCase()
    if (lower.length !== text.length) return false
    const at = lower.indexOf(q)
    if (at >= 0) {
      const clean = (s: string) => s.replace(/\ufffc/g, ' ')
      out.push({ from: pos + 1 + at, to: pos + 1 + at + q.length, before: (at > 28 ? '…' : '') + clean(text.slice(Math.max(0, at - 28), at)), match: text.slice(at, at + q.length), after: clean(text.slice(at + q.length, at + q.length + 60)) })
    }
    return false
  })
  return out
}
