// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import * as core from '@core/commands'
import { createEditorState } from '@core/model/state'
import { docAttrs, documentFromText } from '@core/model/document'
import { styleSetCommand, STYLE_SETS } from './actions/layout'
describe('style sets', () => {
  it('apply in one step and still follow the theme', () => {
    for (const key of Object.keys(STYLE_SETS)) {
      let s = createEditorState(documentFromText('Text')), steps = 0
      styleSetCommand(key)(s, tr => { steps++; s = s.apply(tr) }); expect(steps).toBe(1)
      const run = (id: string) => docAttrs(s.doc).styles.styles.find(x => x.id === id)!.run!
      expect(run('Normal').fontFamily).toBe(STYLE_SETS[key].body); expect(run('Heading1').fontFamily).toBe(STYLE_SETS[key].heading)
      core.applyTheme(core.themeByName('Scholar'))(s, tr => { s = s.apply(tr) })
      expect(run('Normal').fontFamily).toBe('Garamond'); expect(run('Heading1').fontFamily).toBe('Garamond')
      if (key === 'modern') expect(run('Heading1').color).toBe('#7b2d3a')
    }
  })
})
