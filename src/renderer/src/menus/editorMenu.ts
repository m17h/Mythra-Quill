/**
 * Right-click menu for the document. Spelling suggestions come from Electron's spellchecker via the
 * optional preload `api.app.onContextMenu` (main forwards webContents 'context-menu' params).
 */
import * as core from '@core/commands'
import type { EditorState } from 'prosemirror-state'
import type { MenuItem } from '@renderer/state/ui'
import { openMenu, useUi } from '@renderer/state/ui'
import { docState, editorHasFocus } from '@renderer/commands/focus'
import { isInTable, listChanges } from '@core/commands'
import { selectedObject } from '@renderer/commands/actions/common'
import { commentAtCursor } from '@renderer/commands/actions/review'
import { appExtras, type ContextMenuInfo } from '@renderer/util/native'
import { toast } from '@renderer/state/ui'
import { useDoc } from '@renderer/state/doc'
import { exec } from '@renderer/commands/focus'
import { addToDictionary, ignoreAll, isMisspelled, startSpelling, suggestions as suggestFor, useSpelling } from '@renderer/spelling/client'
import type { Node as PMNode } from 'prosemirror-model'
import { selectedControl } from '@renderer/commands/actions/protect'

const sep: MenuItem = { separator: true }

export function spellingItems(info: Pick<ContextMenuInfo, 'misspelledWord' | 'suggestions'> | null): MenuItem[] {
  if (!info?.misspelledWord) return []
  const ex = appExtras()
  const sugg = info.suggestions.slice(0, 6)
  return [
    ...(sugg.length ? sugg.map(s => ({ label: s, style: { fontWeight: 600 }, action: () => ex.replaceMisspelling?.(s), disabled: !ex.replaceMisspelling })) : [{ label: '(No spelling suggestions)', disabled: true }]),
    { label: 'Add to Dictionary', action: () => ex.addToDictionary?.(info.misspelledWord), disabled: !ex.addToDictionary },
    sep
  ]
}

/** A misspelling found by the bundled Hunspell engine (used when Electron's spellchecker reports none). */
export interface HunspellHit { word: string; from: number; to: number; suggestions: string[] }
export function hunspellItems(hit: HunspellHit | null): MenuItem[] {
  if (!hit) return []
  const sugg = hit.suggestions.slice(0, 6)
  return [
    ...(sugg.length ? sugg.map(s => ({ label: s, style: { fontWeight: 600 }, action: () => { exec(core.replaceMatch({ from: hit.from, to: hit.to }, s)) } })) : [{ label: '(No spelling suggestions)', disabled: true }]),
    { label: 'Ignore All', action: () => ignoreAll(hit.word) },
    { label: 'Add to Dictionary', action: () => addToDictionary(hit.word) },
    sep
  ]
}

/** The word (letters with inner apostrophes/hyphens) around document position `pos`. */
export function wordAtPos(doc: PMNode, pos: number): { word: string; from: number; to: number } | null {
  let $p
  try { $p = doc.resolve(pos) } catch { return null }
  if (!$p.parent.isTextblock) return null
  const text = $p.parent.textBetween(0, $p.parent.content.size, undefined, '\ufffc')
  const isWord = (c: string | undefined) => Boolean(c && /[\p{L}\p{M}'’-]/u.test(c))
  let a = $p.parentOffset, b = $p.parentOffset
  while (a > 0 && isWord(text[a - 1])) a--
  while (b < text.length && isWord(text[b])) b++
  let word = text.slice(a, b)
  const lead = word.length - word.replace(/^['’-]+/, '').length
  word = word.replace(/^['’-]+/, '').replace(/['’-]+$/, '')
  if (word.length < 2) return null
  return { word, from: $p.start() + a + lead, to: $p.start() + a + lead + word.length }
}

async function hunspellAt(x: number, y: number): Promise<HunspellHit | null> {
  const view = useDoc.getState().view
  if (!view || view.isDestroyed) return null
  if (useSpelling.getState().status !== 'ready') { void startSpelling(); return null }
  const p = view.posAtCoords({ left: x, top: y })
  const w = p ? wordAtPos(view.state.doc, p.pos) : null
  if (!w || !await isMisspelled(w.word)) return null
  return { ...w, suggestions: await suggestFor(w.word) }
}

/** Build the document context menu for the current state. Pure apart from reading `state`. */
export function editorMenuItems(state: EditorState, info: Pick<ContextMenuInfo, 'misspelledWord' | 'suggestions'> | null = null, hunspell: HunspellHit | null = null): MenuItem[] {
  const items: MenuItem[] = info?.misspelledWord ? [...spellingItems(info)] : [...hunspellItems(hunspell)]
  const obj = selectedObject(state)
  const link = core.formattingAt(state).link
  items.push({ label: 'Cut', command: 'edit.cut' }, { label: 'Copy', command: 'edit.copy' },
    { label: 'Paste Options', submenu: [{ label: 'Keep Source Formatting', command: 'edit.paste' }, { label: 'Merge Formatting', command: 'edit.pasteMerge' }, { label: 'Picture', command: 'edit.pastePicture' }, { label: 'Keep Text Only', command: 'edit.pasteText' }, sep, { label: 'Paste Special…', command: 'edit.pasteSpecial' }] }, sep)
  if (obj) {
    if (obj.node.type.name === 'chart') items.push({ label: 'Edit Data…', command: 'picture.editChart' })
    if (obj.node.type.name === 'equation') items.push({ label: 'Edit Equation…', command: 'insert.equation' })
    items.push({ label: 'Edit Alt Text…', command: 'picture.altText' },
      { label: 'Wrap Text', submenu: [['inline', 'In Line with Text'], ['square', 'Square'], ['tight', 'Tight'], ['topBottom', 'Top and Bottom'], ['behind', 'Behind Text'], ['front', 'In Front of Text']].map(([k, l]) => ({ label: l, command: 'picture.wrap', arg: k, checked: obj.node.attrs.wrap === k })) })
    if (obj.node.type.name === 'image') items.push({ label: 'Reset Picture', command: 'picture.reset' })
    items.push({ label: 'Insert Caption…', command: 'insert.caption' }, sep)
  }
  if (state === docState() && selectedControl()) items.push({ label: 'Properties…', command: 'forms.properties' }, { label: 'Remove Content Control', command: 'forms.remove' }, sep)
  if (isInTable(state)) {
    items.push(
      { label: 'Insert', submenu: [{ label: 'Insert Columns to the Left', command: 'table.insertColLeft' }, { label: 'Insert Columns to the Right', command: 'table.insertColRight' }, { label: 'Insert Rows Above', command: 'table.insertRowAbove' }, { label: 'Insert Rows Below', command: 'table.insertRowBelow' }] },
      { label: 'Delete', submenu: [{ label: 'Delete Rows', command: 'table.deleteRow' }, { label: 'Delete Columns', command: 'table.deleteCol' }, { label: 'Delete Table', command: 'table.delete' }] },
      { label: 'Merge Cells', command: 'table.merge' }, { label: 'Split Cells…', command: 'table.split' },
      { label: 'Distribute Columns Evenly', command: 'table.distributeCols' },
      { label: 'Table Properties…', command: 'table.properties' }, sep)
  }
  items.push({ label: 'Font…', command: 'format.font' }, { label: 'Paragraph…', command: 'format.paragraph' })
  if (core.formattingAt(state).numId) items.push({ label: 'Restart at 1', command: 'format.restartNumbering' }, { label: 'Adjust List Indents…', command: 'format.paragraph' })
  items.push(sep)
  if (link) {
    items.push({ label: 'Edit Link…', command: 'insert.link' }, { label: 'Open Link', command: 'insert.openLink' },
      { label: 'Copy Link', action: () => { void navigator.clipboard.writeText(link).then(() => toast('Link copied.')).catch(() => toast('Could not copy the link.')) } },
      { label: 'Remove Link', command: 'insert.removeLink' })
  } else items.push({ label: 'Link…', command: 'insert.link' })
  items.push({ label: 'New Comment', command: 'insert.comment' })
  const comment = commentAtCursorIn(state)
  if (comment) items.push({ label: 'Delete Comment', command: 'review.deleteComment' }, { label: comment.def.resolved ? 'Reopen Comment' : 'Resolve Comment', command: 'review.resolveComment' })
  const { from, to } = state.selection
  if (listChanges(state.doc).some(c => from <= c.to && to >= c.from)) items.push(sep, { label: 'Accept Change', command: 'review.acceptThisChange' }, { label: 'Reject Change', command: 'review.rejectThisChange' })
  items.push(sep, { label: 'Ask Claude', command: 'claude.focus' })
  return items
}
const commentAtCursorIn = (state: EditorState) => state === docState() ? commentAtCursor() : null

let pendingDom: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null

function show(x: number, y: number, info: ContextMenuInfo | null): void {
  if (info?.misspelledWord) { openMenu(x, y, editorMenuItems(docState(), info)); return }
  // Electron found nothing (its Windows dictionary is often missing): ask the bundled engine, briefly.
  const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), 250))
  void Promise.race([hunspellAt(x, y).catch(() => null), timeout]).then(hit => openMenu(x, y, editorMenuItems(docState(), info, hit)))
}

/** Install the document context-menu handlers. Returns an uninstall function. */
export function installEditorContextMenu(): () => void {
  const ex = appExtras()
  const onDom = (e: MouseEvent) => {
    const t = e.target as HTMLElement | null
    if (!t?.closest?.('.ProseMirror') || t.closest('.modal, .claude-dock, .pane')) return
    e.preventDefault()
    if (useUi.getState().dialog) return
    if (!ex.onContextMenu) { show(e.clientX, e.clientY, null); return }
    // Wait briefly for the main-process context-menu params (misspelled word + suggestions).
    if (pendingDom) clearTimeout(pendingDom.timer)
    pendingDom = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { const p = pendingDom; pendingDom = null; if (p) show(p.x, p.y, null) }, 160) }
  }
  const off = ex.onContextMenu?.(info => {
    if (!pendingDom) return
    clearTimeout(pendingDom.timer)
    const p = pendingDom; pendingDom = null
    if (editorHasFocus() || document.activeElement?.closest?.('.editor-scroll')) show(p.x, p.y, info)
    else show(p.x, p.y, null)
  })
  window.addEventListener('contextmenu', onDom)
  return () => { window.removeEventListener('contextmenu', onDom); off?.() }
}
