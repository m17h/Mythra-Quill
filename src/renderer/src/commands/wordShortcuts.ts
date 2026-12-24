/**
 * Word's editing and navigation shortcuts beyond the native menu's (support.microsoft.com lists for Windows
 * and Mac). `ctrl` is the Control key on macOS. `early` keys are taken before the editor sees them.
 */
import type { Shortcut } from './keyboard'

const win = (s: Omit<Shortcut, 'platform'>): Shortcut => ({ ...s, platform: 'win' })
const mac = (s: Omit<Shortcut, 'platform'>): Shortcut => ({ ...s, platform: 'mac' })

export const WORD_SHORTCUTS: Shortcut[] = [
  // Repeat. Ctrl+Y reaches this only when there is nothing to redo (the editor's own redo runs first).
  { key: 'F4', command: 'edit.repeat' },
  { key: 'y', mod: true, command: 'edit.repeat' },
  // Delete by word
  win({ key: 'Backspace', mod: true, command: 'edit.deleteWordBackward', early: true }),
  win({ key: 'Delete', mod: true, command: 'edit.deleteWordForward', early: true }),
  mac({ key: 'Backspace', alt: true, command: 'edit.deleteWordBackward', early: true }),
  mac({ key: 'Delete', alt: true, command: 'edit.deleteWordForward', early: true }),
  // Move and select by paragraph, page and window
  { key: 'ArrowUp', mod: true, command: 'nav.paragraphUp', early: true },
  { key: 'ArrowDown', mod: true, command: 'nav.paragraphDown', early: true },
  { key: 'ArrowUp', mod: true, shift: true, command: 'nav.selectParagraphUp', early: true },
  { key: 'ArrowDown', mod: true, shift: true, command: 'nav.selectParagraphDown', early: true },
  { key: 'PageUp', mod: true, command: 'nav.previousPage', early: true },
  { key: 'PageDown', mod: true, command: 'nav.nextPage', early: true },
  { key: 'PageUp', mod: true, alt: true, command: 'nav.windowTop', early: true },
  { key: 'PageDown', mod: true, alt: true, command: 'nav.windowBottom', early: true },
  mac({ key: 'Home', mod: true, command: 'nav.documentStart', early: true }),
  mac({ key: 'End', mod: true, command: 'nav.documentEnd', early: true }),
  { key: 'Home', mod: true, alt: true, command: 'edit.goTo', early: true },
  { key: 'F5', shift: true, command: 'nav.lastEdit' },
  { key: 'z', mod: true, alt: true, command: 'nav.lastEdit' },
  { key: 'F8', command: 'edit.extendSelection' },
  { key: 'F8', shift: true, command: 'edit.shrinkSelection' },
  // Tables
  { key: 'Tab', alt: true, command: 'insert.tab', platform: 'mac', early: true },
  win({ key: 'Tab', mod: true, command: 'insert.tab', early: true }),
  { key: 'Home', alt: true, command: 'nav.rowStart', early: true },
  { key: 'End', alt: true, command: 'nav.rowEnd', early: true },
  { key: 'PageUp', alt: true, command: 'nav.columnTop', early: true },
  { key: 'PageDown', alt: true, command: 'nav.columnBottom', early: true },
  // Paragraphs and headings
  win({ key: 'q', mod: true, command: 'format.resetParagraph' }),
  mac({ key: 'q', mod: true, alt: true, command: 'format.resetParagraph' }),
  win({ key: 'code:Space', mod: true, command: 'format.clearCharacter', early: true }),
  mac({ key: 'code:Space', ctrl: true, command: 'format.clearCharacter', early: true }),
  win({ key: 'ArrowUp', alt: true, shift: true, command: 'edit.moveParagraphUp', early: true }),
  win({ key: 'ArrowDown', alt: true, shift: true, command: 'edit.moveParagraphDown', early: true }),
  mac({ key: 'ArrowUp', ctrl: true, shift: true, command: 'edit.moveParagraphUp', early: true }),
  mac({ key: 'ArrowDown', ctrl: true, shift: true, command: 'edit.moveParagraphDown', early: true }),
  win({ key: 'ArrowRight', alt: true, shift: true, command: 'outline.demote', early: true }),
  win({ key: 'ArrowLeft', alt: true, shift: true, command: 'outline.promote', early: true }),
  mac({ key: 'ArrowRight', ctrl: true, shift: true, command: 'outline.demote', early: true }),
  mac({ key: 'ArrowLeft', ctrl: true, shift: true, command: 'outline.promote', early: true }),
  win({ key: 'h', mod: true, shift: true, command: 'format.hidden' }),
  // Fields and symbols
  { key: 'F9', mod: true, shift: true, command: 'references.unlinkFields' },
  { key: 'F11', command: 'nav.nextField' },
  { key: 'F11', shift: true, command: 'nav.previousField' },
  win({ key: 'd', alt: true, shift: true, command: 'insert.dateField', early: true }),
  win({ key: 't', alt: true, shift: true, command: 'insert.timeField', early: true }),
  win({ key: 'p', alt: true, shift: true, command: 'insert.pageField', early: true }),
  mac({ key: 'd', ctrl: true, shift: true, command: 'insert.dateField', early: true }),
  mac({ key: 't', ctrl: true, shift: true, command: 'insert.timeField', early: true }),
  mac({ key: 'p', ctrl: true, shift: true, command: 'insert.pageField', early: true }),
  win({ key: 'code:NumpadSubtract', mod: true, command: 'insert.symbol', arg: '–', early: true }),
  win({ key: 'code:NumpadSubtract', mod: true, alt: true, command: 'insert.symbol', arg: '—', early: true }),
  win({ key: 'code:Period', mod: true, alt: true, command: 'insert.symbol', arg: '…' }),
  { key: 'F5', mod: true, shift: true, command: 'insert.bookmark' },
  // Find
  { key: 'F4', shift: true, command: 'edit.findNext' },
  win({ key: 'y', mod: true, alt: true, command: 'edit.findNext' }),
  // Views and windows
  win({ key: 'o', mod: true, alt: true, command: 'view.outline' }),
  win({ key: 'p', mod: true, alt: true, command: 'view.printLayout' }),
  win({ key: 's', mod: true, alt: true, command: 'view.split' }),
  { key: 's', mod: true, alt: true, shift: true, command: 'format.styles' },
  { key: 'code:NumpadAdd', mod: true, command: 'view.zoomIn', global: true },
  { key: 'F6', command: 'nav.nextPane', global: true },
  { key: 'F6', shift: true, command: 'nav.previousPane', global: true },
  win({ key: 'F6', mod: true, command: 'window.next', global: true }),
  win({ key: 'q', alt: true, command: 'app.search', global: true, early: true }),
  mac({ key: 'p', mod: true, shift: true, command: 'app.search', global: true }),
  win({ key: 'F10', command: 'app.keyTips' }),
  { key: 'F1', command: 'help.open', global: true },
  // Files
  win({ key: 'F12', command: 'file.saveAs' }),
  win({ key: 'F12', shift: true, command: 'file.save' }),
  win({ key: 'F12', mod: true, command: 'file.open' }),
  win({ key: 'F12', mod: true, shift: true, command: 'file.print' }),
  win({ key: 'F2', mod: true, command: 'file.print' }),
  win({ key: 'F4', mod: true, command: 'file.close' })
]
