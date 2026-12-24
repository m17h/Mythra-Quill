/** Proofing, thesaurus, Read Aloud, AutoCorrect options and Quick Parts. */
import * as core from '@core/commands'
import { blockNameAtCaret, captureSelection, insertBuildingBlock } from '@core/proofing/buildingBlocks'
import { placedIssues } from '@renderer/editor/proofing'
import { allQuickParts, loadQuickParts } from '@renderer/quickparts/store'
import { startReading, stopReading, useReadAloud } from '@renderer/readaloud/readAloud'
import { toast, useUi } from '@renderer/state/ui'
import { openThesaurus } from '@renderer/panes/ThesaurusPane'
import type { CommandDef } from '../registry'
import { docState, editingState, exec } from '../focus'
import { dialogCmd, docCmd, readOnly, selectRange, uiCmd } from './common'

export function writingCommands(): CommandDef[] {
  return [
    uiCmd('review.nextIssue', 'Next Spelling or Grammar Issue', () => {
      const issues = placedIssues(docState()), next = issues.find(i => i.from >= docState().selection.to) ?? issues[0]
      if (next) selectRange(next.from, next.to); else toast('No issues found.')
    }, { shortcut: 'Alt+F7' }),
    uiCmd('review.thesaurus', 'Thesaurus', arg => { if (useUi.getState().rightPane === 'thesaurus' && typeof arg !== 'string') useUi.getState().set({ rightPane: null }); else openThesaurus(typeof arg === 'string' ? arg : undefined) }, { shortcut: 'Shift+F7', checked: () => useUi.getState().rightPane === 'thesaurus' }),
    uiCmd('review.readAloud', 'Read Aloud', () => { if (useReadAloud.getState().open) stopReading(); else startReading() }, { shortcut: 'Ctrl+Alt+Space', checked: () => useReadAloud.getState().open }),
    dialogCmd('review.language', 'Set Proofing Language…', { type: 'language' }, { enabled: () => !readOnly() }),
    docCmd('review.noProofing', 'Do Not Check Spelling or Grammar', () => (state, dispatch) => core.setProofing({ noProof: core.proofingAt(state).noProof !== true })(state, dispatch), { checked: () => core.proofingAt(docState()).noProof === true }),
    dialogCmd('review.autoCorrect', 'AutoCorrect Options…', arg => ({ type: 'autoCorrect', tab: arg === 'autoformat' || arg === 'exceptions' || arg === 'proofing' ? arg : 'autocorrect' })),
    { id: 'insert.autoText', label: 'Insert AutoText', shortcut: 'F3', doc: true, scope: 'text', enabled: () => !readOnly(), run: async () => {
      await loadQuickParts()
      const hit = blockNameAtCaret(editingState(), allQuickParts())
      if (hit) exec(insertBuildingBlock(hit.block, { from: hit.from, to: hit.to }), true, 'text')
      else toast('Type the name of a Quick Part, then press F3.')
    } },
    { id: 'insert.quickPart', label: 'Insert Quick Part', doc: true, scope: 'text', enabled: () => !readOnly(), run: arg => { const b = allQuickParts().find(x => x.id === arg); if (b) exec(insertBuildingBlock(b), true, 'text') } },
    dialogCmd('insert.saveQuickPart', 'Save Selection to Quick Part Gallery…', { type: 'saveQuickPart' }, { shortcut: 'Alt+F3', enabled: () => !docState().selection.empty && captureSelection(docState()) !== null }),
    dialogCmd('insert.quickParts', 'Building Blocks Organizer…', { type: 'quickParts' })
  ]
}
