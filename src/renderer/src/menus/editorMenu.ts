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
import { readOnly, selectedObject, selectRange } from '@renderer/commands/actions/common'
import { commentAtCursor } from '@renderer/commands/actions/review'
import { appExtras, type ContextMenuInfo } from '@renderer/util/native'
import { toast } from '@renderer/state/ui'
import { useDoc } from '@renderer/state/doc'
import { exec } from '@renderer/commands/focus'
import { addToDictionary, ignoreAll } from '@renderer/spelling/client'
import { docAttrs } from '@core/model/document'
import { isEnglish } from '@core/proofing/languages'
import { issueAt, type PlacedIssue } from '@renderer/editor/proofing'
import { fixIssues, ignoreOnce, ignoreRule, suggestionsFor } from '@renderer/proofing/checker'
import type { GrammarSuggestion } from '@renderer/proofing/rules'
import { lookUp, menuSynonyms } from '@renderer/thesaurus/client'
import { replaceWord, thesaurusWord, type WordTarget } from '@renderer/thesaurus/target'
import { suggestionLabel } from '@renderer/panes/EditorPane'
import { openThesaurus } from '@renderer/panes/ThesaurusPane'
import { selectedControl } from '@renderer/commands/actions/protect'
import { objectItems } from '@renderer/toolbar/visualMenus'
import { referenceItems, selectReferenceAt } from './referenceMenu'
import { claudeItems } from '@renderer/claude/quick/actions'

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

/** What the app itself knows about the word that was clicked: a proofing issue and synonyms. */
export interface WritingHit { issue?: { item: PlacedIssue; suggestions: GrammarSuggestion[] }; synonyms?: { word: WordTarget; list: string[] } }
export function issueItems(hit: WritingHit['issue'], readOnly = false): MenuItem[] {
  if (!hit) return []
  const { issue } = hit.item, spelling = issue.category === 'spelling'
  return [
    ...(spelling ? [] : [{ label: issue.message.length > 90 ? `${issue.message.slice(0, 89)}…` : issue.message, heading: true }]),
    ...(hit.suggestions.length ? hit.suggestions.slice(0, 6).map(s => ({ label: suggestionLabel(s, issue.text), style: { fontWeight: 600 }, disabled: readOnly, action: () => { exec(fixIssues([hit.item], s)) } })) : [{ label: spelling ? '(No spelling suggestions)' : '(No suggestions)', disabled: true }]),
    { label: 'Ignore Once', action: () => ignoreOnce(issue) },
    ...(spelling ? [{ label: 'Ignore All', action: () => ignoreAll(issue.text) }, { label: 'Add to Dictionary', action: () => addToDictionary(issue.text) }] : [{ label: 'Ignore This Rule', action: () => ignoreRule(issue.rule) }]),
    { label: spelling ? 'See More' : 'Explain and See More', action: () => { selectRange(hit.item.from, hit.item.to, false); useUi.getState().set({ rightPane: 'spelling' }) } },
    sep
  ]
}
export function synonymItems(hit: WritingHit['synonyms'], readOnly = false): MenuItem[] {
  if (!hit) return []
  return [{ label: 'Synonyms', submenu: [...(hit.list.length ? hit.list.map(s => ({ label: s, disabled: readOnly, action: () => { exec(replaceWord(hit.word, s)) } })) : [{ label: '(No synonyms)', disabled: true }]), sep, { label: 'Thesaurus…', action: () => openThesaurus(hit.word.word) }] }]
}

async function writingAt(x: number, y: number): Promise<WritingHit> {
  const view = useDoc.getState().view
  const pos = view && !view.isDestroyed ? view.posAtCoords({ left: x, top: y })?.pos : undefined
  if (!view || pos === undefined) return {}
  const item = issueAt(view.state, pos), selection = view.state.selection
  const word = thesaurusWord(view.state, selection.empty || pos < selection.from || pos > selection.to ? pos : undefined)
  const [suggestions, list] = await Promise.all([item ? suggestionsFor(item.issue).catch(() => []) : [], word && isEnglish(docAttrs(view.state.doc).settings.language) && !item ? lookUp(word.word).then(e => menuSynonyms(e)).catch(() => null) : null])
  return { ...(item ? { issue: { item, suggestions } } : {}), ...(word && list ? { synonyms: { word, list } } : {}) }
}

/** Build the document context menu for the current state. Pure apart from reading `state`. */
export function editorMenuItems(state: EditorState, info: Pick<ContextMenuInfo, 'misspelledWord' | 'suggestions'> | null = null, writing: WritingHit = {}): MenuItem[] {
  const items: MenuItem[] = info?.misspelledWord ? [...spellingItems(info)] : [...issueItems(writing.issue, readOnly())]
  const obj = selectedObject(state)
  const link = core.formattingAt(state).link
  items.push({ label: 'Cut', command: 'edit.cut' }, { label: 'Copy', command: 'edit.copy' },
    { label: 'Paste Options', submenu: [{ label: 'Keep Source Formatting', command: 'edit.paste' }, { label: 'Merge Formatting', command: 'edit.pasteMerge' }, { label: 'Picture', command: 'edit.pastePicture' }, { label: 'Keep Text Only', command: 'edit.pasteText' }, sep, { label: 'Paste Special…', command: 'edit.pasteSpecial' }] }, sep)
  items.push(...referenceItems(state))
  if (obj) {
    if (obj.node.type.name === 'chart') items.push({ label: 'Edit Data…', command: 'picture.editChart' })
    items.push(...objectItems(obj.node.type.name))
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
  items.push(...synonymItems(writing.synonyms, readOnly()))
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
  items.push(sep, { label: 'Write with Claude', submenu: claudeItems() }, { label: 'Ask Claude', command: 'claude.focus' })
  return items
}
const commentAtCursorIn = (state: EditorState) => state === docState() ? commentAtCursor() : null

let pendingDom: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null

function show(x: number, y: number, info: ContextMenuInfo | null): void {
  if (info?.misspelledWord) { openMenu(x, y, editorMenuItems(docState(), info)); return }
  // Suggestions and synonyms come from workers; the menu does not wait long for them.
  const timeout = new Promise<WritingHit>(resolve => setTimeout(() => resolve({}), 400))
  void Promise.race([writingAt(x, y).catch(() => ({})), timeout]).then(hit => openMenu(x, y, editorMenuItems(docState(), info, hit)))
}

/** Install the document context-menu handlers. Returns an uninstall function. */
export function installEditorContextMenu(): () => void {
  const ex = appExtras()
  const onDom = (e: MouseEvent) => {
    const t = e.target as HTMLElement | null
    if (!t?.closest?.('.ProseMirror') || t.closest('.modal, .claude-dock, .pane')) return
    e.preventDefault()
    if (useUi.getState().dialog) return
    selectReferenceAt(e.clientX, e.clientY)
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
