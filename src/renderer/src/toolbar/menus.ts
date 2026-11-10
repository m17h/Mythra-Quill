/** Menu item builders for ribbon dropdowns and split buttons. */
import * as core from '@core/commands'
import { MARGIN_PRESETS, PAPER_SIZES, paperSizeFor } from '@core/model/units'
import type { SectionAttrs } from '@core/model/schema'
import type { MenuItem } from '@renderer/state/ui'
import { docState } from '@renderer/commands/focus'
import { LINE_SPACINGS } from '@renderer/commands/actions/formatting'
import { SPACING_PRESETS, STYLE_SETS } from '@renderer/commands/actions/layout'
import { SYMBOLS_QUICK } from '@renderer/commands/actions/inserting'
import { formatLength } from '@renderer/util/units'
import { useSettings } from '@renderer/state/settings'
import { useUi } from '@renderer/state/ui'
import { currentMarkup } from '@renderer/commands/actions/review'
import { currentColumnPreset } from '@renderer/commands/actions/layout'
import { lineNumberMode } from '@renderer/dialogs/columnsModel'

const m = (label: string, command: string, arg?: unknown, extra: Partial<MenuItem> = {}): MenuItem => ({ label, command, arg, ...extra })
export const sep: MenuItem = { separator: true }
const heading = (label: string): MenuItem => ({ label, heading: true })
const section = (): SectionAttrs | null => (core.sectionAt(docState())?.node.attrs as SectionAttrs | undefined) ?? null
const unit = () => useSettings.getState().unit === 'pt' ? 'pt' as const : useSettings.getState().unit

export function underlineMenu(): MenuItem[] {
  const cur = core.formattingAt(docState()).underline
  const styles: [string, string][] = [['single', 'Underline'], ['double', 'Double Underline'], ['thick', 'Thick Underline'], ['dotted', 'Dotted Underline'], ['dashed', 'Dashed Underline'], ['dotDash', 'Dot-Dash Underline'], ['wave', 'Wavy Underline'], ['words', 'Words Only']]
  return [...styles.map(([s, l]) => m(l, 'format.underline', s, { checked: cur === s })), sep, m('No Underline', 'format.underline', 'none'), m('More Underlines…', 'format.font')]
}
export function caseMenu(): MenuItem[] {
  return [m('Sentence case.', 'format.changeCase', 'sentence'), m('lowercase', 'format.changeCase', 'lower'), m('UPPERCASE', 'format.changeCase', 'upper'), m('Capitalize Each Word', 'format.changeCase', 'title'), m('tOGGLE cASE', 'format.changeCase', 'toggle')]
}
export function effectsMenu(): MenuItem[] {
  return [m('All Caps', 'format.caps'), m('Small Caps', 'format.smallCaps'), m('Double Strikethrough', 'format.doubleStrike'), m('Hidden', 'format.hidden'), sep,
    { label: 'Character Spacing', submenu: [m('Condensed 1 pt', 'format.charSpacing', -1), m('Normal', 'format.charSpacing', 0), m('Expanded 1 pt', 'format.charSpacing', 1), m('Expanded 2 pt', 'format.charSpacing', 2)] }, sep, m('Font Options…', 'format.font')]
}
export function lineSpacingMenu(): MenuItem[] {
  const f = core.formattingAt(docState())
  return [...LINE_SPACINGS.map(v => m(String(v.toFixed(v % 1 ? (v * 100 % 10 ? 2 : 1) : 1)), 'format.lineSpacing', v, { checked: f.lineRule === 'auto' && Math.abs(f.lineSpacing - v) < 0.01 })), sep,
    m('Line Spacing Options…', 'format.paragraph'), sep,
    m(f.spaceBefore > 0 ? 'Remove Space Before Paragraph' : 'Add Space Before Paragraph', 'format.spaceBefore'),
    m(f.spaceAfter > 0 ? 'Remove Space After Paragraph' : 'Add Space After Paragraph', 'format.spaceAfter')]
}
export function bordersMenu(): MenuItem[] {
  return [m('Bottom Border', 'format.borderPreset', 'bottom'), m('Top Border', 'format.borderPreset', 'top'), m('Left Border', 'format.borderPreset', 'left'), m('Right Border', 'format.borderPreset', 'right'), sep,
    m('No Border', 'format.borderPreset', 'none'), m('All Borders', 'format.borderPreset', 'all'), m('Outside Borders', 'format.borderPreset', 'outside'), m('Inside Border', 'format.borderPreset', 'inside'), sep,
    m('Horizontal Line', 'insert.horizontalRule'), sep, m('Borders and Shading…', 'format.borders')]
}
export function findMenu(): MenuItem[] { return [m('Find', 'edit.find'), m('Advanced Find…', 'edit.advancedFind'), m('Go To…', 'edit.goTo')] }
export function selectMenu(): MenuItem[] { return [m('Select All', 'edit.selectAll'), m('Select Table', 'table.select'), m('Select Objects in Text', 'edit.selectAll', undefined, { disabled: true })].filter(i => !i.disabled) }
export function pasteMenu(): MenuItem[] {
  return [heading('Paste Options'), m('Keep Source Formatting', 'edit.paste'), m('Merge Formatting', 'edit.pasteMerge'), m('Picture', 'edit.pastePicture'), m('Keep Text Only', 'edit.pasteText'), sep,
    m('Paste Special…', 'edit.pasteSpecial'), m('Paste Formatting', 'edit.pasteFormat')]
}

export function breaksMenu(): MenuItem[] {
  return [heading('Page Breaks'), m('Page', 'insert.pageBreak'), m('Column', 'insert.columnBreak'), m('Text Wrapping', 'insert.lineBreak'), heading('Section Breaks'),
    m('Next Page', 'insert.sectionBreak', 'nextPage'), m('Continuous', 'insert.sectionBreak', 'continuous'), m('Even Page', 'insert.sectionBreak', 'evenPage'), m('Odd Page', 'insert.sectionBreak', 'oddPage')]
}
export function marginsMenu(): MenuItem[] {
  const s = section()
  const u = unit()
  return [...Object.entries(MARGIN_PRESETS).map(([k, p]) => m(`${p.label}   ·   Top ${formatLength(p.top, u)}  Left ${formatLength(p.left, u)}`, 'layout.marginsPreset', k,
    { checked: Boolean(s && s.margins.top === p.top && s.margins.left === p.left && s.margins.right === p.right && s.margins.bottom === p.bottom) })), sep, m('Custom Margins…', 'layout.margins')]
}
export function orientationMenu(): MenuItem[] {
  const o = section()?.orientation
  return [m('Portrait', 'layout.orientation', 'portrait', { checked: o === 'portrait' }), m('Landscape', 'layout.orientation', 'landscape', { checked: o === 'landscape' })]
}
export function sizeMenu(): MenuItem[] {
  const s = section()
  const cur = s ? paperSizeFor(s.pageWidth, s.pageHeight) : null
  const u = unit()
  return [...Object.entries(PAPER_SIZES).map(([k, p]) => m(`${p.label}   ·   ${formatLength(p.width, u)} × ${formatLength(p.height, u)}`, 'layout.paper', k, { checked: cur === k })), sep, m('More Paper Sizes…', 'layout.size')]
}
export function columnsMenu(): MenuItem[] {
  const cur = currentColumnPreset()
  const p = (label: string, preset: string) => m(label, 'layout.columnsPreset', preset, { checked: cur === preset })
  return [p('One', 'one'), p('Two', 'two'), p('Three', 'three'), p('Left', 'left'), p('Right', 'right'), sep, m('More Columns…', 'format.columns')]
}
export function lineNumbersMenu(): MenuItem[] {
  const mode = lineNumberMode(section()?.lineNumbers)
  const suppressed = Boolean(core.paragraphAt(docState())?.node.attrs.suppressLineNumbers)
  const l = (label: string, value: string) => m(label, 'layout.lineNumbers', value, { checked: mode === value })
  return [l('None', 'none'), l('Continuous', 'continuous'), l('Restart Each Page', 'newPage'), l('Restart Each Section', 'newSection'), sep,
    m('Suppress for Current Paragraph', 'layout.suppressLineNumbers', undefined, { checked: suppressed }), sep, m('Line Numbering Options…', 'layout.lineNumberOptions')]
}
export function headerMenu(kind: 'header' | 'footer'): MenuItem[] {
  return [m(kind === 'header' ? 'Edit Header' : 'Edit Footer', kind === 'header' ? 'insert.header' : 'insert.footer'), sep, m('Page Number', 'insert.pageNumber', kind)]
}
export function pageNumberMenu(): MenuItem[] {
  return [m('Top of Page', 'insert.pageNumber', 'header'), m('Bottom of Page', 'insert.pageNumber', 'footer'), m('Current Position', 'insert.pageNumber', 'current'), sep, m('Format Page Numbers…', 'layout.pageSetup')]
}
export function dropCapMenu(): MenuItem[] { return [m('None', 'insert.dropCap', 'none'), m('Dropped', 'insert.dropCap', 'drop'), m('In margin', 'insert.dropCap', 'margin')] }
export function symbolMenu(): MenuItem[] {
  const recent = useSettings.getState().recentSymbols
  const list = [...new Set([...recent, ...SYMBOLS_QUICK])].slice(0, 20)
  return [heading('Symbols'), ...list.map(s => ({ label: `${s}   ${s.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`, command: 'insert.symbol', arg: s })), sep, m('More Symbols…', 'insert.symbol')]
}
export function tocMenu(): MenuItem[] {
  return [heading('Built-In'), m('Automatic Table 1  (Contents, 3 levels)', 'insert.toc', { levels: 3, title: 'Contents' }), m('Automatic Table 2  (Table of Contents, 2 levels)', 'insert.toc', { levels: 2, title: 'Table of Contents' }), sep,
    m('Custom Table of Contents…', 'insert.toc', 'custom'), m('Remove Table of Contents', 'references.removeToc')]
}
export function footnoteNavMenu(): MenuItem[] { return [m('Next Footnote', 'references.nextFootnote'), m('Previous Footnote', 'references.previousFootnote'), sep, m('Convert Footnotes to Endnotes', 'references.convertNotes', 'toEndnotes'), m('Convert Endnotes to Footnotes', 'references.convertNotes', 'toFootnotes')] }
export function deleteCommentMenu(): MenuItem[] { return [m('Delete', 'review.deleteComment'), m('Delete All Comments in Document', 'review.deleteAllComments')] }
/** "Accept/Reject All Changes by" submenu listing the document's reviewers. */
function byReviewer(verb: string, command: string): MenuItem[] {
  const authors = [...new Set(core.listChanges(docState().doc).map(c => c.author || 'Unknown'))].sort()
  return authors.length > 1 ? [{ label: `${verb} All Changes by`, submenu: authors.map(a => m(a, command, a)) }] : []
}
export function acceptMenu(): MenuItem[] {
  return [m('Accept and Move to Next', 'review.acceptChange'), m('Accept This Change', 'review.acceptThisChange'), sep, m('Accept All Changes Shown', 'review.acceptAllShown'), ...byReviewer('Accept', 'review.acceptByAuthor'), m('Accept All Changes', 'review.acceptAll'), m('Accept All Changes and Stop Tracking', 'review.acceptAllStop')]
}
export function rejectMenu(): MenuItem[] {
  return [m('Reject and Move to Next', 'review.rejectChange'), m('Reject This Change', 'review.rejectThisChange'), sep, m('Reject All Changes Shown', 'review.rejectAllShown'), ...byReviewer('Reject', 'review.rejectByAuthor'), m('Reject All Changes', 'review.rejectAll'), m('Reject All Changes and Stop Tracking', 'review.rejectAllStop')]
}
export function markupMenu(): MenuItem[] {
  const cur = currentMarkup()
  return [m('Simple Markup', 'review.markup', 'simple', { checked: cur === 'simple' }), m('All Markup', 'review.markup', 'all', { checked: cur === 'all' }), m('No Markup', 'review.markup', 'none', { checked: cur === 'none' }), m('Original', 'review.markup', 'original', { checked: cur === 'original' }), sep, m('Show Comments in Balloons', 'review.balloons')]
}
export function spacingPresetMenu(): MenuItem[] { return [heading('Built-In'), ...Object.entries(SPACING_PRESETS).map(([k, p]) => m(`${p.label}   ·   after ${p.after} pt, line ${p.line}`, 'design.paragraphSpacing', k)), sep, m('Custom Paragraph Spacing…', 'format.paragraph')] }
export function styleSetsMenu(): MenuItem[] { return Object.entries(STYLE_SETS).map(([k, s]) => ({ label: s.label, command: 'design.styleSet', arg: k, style: { fontFamily: `"${s.heading}"` } })) }
export const WATERMARKS = ['CONFIDENTIAL', 'DO NOT COPY', 'DRAFT', 'SAMPLE', 'ASAP', 'URGENT']
export function watermarkMenu(): MenuItem[] {
  return [heading('Disclaimers'), ...WATERMARKS.map(w => m(w, 'design.watermarkPreset', w)),
    sep, m('Custom Watermark…', 'design.watermark'), m('Remove Watermark', 'design.removeWatermark')]
}
export function tableDeleteMenu(): MenuItem[] { return [m('Delete Rows', 'table.deleteRow'), m('Delete Columns', 'table.deleteCol'), m('Delete Table', 'table.delete')] }
export function autofitMenu(): MenuItem[] { return [m('AutoFit Contents', 'table.autofit', 'autofit'), m('AutoFit Window', 'table.autofit', 'window'), m('Fixed Column Width', 'table.autofit', 'fixed')] }
export function tableBordersMenu(): MenuItem[] { return [m('All Borders', 'table.borders', 'all'), m('Outside Borders', 'table.borders', 'outside'), m('Inside Borders', 'table.borders', 'inside'), m('No Border', 'table.borders', 'none'), sep, m('Table Properties…', 'table.properties')] }
type ObjAttrs = { wrap?: string; align?: string | null; position?: { h: { relative: string; align?: string | null }; v: { relative: string; align?: string | null } } | null }
const objAttrs = (): ObjAttrs | null => { const s = docState().selection as { node?: { attrs: ObjAttrs; type: { name: string } } }; return s.node && ['image', 'shape', 'chart'].includes(s.node.type.name) ? s.node.attrs : null }
export function wrapMenu(): MenuItem[] {
  const a = objAttrs()
  const w = (label: string, v: string) => m(label, 'picture.wrap', v, { checked: a?.wrap === v })
  const moving = Boolean(a?.position && ['paragraph', 'line'].includes(a.position.v.relative))
  return [w('In Line with Text', 'inline'), w('Square', 'square'), w('Tight', 'tight'), w('Top and Bottom', 'topBottom'), w('Behind Text', 'behind'), w('In Front of Text', 'front'), sep,
    m('Move with Text', 'picture.moveWithText', undefined, { disabled: !a?.position || moving, checked: moving }), m('Fix Position on Page', 'picture.moveWithText', undefined, { disabled: !a?.position || !moving, checked: Boolean(a?.position) && !moving }), sep,
    m('More Layout Options…', 'picture.layout')]
}
export const POSITION_PRESETS: [string, string][] = [['top-left', 'Top Left'], ['top-center', 'Top Center'], ['top-right', 'Top Right'], ['middle-left', 'Middle Left'], ['middle-center', 'Middle Center'], ['middle-right', 'Middle Right'], ['bottom-left', 'Bottom Left'], ['bottom-center', 'Bottom Center'], ['bottom-right', 'Bottom Right']]
/** Current Position gallery entry of an object's attrs (null for custom positions). */
function positionPresetOf(a: ObjAttrs | null): string | null {
  const p = a?.position
  if (p && p.h.relative === 'margin' && p.v.relative === 'margin' && p.h.align && p.v.align) return `${p.v.align === 'center' ? 'middle' : p.v.align}-${p.h.align}`
  return a && a.wrap === 'inline' ? 'inline' : null
}
export function positionMenu(): MenuItem[] {
  const a = objAttrs()
  const cur = positionPresetOf(a)
  return [heading('In Line with Text'), m('In Line with Text', 'picture.positionPreset', 'inline', { checked: cur === 'inline' }), heading('With Text Wrapping'),
    ...POSITION_PRESETS.map(([k, l]) => m(l, 'picture.positionPreset', k, { checked: cur === k })), sep,
    { label: 'Align Beside Paragraph', submenu: [m('Left', 'picture.align', 'left', { checked: a?.align === 'left' }), m('Center', 'picture.align', 'center', { checked: a?.align === 'center' }), m('Right', 'picture.align', 'right', { checked: a?.align === 'right' }), m('Default', 'picture.align', null)] },
    m('More Layout Options…', 'picture.layout')]
}
export function vAlignMenu(): MenuItem[] {
  const v = section()?.vAlign ?? 'top'
  return ([['top', 'Top'], ['center', 'Center'], ['both', 'Justified'], ['bottom', 'Bottom']] as const).map(([k, l]) => m(l, 'layout.vAlign', k, { checked: v === k }))
}
export function arrangeOrderMenu(): MenuItem[] { return [m('Bring in Front of Text', 'picture.order', 'front'), m('Send Behind Text', 'picture.order', 'back')] }
export function rotateMenu(): MenuItem[] { return [m('Rotate Right 90°', 'picture.rotate', 90), m('Rotate Left 90°', 'picture.rotate', -90), m('Rotate 180°', 'picture.rotate', 180)] }
