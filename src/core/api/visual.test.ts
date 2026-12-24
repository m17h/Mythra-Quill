import { describe, expect, it } from 'vitest'
import type { Transaction } from 'prosemirror-state'
import { undo } from 'prosemirror-history'
import type { Node as PMNode } from 'prosemirror-model'
import { createEditorState } from '../model/state'
import { docAttrs, documentFromText } from '../model/document'
import { diagramSource, parseOutline, diagramImage } from '../model/diagram'
import { DEFAULT_THEME } from '../model/themes'
import { hasCover } from '../commands/covers'
import { executeTool, isReadTool, needsIcons, type IconLibrary, type ToolContext } from '.'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const icons: IconLibrary = { search: q => ['house', 'star'].filter(n => n.includes(q)), find: n => n === 'house' ? { name: 'house', node: [['path', { d: 'M3 10l9-7 9 7' }]] } : null }
function setup(text = 'Alpha beta') {
  let state = createEditorState(documentFromText(text))
  const sent: Transaction[] = []
  const ctx: ToolContext = { getState: () => state, dispatch: tr => { sent.push(tr); state = state.apply(tr) }, replaceDocument: () => {}, dirty: false, icons }
  const call = (name: string, args: unknown) => { const r = executeTool(ctx, name, args); state.doc.check(); return r }
  const find = (type: string): PMNode[] => { const out: PMNode[] = []; state.doc.descendants(n => { if (n.type.name === type) out.push(n) }); return out }
  const block = () => { let id = ''; state.doc.descendants(n => { if (!id && n.type.name === 'paragraph') id = n.attrs.id as string }); return id }
  return { call, find, block, sent, state: () => state, back: () => undo(state, tr => { state = state.apply(tr) }) }
}

describe('document_design', () => {
  it('lists the current design and applies themes, custom colours and fonts in one undo step', () => {
    const t = setup()
    const list = t.call('document_design', { action: 'list' }) as { themes: { name: string }[]; covers: unknown[]; hasCover: boolean }
    expect(isReadTool('document_design', { action: 'list' })).toBe(true); expect(list.themes.length).toBeGreaterThanOrEqual(10); expect(list.covers).toHaveLength(8); expect(list.hasCover).toBe(false)
    t.call('document_design', { action: 'theme', theme: 'harbor', colors: { accent1: '#123456' } })
    expect(docAttrs(t.state().doc).settings.theme).toMatchObject({ name: 'Harbor (custom)', colors: { accent1: '#123456' } })
    expect(t.sent).toHaveLength(1); t.back(); expect(docAttrs(t.state().doc).settings.theme ?? null).toBeNull()
    expect(() => t.call('document_design', { action: 'theme', theme: 'Nope' })).toThrow('Available')
    expect(() => t.call('document_design', { action: 'theme' })).toThrow('Give a theme')
  })
  it('sets, limits and removes page borders', () => {
    const t = setup(), id = t.state().doc.firstChild!.attrs.id
    t.call('document_design', { action: 'page_borders', section: id, borders: { style: 'double', width: 1.5, sides: ['top', 'bottom'], display: 'firstPage' } })
    expect(t.state().doc.firstChild!.attrs.pageBorders).toEqual({ offsetFrom: 'page', display: 'firstPage', top: { style: 'double', width: 1.5, color: '#000000', space: 24 }, bottom: { style: 'double', width: 1.5, color: '#000000', space: 24 } })
    t.call('document_design', { action: 'page_borders', borders: null }); expect(t.state().doc.firstChild!.attrs.pageBorders).toBeNull()
    expect(() => t.call('document_design', { action: 'page_borders', borders: { width: 99 } })).toThrow()
  })
  it('adds, replaces and removes a cover', () => {
    const t = setup()
    t.call('document_design', { action: 'cover', cover: 'horizon', title: 'Yearly Report' }); expect(t.state().doc.childCount).toBe(2)
    t.call('document_design', { action: 'cover', cover: 'bold', title: 'Second' }); expect(t.state().doc.childCount).toBe(2); expect(JSON.stringify(t.state().doc.firstChild!.toJSON())).toContain('Second')
    t.call('document_design', { action: 'remove_cover' }); expect(hasCover(t.state().doc)).toBe(false); expect(t.state().doc.textContent).toBe('Alpha beta')
    expect(() => t.call('document_design', { action: 'remove_cover' })).toThrow('no cover')
  })
})

describe('graphics', () => {
  it('inserts icons without replacing text, then recolours them', () => {
    const t = setup()
    expect(t.call('graphics', { action: 'search_icons', query: 'hou' })).toMatchObject({ icons: ['house'], total: 1 })
    t.call('graphics', { action: 'icon', name: 'house', target: { block: t.block() } })
    expect(t.state().doc.textContent).toBe('Alpha beta')
    expect(t.find('image')[0].attrs.source).toMatchObject({ kind: 'icon', name: 'house', color: DEFAULT_THEME.colors.accent1 })
    const target = { block: t.block(), start: 10 }
    t.call('graphics', { action: 'icon', update: true, color: '#FF0000', target })
    expect(t.find('image')).toHaveLength(1); expect(t.find('image')[0].attrs.source).toMatchObject({ name: 'house', color: '#ff0000' })
    expect(() => t.call('graphics', { action: 'icon', name: 'nothing' })).toThrow('search_icons')
    const read = JSON.stringify(t.call('read_blocks', {})); expect(read).toContain('#ff0000'); expect(read).not.toContain('M3 10l9')
  })
  it('knows when the icon library is needed, also inside a batch', () => {
    expect(needsIcons('graphics', { action: 'icon' })).toBe(true); expect(needsIcons('graphics', { action: 'diagram' })).toBe(false)
    expect(needsIcons('apply_operations', { operations: [{ tool: 'graphics', args: { action: 'icon' } }] })).toBe(true); expect(needsIcons('apply_operations', { operations: 'x' })).toBe(false)
  })
  it('creates and edits diagrams, WordArt, styles and effects, batched as one step', () => {
    const t = setup()
    t.call('apply_operations', { operations: [
      { tool: 'graphics', args: { action: 'diagram', layout: 'hierarchy', text: 'Boss\n\tTeam A\n\tTeam B', target: { block: t.block() } } },
      { tool: 'graphics', args: { action: 'word_art', text: 'Hello', style: 'gradient1', size: 48 } }] })
    expect(t.sent).toHaveLength(1)
    expect(t.find('shape')[0].attrs).toMatchObject({ text: 'Hello', textStyle: { size: 48 } })
    const target = { block: t.block(), start: 10 }
    t.call('graphics', { action: 'diagram', update: true, target, text: 'One\nTwo', layout: 'process', look: 'soft' })
    expect(t.find('image')[0].attrs.source).toMatchObject({ layout: 'process', style: 'soft', items: [{ text: 'One' }, { text: 'Two' }] })
    t.call('graphics', { action: 'style', target, style: 'roundedShadow' }); expect(t.find('image')[0].attrs.effects).toMatchObject({ cornerRadius: 10 })
    t.call('graphics', { action: 'effects', target, effects: { saturation: 40, shadow: null } })
    expect(t.find('image')[0].attrs.effects).toMatchObject({ cornerRadius: 10, saturation: 40 }); expect(t.find('image')[0].attrs.effects.shadow ?? null).toBeNull()
    expect(() => t.call('graphics', { action: 'style', target, style: 'nope' })).toThrow('Unknown picture style')
    expect(() => t.call('graphics', { action: 'order', target, move: 'toFront' })).toThrow('floating')
    expect(() => t.call('graphics', { action: 'effects', target: { block: t.block(), start: 0 }, effects: {} })).toThrow('inline offsets')
  })
  it('applies and clears text effects', () => {
    const t = setup(), target = { block: t.block(), find: 'beta' }
    t.call('graphics', { action: 'text_effect', target, glow: '#ff8800' }); const has = () => JSON.stringify(t.state().doc.toJSON()).includes('text_effect')
    expect(has()).toBe(true); t.call('graphics', { action: 'text_effect', target }); expect(has()).toBe(false)
  })
  it('accepts an SVG picture only when it is exactly what its source draws', () => {
    const t = setup(), image = diagramImage(diagramSource('process', parseOutline('A\nB'), DEFAULT_THEME))
    t.call('insert_object', { type: 'image', options: { ...image } }); expect(t.find('image')).toHaveLength(1)
    const evil = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')
    expect(() => t.call('insert_object', { type: 'image', options: { ...image, src: evil } })).toThrow('SVG')
    expect(() => t.call('insert_object', { type: 'image', options: { src: evil } })).toThrow('SVG')
    t.call('insert_object', { type: 'image', options: { src: PNG, width: 20, height: 20 } }); expect(t.find('image')).toHaveLength(2)
  })
})
