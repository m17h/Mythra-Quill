// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { newRecipientList } from '@core/mailmerge'
import * as core from '@core/commands'
import { createDocument, docAttrs } from '@core/model/document'
import { schema } from '@core/model/schema'
import { startProtection } from '@core/protection'
import { NO_LIST, useMailings } from '@renderer/mailings/store'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { registerAllCommands } from './actions'
import { isEnabled, run } from './registry'

beforeAll(() => registerAllCommands())
const state = () => useDoc.getState().state
beforeEach(() => {
  useDoc.getState().setDocument(createDocument([schema.nodes.paragraph.create({}, schema.text('Dear '))]))
  useMailings.setState({ ...NO_LIST }); useUi.setState({ dialog: null })
})
const list = () => useMailings.setState({ list: newRecipientList({ fields: ['First Name'], rows: [['Ada'], ['Alan']] }), source: { name: 'people.csv', kind: 'file', sheet: null, sheets: [] }, count: 2, kind: 'letters' })
const protect = (mode: 'readOnly' | 'comments' | 'trackedChanges' | 'forms') => startProtection({ mode })(state(), useDoc.getState().dispatch)

describe('Mailings and Restrict Editing commands', () => {
  it('inserts a merge field and asks for fields before finishing', () => {
    list()
    run('mailings.finish'); expect(useUi.getState().dialog).toBeNull()
    run('mailings.insertField', 'First Name')
    let code = ''; state().doc.descendants(n => { if (n.type.name === 'field') code = String(n.attrs.instruction) })
    expect(code.trim()).toBe('MERGEFIELD First_Name')
    run('mailings.finish', 'files'); expect(useUi.getState().dialog).toMatchObject({ type: 'mergeFinish', to: 'files' })
  })
  it('greys editing commands by restriction', () => {
    expect(isEnabled('forms.insert', 'text')).toBe(true)
    protect('comments')
    expect([isEnabled('forms.insert', 'text'), isEnabled('mailings.addressBlock'), isEnabled('format.bold'), isEnabled('insert.comment')]).toEqual([false, false, false, true])
    expect(isEnabled('review.restrictEditing')).toBe(true)
  })
  it('keeps tracking on when only tracked changes are allowed', () => {
    protect('trackedChanges'); run('review.trackChanges')
    expect(docAttrs(state().doc).settings.trackChanges).toBe(true)
    expect(isEnabled('review.acceptAll')).toBe(false)
  })
  it('clears a form in one undo step', () => {
    core.insertContentControl('checkbox', { value: true })(state(), useDoc.getState().dispatch)
    expect(core.listControls(state().doc)[0].text).toBe('☒')
    run('forms.reset'); expect(core.listControls(state().doc)[0].text).toBe('☐')
    run('edit.undo'); expect(core.listControls(state().doc)[0].text).toBe('☒')
  })
})
