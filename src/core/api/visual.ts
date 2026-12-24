/** Design tools for Claude: document_design and graphics. Each call runs on the shared transaction of its tool call. */
import { TextSelection, type Command, type EditorState } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import * as commands from '../commands'
import { docAttrs } from '../model/document'
import type { ObjectEffects, PageBorders } from '../model/schema'
import { DIAGRAM_LAYOUTS, diagramImage, diagramSource, parseOutline, type DiagramSource } from '../model/diagram'
import { iconImage, type IconNode, type IconSource } from '../model/icons'
import { FONT_PAIRS, THEMES, themeOf } from '../model/themes'
import { SHAPE_KINDS } from '../model/shapeGeometry'
import { toolRegistry, type TextAnchor } from './schemas'

/** The icon outlines live in the renderer's lazy bundle; the caller loads them before the (synchronous) tool runs. */
export interface IconLibrary { find(name: string): { name: string; node: IconNode } | null; search(query: string): string[] }
export interface VisualOperation { readonly state: EditorState; readonly doc: PMNode; select(target?: TextAnchor): void; run(command: Command): void }
type Result = Record<string, unknown>
const need = <T>(v: T | null | undefined, what: string): T => { if (v === null || v === undefined || v === '') throw new Error(`${what} required.`); return v }

export function needsIcons(tool: string, args: unknown): boolean {
  const a = args as { action?: unknown; operations?: unknown } | null
  if (tool === 'apply_operations') return Array.isArray(a?.operations) && a.operations.some(o => o && needsIcons(String(o.tool), o.args))
  return tool === 'graphics' && ['icon', 'search_icons'].includes(String(a?.action))
}

export function readDesign(doc: PMNode): Result {
  const theme = themeOf(docAttrs(doc).settings), borders: Result[] = []
  doc.forEach(s => { if (s.attrs.pageBorders) borders.push({ section: s.attrs.id, borders: s.attrs.pageBorders }) })
  return { theme, themes: THEMES.map(t => ({ name: t.name, fonts: t.fonts, accents: [1, 2, 3, 4, 5, 6].map(i => t.colors[`accent${i}` as 'accent1']) })), fontPairs: FONT_PAIRS, covers: commands.COVERS.map(c => ({ id: c.id, label: c.label })), hasCover: commands.hasCover(doc), pageBorders: borders }
}
export function readGraphics(doc: PMNode, raw: unknown, icons?: IconLibrary): Result {
  const a = toolRegistry.graphics.schema.parse(raw), theme = themeOf(docAttrs(doc).settings), brief = (x: { id: string; label: string }) => ({ id: x.id, label: x.label })
  if (a.action === 'search_icons') { const names = need(icons, 'Icon library').search(a.query ?? ''); return { icons: names.slice(0, 60), total: names.length } }
  return { diagramLayouts: DIAGRAM_LAYOUTS.map(brief), wordArtStyles: commands.wordArtStyles(theme).map(brief), pictureStyles: commands.PICTURE_STYLES.map(brief), shapeStyles: commands.shapeStyles(theme).map(brief), shapeKinds: SHAPE_KINDS.filter(k => k !== 'custom') }
}

export function runDesign(op: VisualOperation, raw: unknown): Result {
  const a = toolRegistry.document_design.schema.parse(raw)
  switch (a.action) {
    case 'theme': {
      if (!a.theme && !a.colors && !a.fonts) throw new Error('Give a theme name, colors or fonts.')
      const base = a.theme ? commands.themeByName(a.theme) : themeOf(docAttrs(op.doc).settings)
      const theme = { ...base, colors: { ...base.colors, ...a.colors }, fonts: { ...base.fonts, ...a.fonts } }
      if (a.colors || a.fonts) theme.name = a.theme ? `${base.name} (custom)` : base.name
      op.run(commands.applyTheme(theme)); return { theme }
    }
    case 'page_borders': {
      if (a.borders === undefined) throw new Error('borders required; null removes them.')
      let value: PageBorders | null = null
      if (a.borders) { const { style, width, color, space, sides, shadow, offsetFrom, display } = a.borders, line = { style, width, color, space }; value = { offsetFrom, display, ...Object.fromEntries(sides.map(s => [s, line])), ...(shadow ? { shadow } : {}) } }
      if (!a.section) { op.run(commands.setPageBorders(value)); return { updated: true } }
      let at = -1
      op.doc.forEach((s, pos) => { if (s.attrs.id === a.section) at = pos })
      if (at < 0) throw new Error(`Section not found: ${a.section}`)
      op.run(commands.setSectionAttrs({ pageBorders: commands.checkPageBorders(value) }, at + 1)); return { section: a.section, updated: true }
    }
    case 'cover': {
      const text = Object.fromEntries((['title', 'subtitle', 'author', 'date'] as const).filter(k => a[k] !== undefined).map(k => [k, a[k]]))
      op.run(commands.insertCover(need(a.cover, 'cover id'), text)); return { cover: a.cover, section: op.doc.firstChild!.attrs.id }
    }
    case 'remove_cover': if (!commands.hasCover(op.doc)) throw new Error('This document has no cover page.'); op.run(commands.removeCover); return { removed: true }
    case 'blank_page': op.run(commands.insertBlankPage); return { inserted: true }
    default: throw new Error('Not a mutating design action.')
  }
}

export function runGraphics(op: VisualOperation, raw: unknown, icons?: IconLibrary): Result {
  const a = toolRegistry.graphics.schema.parse(raw)
  op.select(a.target as TextAnchor | undefined)
  const theme = themeOf(docAttrs(op.doc).settings)
  const object = (types: string[]): { pos: number; node: PMNode } => {
    const pos = op.state.selection.from, node = a.target ? op.doc.nodeAt(pos) : null
    if (!node || !types.includes(node.type.name)) throw new Error(`target must start at ${types.map(t => t === 'image' ? 'a picture' : `a ${t}`).join(' or ')} (use read_blocks inline offsets).`)
    return { pos, node }
  }
  const generated = (kind: string) => { const o = object(['image']); if (o.node.attrs.source?.kind !== kind) throw new Error(`The picture at target is not ${kind === 'icon' ? 'an icon' : 'a diagram'}.`); return o }
  // Inserting never replaces text: a block or phrase as target means "after it".
  const insert = (command: Command) => { op.run((s, d) => { d?.(s.tr.setSelection(TextSelection.create(s.doc, s.selection.to))); return true }); op.run(command) }
  const done = (extra: Result = {}): Result => ({ block: a.target ? (a.target as TextAnchor).block : null, updated: true, ...extra })
  switch (a.action) {
    case 'icon': {
      const old = a.update ? generated('icon') : null, was = old?.node.attrs.source as IconSource | undefined
      const found = a.name || !was ? need(icons, 'Icon library').find(need(a.name, 'icon name')) : was
      if (!found) throw new Error(`No icon named ${a.name}. Use graphics search_icons.`)
      const image = iconImage({ kind: 'icon', name: found.name, node: found.node, color: a.color?.toLowerCase() ?? was?.color ?? theme.colors.accent1, strokeWidth: a.strokeWidth ?? was?.strokeWidth ?? 2 }, a.size)
      const { width, height, ...drawn } = image
      if (old) op.run(commands.setNodeAttrsAt(old.pos, { ...drawn, ...(a.size ? { width, height } : {}), ...(a.alt !== undefined ? { alt: a.alt } : !a.name ? { alt: old.node.attrs.alt } : {}) }))
      else insert(commands.insertImage({ ...image, ...(a.alt !== undefined ? { alt: a.alt } : {}) }))
      return done({ icon: found.name })
    }
    case 'diagram': {
      const old = a.update ? generated('diagram') : null, was = old?.node.attrs.source as DiagramSource | undefined
      const items = a.text !== undefined ? parseOutline(a.text) : was?.items ?? []
      if (!items.length) throw new Error('text required: one item per line, tab for a sub-item.')
      const layout = need(a.layout ?? was?.layout, 'layout')
      const keep = was ? { style: was.style, multicolor: was.multicolor, colors: was.colors, ink: was.ink, font: was.font, ...(was.layout === layout ? { width: was.width, height: was.height } : {}) } : {}
      const image = diagramImage(diagramSource(layout, items, theme, { ...keep, ...(a.look ? { style: a.look } : {}), ...(a.multicolor !== undefined ? { multicolor: a.multicolor } : {}), ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {}) }))
      const attrs = { ...image, ...(a.alt !== undefined ? { alt: a.alt } : {}) }
      if (old) op.run(commands.setNodeAttrsAt(old.pos, attrs)); else insert(commands.insertImage(attrs))
      return done({ layout, items: items.length })
    }
    case 'word_art': {
      insert(commands.insertWordArt(a.style ?? 'fillAccent1', need(a.text, 'text'), a.size)); return done()
    }
    case 'style': {
      const { pos, node } = object(['image', 'shape']), id = need(a.style, 'style id')
      const make = node.type.name === 'image' ? commands.pictureStylePatch : commands.wordArtStyles(theme).some(s => s.id === id) ? commands.textStylePatch : commands.shapeStylePatch
      op.run(commands.patchObject(pos, attrs => make(attrs, id, theme))); return done()
    }
    case 'effects': { const { pos } = object(['image', 'shape']); op.run(commands.setEffectsAt(pos, need(a.effects, 'effects') as ObjectEffects)); return done({ effects: op.doc.nodeAt(pos)!.attrs.effects }) }
    case 'order': { const { pos } = object(['image', 'shape']); const move = commands.stackObject(pos, need(a.move, 'move'))
      if (!commands.floatingObjects(op.state).some(o => o.pos === pos)) throw new Error('Only floating objects can be reordered; set wrap and position first.')
      const moved = move(op.state); if (moved) op.run(move)
      return done({ moved })
    }
    case 'text_effect': {
      need(a.target, 'target'); if (op.state.selection.empty) throw new Error('target must cover some text.')
      op.run(a.shadow || a.outline || a.glow ? commands.setFormat('text_effect', { shadow: !!a.shadow, outline: a.outline ?? null, glow: a.glow ?? null }) : commands.removeFormat('text_effect'))
      return done()
    }
    default: throw new Error('Not a mutating graphics action.')
  }
}
