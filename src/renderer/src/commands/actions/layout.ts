/** Design, Layout and References tab commands. */
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import { MARGIN_PRESETS, PAPER_SIZES, type PaperSize } from '@core/model/units'
import type { DocTheme, Margins, SectionAttrs } from '@core/model/schema'
import { themeOf } from '@core/model/themes'
import type { RunProps } from '@core/model/styles'
import type { Command } from 'prosemirror-state'
import type { CommandDef } from '../registry'
import { can, docState, exec } from '../focus'
import { dialogCmd, docCmd, readOnly, selectRange, uiCmd } from './common'
import { setStyleParts } from './formatting'
import { useDoc, documentTitle } from '@renderer/state/doc'
import { toast, useUi } from '@renderer/state/ui'
import { lineNumberMode, presetColumns, presetOf, textWidthOf, withLineNumberMode, type ColumnPreset, type LineNumberMode } from '@renderer/dialogs/columnsModel'

const section = (): SectionAttrs | null => (core.sectionAt(docState())?.node.attrs as SectionAttrs | undefined) ?? null

export function marginsCommand(preset: string): Command {
  return (state, dispatch) => {
    const p = MARGIN_PRESETS[preset as keyof typeof MARGIN_PRESETS]
    const sec = core.sectionAt(state)
    if (!p || !sec) return false
    const m = sec.node.attrs.margins as Margins
    return core.setSectionAttrs({ margins: { ...m, top: p.top, bottom: p.bottom, left: p.left, right: p.right } })(state, dispatch)
  }
}
export function orientationCommand(o?: 'portrait' | 'landscape'): Command {
  return (state, dispatch) => {
    const sec = core.sectionAt(state)
    if (!sec) return false
    const a = sec.node.attrs as SectionAttrs
    const target = o ?? (a.orientation === 'portrait' ? 'landscape' : 'portrait')
    if (target === a.orientation) return core.setSectionAttrs({})(state, dispatch)
    const [w, h] = [a.pageWidth, a.pageHeight]
    const swap = (target === 'landscape') === (w < h)
    return core.setSectionAttrs({ orientation: target, pageWidth: swap ? h : w, pageHeight: swap ? w : h })(state, dispatch)
  }
}
export function paperCommand(size: string): Command {
  return (state, dispatch) => {
    const p = PAPER_SIZES[size as PaperSize]
    const sec = core.sectionAt(state)
    if (!p || !sec) return false
    const landscape = sec.node.attrs.orientation === 'landscape'
    return core.setSectionAttrs({ pageWidth: landscape ? p.height : p.width, pageHeight: landscape ? p.width : p.height })(state, dispatch)
  }
}
export function columnsCommand(count: number): Command {
  return (state, dispatch) => {
    const sec = core.sectionAt(state)
    if (!sec) return false
    const c = sec.node.attrs.columns as SectionAttrs['columns']
    return core.setSectionAttrs({ columns: { ...c, count: Math.max(1, Math.min(13, count)) } })(state, dispatch)
  }
}

/** Design > Document Formatting style sets: fonts/colours for Normal + headings + Title. */
const tone = (slot: 'dark1' | 'dark2' | 'accent1' | 'accent2', kind?: 'tint' | 'shade', byte = 255) => (t: DocTheme): string => kind ? core.applyVariant(t.colors[slot], { kind, byte, label: '' }) : t.colors[slot]
export const STYLE_SETS: Record<string, { label: string; body: string; heading: string; /** Heading color, taken from the theme so that Themes and Colors keep working. */ color(t: DocTheme): string }> = {
  default: { label: 'Default (Aptos)', body: 'Aptos', heading: 'Aptos Display', color: tone('accent1', 'shade', 0xbf) },
  classic: { label: 'Classic', body: 'Times New Roman', heading: 'Times New Roman', color: tone('dark1') },
  modern: { label: 'Modern', body: 'Segoe UI', heading: 'Segoe UI Semibold', color: tone('accent1') },
  elegant: { label: 'Elegant', body: 'Georgia', heading: 'Georgia', color: tone('accent2', 'shade', 0x80) },
  minimal: { label: 'Minimal', body: 'Arial', heading: 'Arial', color: tone('dark1', 'tint', 0xbf) },
  technical: { label: 'Technical', body: 'Calibri', heading: 'Cambria', color: tone('dark2') }
}
export function styleSetCommand(key: string): Command {
  return (state, dispatch) => {
    const set = STYLE_SETS[key]
    if (!set) return false
    if (!dispatch) return can(core.updateStyle('Normal', {}))
    // The set's fonts become the theme's fonts: a later theme change replaces them, as in Word.
    const tr = core.applyThemeTr(state.tr, { fonts: { heading: set.heading, body: set.body } }), attrs = docAttrs(tr.doc), color = set.color(themeOf(attrs.settings))
    const run = (id: string): RunProps | null => id === 'Normal' ? { fontFamily: set.body } : id === 'Title' ? { fontFamily: set.heading } : /^Heading[1-4]$/.test(id) ? { fontFamily: id < 'Heading3' ? set.heading : set.body, color } : null
    dispatch(tr.setDocAttribute('styles', { ...attrs.styles, styles: attrs.styles.styles.map(s => { const r = run(s.id); return r ? { ...s, run: { ...s.run, ...r } } : s }) }))
    return true
  }
}
export const SPACING_PRESETS: Record<string, { label: string; before: number; after: number; line: number }> = {
  none: { label: 'No Paragraph Space', before: 0, after: 0, line: 1 },
  compact: { label: 'Compact', before: 0, after: 4, line: 1 },
  tight: { label: 'Tight', before: 0, after: 6, line: 1.15 },
  open: { label: 'Open', before: 0, after: 10, line: 1.15 },
  default: { label: 'Default', before: 0, after: 8, line: 1.15 },
  relaxed: { label: 'Relaxed', before: 0, after: 6, line: 1.5 },
  double: { label: 'Double', before: 0, after: 8, line: 2 }
}

function noteNear(dir: 1 | -1): boolean {
  const state = docState()
  const notes = core.listNotes(state.doc)
  const pos = state.selection.from
  const target = dir > 0 ? notes.find(n => n.pos > pos) : [...notes].reverse().find(n => n.pos < pos - 1)
  if (!target) { toast(dir > 0 ? 'No more notes after the cursor.' : 'No notes before the cursor.'); return false }
  selectRange(target.pos + 1)
  return true
}

/** The TOC block at or nearest after the cursor (or the first one). */
export function findToc(): { id: string; pos: number } | null {
  let found: { id: string; pos: number } | null = null
  docState().doc.descendants((n, pos) => { if (!found && n.type.name === 'toc') found = { id: n.attrs.id as string, pos }; return !found })
  return found
}

export function fieldContext(): core.FieldContext {
  const { layout } = useDoc.getState()
  return {
    numPages: layout?.pageCount, fileName: documentTitle(), now: new Date(),
    ...(layout ? { pageOfPos: (pos: number) => layout.pageOfPos(pos), ...(layout.displayPageOfPos ? { displayPageOfPos: layout.displayPageOfPos } : {}) } : {})
  } as core.FieldContext
}

export function layoutCommands(): CommandDef[] {
  return [
    docCmd('layout.marginsPreset', 'Margins', arg => marginsCommand(String(arg))),
    dialogCmd('layout.margins', 'Custom Margins…', { type: 'pageSetup', tab: 'margins' }),
    docCmd('layout.orientation', 'Orientation', arg => orientationCommand(arg === 'portrait' || arg === 'landscape' ? arg : undefined), { checked: () => section()?.orientation === 'landscape' }),
    docCmd('layout.paper', 'Size', arg => paperCommand(String(arg))),
    dialogCmd('layout.size', 'More Paper Sizes…', { type: 'pageSetup', tab: 'paper' }),
    dialogCmd('layout.pageSetup', 'Page Setup…', { type: 'pageSetup', tab: 'margins' }),
    dialogCmd('file.pageSetup', 'Page Setup…', { type: 'pageSetup', tab: 'margins' }),
    dialogCmd('file.properties', 'Properties…', { type: 'properties' }),
    docCmd('layout.columnsCount', 'Columns', arg => columnsCommand(Number(arg) || 1), { checked: () => (section()?.columns.count ?? 1) > 1 }),
    docCmd('layout.columnsPreset', 'Columns', arg => (s, d) => {
      const p = String(arg) as ColumnPreset
      const sec = core.sectionAt(s)
      if (!sec || !['one', 'two', 'three', 'left', 'right'].includes(p)) return false
      return core.setColumns(presetColumns(p, textWidthOf(sec.node.attrs as SectionAttrs)), 'section')(s, d)
    }, { checked: () => currentColumnPreset() !== 'one' }),
    docCmd('layout.lineNumbers', 'Line Numbers', arg => (s, d) => {
      const sec = core.sectionAt(s)
      if (!sec) return false
      return core.setLineNumbers(withLineNumberMode((sec.node.attrs as SectionAttrs).lineNumbers, String(arg ?? 'none') as LineNumberMode), 'section')(s, d)
    }, { checked: () => lineNumberMode(section()?.lineNumbers) !== 'none' }),
    docCmd('layout.suppressLineNumbers', 'Suppress for Current Paragraph', () => (s, d) => core.suppressLineNumbers(!core.paragraphAt(s)?.node.attrs.suppressLineNumbers)(s, d), { checked: () => Boolean(core.paragraphAt(docState())?.node.attrs.suppressLineNumbers) }),
    dialogCmd('layout.lineNumberOptions', 'Line Numbering Options…', { type: 'pageSetup', tab: 'layout' }),
    dialogCmd('layout.lineNumbersDialog', 'Line Numbers…', { type: 'lineNumbers' }),
    docCmd('layout.vAlign', 'Vertical Alignment', arg => core.setSectionVAlign((['top', 'center', 'bottom', 'both'].includes(String(arg)) ? arg : 'top') as SectionAttrs['vAlign'], 'section')),
    { id: 'format.sort', label: 'Sort…', doc: true, run: () => useUi.getState().openDialog({ type: 'sort' }), enabled: () => !readOnly() && (core.isInTable(docState()) || core.selectedParagraphs(docState()).length > 0) },
    docCmd('design.styleSet', 'Style Set', arg => styleSetCommand(String(arg))),
    docCmd('design.paragraphSpacing', 'Paragraph Spacing', arg => {
      const p = SPACING_PRESETS[String(arg)]
      return p ? setStyleParts('Normal', { para: { spaceBefore: p.before, spaceAfter: p.after, lineSpacing: p.line, lineRule: 'auto' } }) : () => false
    }),
    docCmd('design.pageColor', 'Page Color', arg => core.setSettings({ pageColor: typeof arg === 'string' ? arg : null })),
    dialogCmd('design.watermark', 'Custom Watermark…', { type: 'watermark' }, { enabled: () => !readOnly() && can(core.setSettings({})) }),
    docCmd('design.watermarkPreset', 'Watermark', arg => core.setSettings({ watermark: { text: String(arg ?? 'DRAFT'), color: '#c0c0c0', layout: 'diagonal', opacity: 0.5, font: 'Calibri' } })),
    docCmd('design.removeWatermark', 'Remove Watermark', () => core.setSettings({ watermark: null })),
    // References
    docCmd('references.updateToc', 'Update Table', () => (s, d) => { const l = useDoc.getState().layout; return core.updateToc(l ? (pos: number) => l.pageOfPos(pos) : undefined, l?.displayPageOfPos)(s, d) }),
    dialogCmd('references.crossReference', 'Cross-reference…', { type: 'crossReference' }, { enabled: () => !readOnly() && can(core.insertText('x')) }),
    { id: 'references.removeToc', label: 'Remove Table of Contents', doc: true, run: () => { const t = findToc(); if (t) exec(core.deleteBlocks([t.id])) }, enabled: () => !readOnly() && findToc() !== null && can(core.deleteBlocks([findToc()!.id])) },
    uiCmd('references.nextFootnote', 'Next Footnote', () => { noteNear(1) }),
    uiCmd('references.previousFootnote', 'Previous Footnote', () => { noteNear(-1) }),
    docCmd('references.convertNotes', 'Convert All Footnotes to Endnotes', arg => arg === 'toFootnotes' ? core.convertNotes('endnote', 'footnote') : core.convertNotes('footnote', 'endnote')),
    docCmd('references.updateFields', 'Update Fields', () => (s, d) => core.updateFields(fieldContext())(s, d), { shortcut: 'F9' }),
    { id: 'references.markEntry', label: 'Mark Heading for TOC', doc: true, run: arg => { exec(core.setParagraphAttrs({ outlineLevel: typeof arg === 'number' ? arg : null })) }, enabled: () => !readOnly() && core.paragraphAt(docState()) !== null }
  ]
}

/** Which Columns preset the current section matches (null for custom layouts). */
export function currentColumnPreset(): ColumnPreset | null {
  const s = section()
  return s ? presetOf(s.columns, textWidthOf(s)) : 'one'
}

export function hasWatermark(): boolean { return Boolean((docAttrs(docState().doc).settings as unknown as Record<string, unknown>).watermark) }
