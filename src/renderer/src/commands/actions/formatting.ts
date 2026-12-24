/** Font, paragraph, style and list commands (Home tab, Format menu, shortcuts). */
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import { findStyle, type Borders, type StyleDef } from '@core/model/styles'
import type { Command } from 'prosemirror-state'
import type { CommandDef } from '../registry'
import { can, docState, editingState, exec, formattingOf } from '../focus'
import { dialogCmd, docCmd, readOnly, uiCmd } from './common'
import { useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'

const fmt = () => formattingOf(editingState())
const active = (mark: string) => () => core.isMarkActive(editingState(), mark)

/** Toggle underline with an optional style ('single' | 'double' | 'thick' | 'dotted' | ...). */
function underline(style?: unknown): Command {
  const s = typeof style === 'string' ? style : null
  return (state, dispatch) => {
    const current = core.formattingAt(state).underline
    if (s === 'none') return core.removeFormat('underline')(state, dispatch)
    if (!s) return core.toggleFormat('underline', { style: 'single' })(state, dispatch)
    if (current === s) return core.removeFormat('underline')(state, dispatch)
    return core.setFormat('underline', { style: s })(state, dispatch)
  }
}

export const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3]

/** Paragraph border presets for the Borders split button. */
export function borderPreset(kind: string, current: Borders | null): Borders | null {
  const edge = { style: 'single' as const, width: 0.5, color: '#000000', space: 1 }
  const b: Borders = { ...(current ?? {}) }
  switch (kind) {
    case 'none': return null
    case 'all': return { top: edge, bottom: edge, left: edge, right: edge, between: edge }
    case 'outside': return { top: edge, bottom: edge, left: edge, right: edge }
    case 'inside': return { ...b, between: edge }
    case 'top': case 'bottom': case 'left': case 'right': {
      if (b[kind]) delete b[kind]; else b[kind] = edge
      return Object.keys(b).length ? b : null
    }
    default: return current
  }
}

function currentBorders(): Borders | null {
  return (core.paragraphAt(editingState())?.node.attrs.borders as Borders | null) ?? null
}

function setStyleParts(id: string, patch: Partial<StyleDef>): Command {
  return (state, dispatch) => {
    const style = findStyle(docAttrs(state.doc).styles, id)
    if (!style) return false
    return core.updateStyle(id, { ...patch, run: patch.run ? { ...style.run, ...patch.run } : style.run, para: patch.para ? { ...style.para, ...patch.para } : style.para })(state, dispatch)
  }
}
export { setStyleParts }

export function formattingCommands(): CommandDef[] {
  return [
    docCmd('format.bold', 'Bold', () => core.toggleFormat('bold'), { shortcut: 'Mod+B', checked: () => Boolean(fmt().bold) }),
    docCmd('format.italic', 'Italic', () => core.toggleFormat('italic'), { shortcut: 'Mod+I', checked: () => Boolean(fmt().italic) }),
    docCmd('format.underline', 'Underline', underline, { shortcut: 'Mod+U', checked: () => Boolean(fmt().underline && fmt().underline !== 'none') }),
    docCmd('format.strike', 'Strikethrough', () => core.toggleFormat('strike'), { checked: () => Boolean(fmt().strike) }),
    docCmd('format.doubleStrike', 'Double Strikethrough', () => (s, d) => fmt().doubleStrike ? core.removeFormat('strike')(s, d) : core.setFormat('strike', { double: true })(s, d), { checked: () => Boolean(fmt().doubleStrike) }),
    docCmd('format.superscript', 'Superscript', () => core.toggleVertAlign('superscript'), { shortcut: 'Mod+Shift+=', checked: () => fmt().vertAlign === 'superscript' }),
    docCmd('format.subscript', 'Subscript', () => core.toggleVertAlign('subscript'), { shortcut: 'Mod+=', checked: () => fmt().vertAlign === 'subscript' }),
    docCmd('format.caps', 'All Caps', () => core.toggleFormat('caps'), { shortcut: 'Mod+Shift+A', checked: active('caps') }),
    docCmd('format.smallCaps', 'Small Caps', () => core.toggleFormat('small_caps'), { shortcut: 'Mod+Shift+K', checked: active('small_caps') }),
    docCmd('format.hidden', 'Hidden', () => core.toggleFormat('hidden'), { checked: active('hidden') }),
    docCmd('format.clear', 'Clear All Formatting', () => core.clearFormatting(true), { shortcut: 'Mod+Space' }),
    docCmd('format.clearCharacter', 'Clear Character Formatting', () => core.clearFormatting(false)),
    docCmd('format.fontFamily', 'Font', arg => core.setFormat('font_family', { name: String(arg ?? '') }), { enabled: arg => !readOnly() && typeof arg === 'string' && arg.trim().length > 0 }),
    docCmd('format.fontSize', 'Font Size', arg => core.setFormat('font_size', { size: Number(arg) }), { enabled: arg => !readOnly() && Number(arg) >= 1 && Number(arg) <= 1638 }),
    docCmd('format.growFont', 'Increase Font Size', () => core.stepFontSize(1), { shortcut: 'Mod+]' }),
    docCmd('format.shrinkFont', 'Decrease Font Size', () => core.stepFontSize(-1), { shortcut: 'Mod+[' }),
    docCmd('format.changeCase', 'Change Case', arg => core.changeCase((typeof arg === 'string' ? arg : 'toggle') as core.CaseMode), { shortcut: 'Shift+F3' }),
    docCmd('format.fontColor', 'Font Color', arg => typeof arg === 'string' ? core.setFormat('text_color', { color: arg }) : core.removeFormat('text_color')),
    docCmd('format.highlight', 'Text Highlight Color', arg => typeof arg === 'string' ? core.setFormat('highlight', { color: arg }) : core.removeFormat('highlight')),
    docCmd('format.charSpacing', 'Character Spacing', arg => Number(arg) ? core.setFormat('char_spacing', { value: Number(arg) }) : core.removeFormat('char_spacing')),
    dialogCmd('format.font', 'Font…', { type: 'font' }, { shortcut: 'Mod+D' }),
    dialogCmd('format.paragraph', 'Paragraph…', arg => ({ type: 'paragraph', tab: arg === 'breaks' ? 'breaks' : 'indents' })),
    dialogCmd('format.tabs', 'Tabs…', { type: 'tabs' }),
    docCmd('format.alignLeft', 'Align Left', () => core.setAlignment('left'), { shortcut: 'Mod+L', checked: () => fmt().align === 'left' }),
    docCmd('format.alignCenter', 'Center', () => core.setAlignment('center'), { shortcut: 'Mod+E', checked: () => fmt().align === 'center' }),
    docCmd('format.alignRight', 'Align Right', () => core.setAlignment('right'), { shortcut: 'Mod+R', checked: () => fmt().align === 'right' }),
    docCmd('format.justify', 'Justify', () => core.setAlignment('justify'), { shortcut: 'Mod+J', checked: () => fmt().align === 'justify' }),
    docCmd('format.increaseIndent', 'Increase Indent', () => core.indent(1), { shortcut: 'Mod+M' }),
    docCmd('format.decreaseIndent', 'Decrease Indent', () => core.indent(-1), { shortcut: 'Mod+Shift+M' }),
    docCmd('format.hangingIndent', 'Hanging Indent', () => (s, d) => { const f = core.formattingAt(s); return core.setParagraphAttrs({ indentLeft: f.indentLeft + 36, indentFirstLine: -36 })(s, d) }, { shortcut: 'Mod+T' }),
    docCmd('format.removeHangingIndent', 'Remove Hanging Indent', () => (s, d) => { const f = core.formattingAt(s); return core.setParagraphAttrs({ indentLeft: Math.max(0, f.indentLeft - 36), indentFirstLine: 0 })(s, d) }, { shortcut: 'Mod+Shift+T' }),
    docCmd('format.setIndent', 'Indent', arg => { const a = arg as { left?: number; right?: number }; return core.setParagraphAttrs({ ...(a?.left !== undefined ? { indentLeft: Math.max(-1584, a.left) } : {}), ...(a?.right !== undefined ? { indentRight: a.right } : {}) }) }),
    docCmd('format.setSpacing', 'Spacing', arg => { const a = arg as { before?: number; after?: number }; return core.setParagraphAttrs({ ...(a?.before !== undefined ? { spaceBefore: Math.max(0, a.before) } : {}), ...(a?.after !== undefined ? { spaceAfter: Math.max(0, a.after) } : {}) }) }),
    docCmd('format.lineSpacing', 'Line Spacing', arg => core.setLineSpacing(Number(arg) || 1)),
    docCmd('format.spaceBefore', 'Add Space Before Paragraph', () => (s, d) => core.setParagraphAttrs({ spaceBefore: core.formattingAt(s).spaceBefore > 0 ? 0 : 12 })(s, d)),
    docCmd('format.spaceAfter', 'Add Space After Paragraph', () => (s, d) => core.setParagraphAttrs({ spaceAfter: core.formattingAt(s).spaceAfter > 0 ? 0 : 8 })(s, d)),
    docCmd('format.shading', 'Shading', arg => core.setParagraphAttrs({ shading: typeof arg === 'string' ? arg : null })),
    docCmd('format.borderPreset', 'Borders', arg => core.setParagraphAttrs({ borders: borderPreset(String(arg ?? 'bottom'), currentBorders()) })),
    dialogCmd('format.borders', 'Borders and Shading…', { type: 'borders' }),
    docCmd('format.bullets', 'Bullets', arg => core.toggleList('bullet', typeof arg === 'string' ? arg : undefined), { checked: () => listKind() === 'bullet' }),
    docCmd('format.numbering', 'Numbering', arg => core.toggleList('ordered', typeof arg === 'string' ? arg : undefined), { checked: () => listKind() === 'ordered' }),
    docCmd('format.multilevel', 'Multilevel List', arg => core.toggleList('multilevel', typeof arg === 'string' ? arg : undefined), { checked: () => listKind() === 'multilevel' }),
    docCmd('format.restartNumbering', 'Restart at 1', () => core.restartNumbering(1)),
    docCmd('format.listLevel', 'Change List Level', arg => (s, d) => { const cur = core.formattingAt(s).numLevel; return core.changeListLevel(Number(arg) - cur)(s, d) }),
    dialogCmd('format.defineBullet', 'Define New Bullet…', { type: 'numbering', kind: 'bullet' }),
    dialogCmd('format.defineNumber', 'Define New Number Format…', { type: 'numbering', kind: 'ordered' }),
    docCmd('format.style', 'Apply Style', arg => core.applyStyle(String(arg ?? 'Normal')), { enabled: arg => !readOnly() && typeof arg === 'string' && can(core.applyStyle(arg), 'text') }),
    docCmd('format.heading1', 'Heading 1', () => core.applyStyle('Heading1'), { shortcut: 'Mod+Alt+1' }),
    docCmd('format.heading2', 'Heading 2', () => core.applyStyle('Heading2'), { shortcut: 'Mod+Alt+2' }),
    docCmd('format.heading3', 'Heading 3', () => core.applyStyle('Heading3'), { shortcut: 'Mod+Alt+3' }),
    docCmd('format.normal', 'Normal', () => core.applyStyle('Normal'), { shortcut: 'Mod+Shift+N' }),
    docCmd('format.updateStyleFromSelection', 'Update Style to Match Selection', arg => core.updateStyleFromSelection(String(arg ?? fmt().styleId))),
    uiCmd('format.styles', 'Styles Pane', () => togglePane('styles'), { checked: () => useUi.getState().rightPane === 'styles' }),
    dialogCmd('format.newStyle', 'Create a Style…', { type: 'style', mode: 'new', fromSelection: true }),
    dialogCmd('format.modifyStyle', 'Modify Style…', arg => ({ type: 'style', mode: 'modify', styleId: typeof arg === 'string' ? arg : fmt().styleId })),
    { id: 'format.deleteStyle', label: 'Delete Style', doc: true, run: arg => { exec(core.deleteStyle(String(arg))) }, enabled: arg => typeof arg === 'string' && can(core.deleteStyle(arg)) },
    uiCmd('format.showMarks', 'Show/Hide ¶', () => useEditorView.getState().set({ showMarks: !useEditorView.getState().showMarks }), { shortcut: 'Mod+Shift+8', checked: () => useEditorView.getState().showMarks }),
    dialogCmd('format.columns', 'Columns…', { type: 'columns' })
  ]
}

export function listKind(): string | null {
  const f = fmt()
  if (!f.numId) return null
  return docAttrs(docState().doc).numbering.find(d => d.id === f.numId)?.kind ?? null
}

export function togglePane(pane: 'comments' | 'styles' | 'reviewing' | 'spelling' | 'accessibility'): void {
  const ui = useUi.getState()
  ui.set({ rightPane: ui.rightPane === pane ? null : pane })
}
