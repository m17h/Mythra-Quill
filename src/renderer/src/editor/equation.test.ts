// @vitest-environment jsdom
/** KaTeX is a lazy chunk: equations show their LaTeX until it loads, then typeset and ask for a relayout. */
import { describe, expect, it } from 'vitest'
import { renderEquation, loadKatex, whenEquationsReady } from './render'
import { onRelayoutRequest } from './events'

describe('lazy equation rendering', () => {
  it('renders the LaTeX source first, then typesets once KaTeX has loaded', async () => {
    let relayouts = 0
    const off = onRelayoutRequest(() => { relayouts++ })
    const el = document.createElement('span')
    renderEquation(el, 'x^2', false)
    expect(el.classList.contains('q-equation')).toBe(true)
    expect(el.classList.contains('q-equation-loading')).toBe(true)
    expect(el.textContent).toBe('x^2')
    await whenEquationsReady()
    expect(el.classList.contains('q-equation-loading')).toBe(false)
    expect(el.querySelector('.katex')).toBeTruthy()
    expect(relayouts).toBeGreaterThan(0)
    off()
    // Once loaded, rendering is synchronous.
    const display = document.createElement('div')
    renderEquation(display, '\\frac{a}{b}', true)
    expect(display.classList.contains('q-equation-display')).toBe(true)
    expect(display.querySelector('.katex-display')).toBeTruthy()
    expect(await loadKatex()).toBe(await loadKatex())
  })
})
