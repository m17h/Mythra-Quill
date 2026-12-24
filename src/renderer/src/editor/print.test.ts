// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lockPrintLayout, preparePrint } from './print'

vi.mock('./pagination', () => ({ whenPaginated: () => Promise.resolve() }))
vi.mock('./render', () => ({ whenEquationsReady: () => Promise.resolve() }))

const canvas = (sections: string, height: number) => {
  document.body.innerHTML = `<div class="q-canvas"><div class="q-editor">${sections}</div></div>`
  document.querySelector('.q-editor')!.getBoundingClientRect = () => ({ height }) as DOMRect
}
const section = (index: number, cls = '', h = 1056) => `<section class="q-section ${cls}" data-index="${index}" data-page-height="${h}" style="width: 816px"></section>`
const css = () => document.getElementById('q-print-pages')!.textContent!
let restore = () => {}
const prepare = async () => { restore = await preparePrint(); lockPrintLayout() }
afterEach(() => { restore(); document.body.innerHTML = '' })

describe('print layout', () => {
  it('gives sections of one paper size the same page name, so continuous sections stay on their page', async () => {
    canvas(section(0) + section(1, 'q-sec-continuous') + section(2, '', 612), 3000); await prepare()
    expect(css()).toMatch(/data-index="0"\] \{ page: q-size-0; \}[\s\S]*data-index="1"\] \{ page: q-size-0; \}[\s\S]*data-index="2"\] \{ page: q-size-1; \}/)
    expect(css()).not.toContain('contain: size') // two paper sizes need Chromium's own page breaks
  })
  it('prints documents with columns as whole pages, without an extra page from rounding', async () => {
    canvas(section(0) + section(1, 'q-sec-continuous q-sec-columns'), 2112.05); await prepare()
    expect(css()).toContain('contain: size; height: 2112px')
    restore(); expect(document.getElementById('q-print-pages')).toBeNull()
  })
  it('leaves ordinary documents to normal page breaking', async () => { canvas(section(0), 2112); await prepare(); expect(css()).not.toContain('contain: size') })
})
