/**
 * KeyTips: Alt shows a letter on every tab, then on every control of the chosen tab. Letters come from what is
 * on screen (labels of the ribbon's controls), so new groups take part by themselves.
 */
import { create } from 'zustand'
import { useUi } from '@renderer/state/ui'
import { assignLetters, MAIN_PART, TOP_LETTERS, wordLetters } from './letters'

export type TipLevel = 'top' | 'tab' | 'group' | 'backstage'
export interface Tip { code: string; el: HTMLElement; disabled: boolean }
interface KeyTipState { level: TipLevel | null; typed: string; tips: Tip[] }
export const useKeyTips = create<KeyTipState>(() => ({ level: null, typed: '', tips: [] }))

const shown = (el: HTMLElement): boolean => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }
const nameOf = (el: HTMLElement): string => (el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? el.textContent ?? '').trim()
const isDisabled = (el: HTMLElement): boolean => (el as HTMLButtonElement).disabled === true

function tipsFor(els: HTMLElement[], names: string[], fixed: (name: string) => string | undefined): Tip[] {
  return assignLetters(names, fixed).flatMap((code, i) => code ? [{ code, el: els[i], disabled: isDisabled(els[i]) }] : [])
}

function topTips(): Tip[] {
  const qat = [...document.querySelectorAll<HTMLElement>('.qat .icon-btn:not(.qat-more)')].filter(shown)
  const rest = [...document.querySelectorAll<HTMLElement>('.qat-more, .titlebar-search, .ribbon-claude-btn, .ribbon-file, .ribbon-tab, .ribbon-collapse')].filter(shown)
  const names = rest.map(el => el.matches('.ribbon-claude-btn') ? 'Claude' : el.matches('.titlebar-search') ? 'Search commands' : el.dataset.tab === 'tableLayout' ? 'Table Layout' : nameOf(el))
  return [...qat.slice(0, 9).map((el, i) => ({ code: String(i + 1), el, disabled: isDisabled(el) })), ...tipsFor(rest, names, n => TOP_LETTERS[n])]
}

/** The controls of a ribbon tab (or of one collapsed group's pop-up) that get a letter. */
function controlTips(root: ParentNode, tab: string): Tip[] {
  const els: HTMLElement[] = [], names: string[] = []
  const wanted = (n: string): string | undefined => wordLetters(tab, n)
  for (const el of root.querySelectorAll<HTMLElement>('button, input, select')) {
    if (!shown(el) || el.tabIndex < 0 || el.closest('.rb-gallery-items') || el.matches('.cp-native, .rb-combo-arrow, .rb-gallery-scroll button:not(.rb-gallery-more)')) continue
    let name = nameOf(el)
    const split = el.closest('.rb-split')
    if (split) {
      const main = split.querySelector<HTMLElement>('.rb-split-main'), label = main ? nameOf(main) : name
      const useMain = MAIN_PART.has(label)
      // The part without Word's letter still gets one when it does something the menu does not.
      if ((el === main) === useMain) name = label
      else if (useMain) name = `${label} options`
      else continue
    }
    if (el.matches('.rb-group-trigger')) name = `${name} group`
    if (!name) continue
    els.push(el); names.push(name)
  }
  return tipsFor(els, names, wanted)
}
const tabRoot = (): HTMLElement | null => document.querySelector('.ribbon-body')
const groupRoot = (): HTMLElement | null => document.querySelector('.rb-group-layer:not([inert]) .rb-group-popup')

function tipsAt(level: TipLevel): Tip[] {
  if (level === 'top') return topTips()
  if (level === 'backstage') { const els = [...document.querySelectorAll<HTMLElement>('.bs-nav button')].filter(shown); return tipsFor(els, els.map(nameOf), n => wordLetters('backstage', n)) }
  const root = level === 'group' ? groupRoot() : tabRoot()
  return root ? controlTips(root, document.querySelector<HTMLElement>('.ribbon-tab.active')?.dataset.tab ?? 'home') : []
}

/** Set when Alt opened a collapsed ribbon: it folds again when the tips go away. */
let refold = false
export function endKeyTips(): void {
  if (useKeyTips.getState().level) useKeyTips.setState({ level: null, typed: '', tips: [] })
  if (refold) { refold = false; useUi.getState().set({ ribbonCollapsed: true }) }
}
function show(level: TipLevel): void {
  const tips = tipsAt(level)
  if (tips.length) useKeyTips.setState({ level, typed: '', tips }); else endKeyTips()
}
/** Shows a level once React has drawn it. */
function showSoon(level: TipLevel): void {
  useKeyTips.setState({ level, typed: '', tips: [] })
  requestAnimationFrame(() => requestAnimationFrame(() => { if (useKeyTips.getState().level === level) show(level) }))
}
export function startKeyTips(): void {
  const ui = useUi.getState()
  if (document.querySelector('.modal-backdrop:not(.modeless), .cmd-search-layer, .start-screen, .help-layer')) return
  if (ui.menu || ui.popup) ui.set({ menu: null, popup: null })
  show(ui.backstage ? 'backstage' : groupRoot() ? 'group' : 'top')
}

function activate(tip: Tip): void {
  const { level } = useKeyTips.getState(), el = tip.el
  if (tip.disabled) { useKeyTips.setState({ typed: '' }); return }
  if (level === 'top') {
    if (el.matches('.ribbon-file')) { el.click(); showSoon('backstage'); return }
    if (el.matches('.ribbon-tab')) {
      if (useUi.getState().ribbonCollapsed) { useUi.getState().set({ ribbonCollapsed: false }); refold = true }
      el.click(); showSoon('tab'); return
    }
  }
  if (el.matches('.rb-group-trigger')) { el.click(); showSoon('group'); return }
  if (level === 'backstage' && /^(Info|New|Open|Export|Print|Options)$/.test(nameOf(el))) { el.click(); endKeyTips(); requestAnimationFrame(() => document.querySelector<HTMLElement>('.bs-main button:not(:disabled), .bs-main input')?.focus()); return }
  const wasFolded = refold
  refold = false
  endKeyTips()
  if (el.matches('input:not([type="checkbox"]), select')) { el.focus(); if (el instanceof HTMLInputElement) el.select() } else {
    el.click()
    // A gallery takes the focus so the arrow keys and Tab work in it; menus focus themselves.
    if (useUi.getState().popup) setTimeout(() => document.querySelector<HTMLElement>('.popup button:not(:disabled), .popup input')?.focus(), 60)
  }
  if (wasFolded) setTimeout(() => { if (!useUi.getState().menu && !useUi.getState().popup) useUi.getState().set({ ribbonCollapsed: true }) }, 0)
}

/** A key pressed while tips are showing. Returns false for keys that should end the tips and act normally. */
export function keyTipKey(key: string): boolean {
  const { level, typed, tips } = useKeyTips.getState()
  if (!level) return false
  if (key === 'Escape') {
    if (typed) useKeyTips.setState({ typed: '' })
    else if (level === 'group') { document.querySelector<HTMLElement>('.rb-group-trigger[aria-expanded="true"]')?.click(); showSoon('tab') }
    else if (level === 'tab') show('top')
    else endKeyTips()
    return true
  }
  if (key === 'Backspace') { useKeyTips.setState({ typed: typed.slice(0, -1) }); return true }
  if (key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Tab' || key === 'Enter') {
    endKeyTips()
    const first = level === 'top' ? document.querySelector<HTMLElement>('.ribbon-tab.active') : tips[0]?.el
    first?.focus()
    return true
  }
  if (key.length !== 1) return key === 'Shift'
  const next = typed + key.toUpperCase(), left = tips.filter(t => t.code.startsWith(next))
  if (!left.length) return true
  const hit = left.find(t => t.code === next)
  if (hit) activate(hit); else useKeyTips.setState({ typed: next })
  return true
}

/** Alt pressed and released by itself starts or ends the tips; Alt+letter goes straight to that tab (Alt+H). */
export function installKeyTips(mac: boolean, openMenuBar: () => void = () => {}): () => void {
  let alone = false
  const down = (e: KeyboardEvent): void => {
    const active = Boolean(useKeyTips.getState().level)
    if (e.key === 'Alt' && !mac && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
      if (!e.repeat) alone = true
      e.preventDefault()
      return
    }
    alone = false
    if (active && e.key === 'F10') { e.preventDefault(); e.stopImmediatePropagation(); endKeyTips(); openMenuBar(); return }
    if (active && !e.ctrlKey && !e.metaKey) {
      if (keyTipKey(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); return }
      endKeyTips()
      return
    }
    if (active) { endKeyTips(); return }
    // Alt+H: only letters that are a tab's, never AltGr (it types characters) or numpad codes.
    if (!mac && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.getModifierState('AltGraph') && /^Key[A-Z]$/.test(e.code) && e.key.length === 1) {
      const code = e.key.toUpperCase()
      if (code === 'Q' || useUi.getState().dialog) return
      startKeyTips()
      if (useKeyTips.getState().level && useKeyTips.getState().tips.some(t => t.code.startsWith(code))) { e.preventDefault(); e.stopImmediatePropagation(); keyTipKey(code) } else endKeyTips()
    }
  }
  const up = (e: KeyboardEvent): void => {
    if (e.key !== 'Alt' || mac) return
    if (alone) { e.preventDefault(); if (useKeyTips.getState().level) endKeyTips(); else startKeyTips() }
    alone = false
  }
  const cancel = (): void => { alone = false; endKeyTips() }
  window.addEventListener('keydown', down, true); window.addEventListener('keyup', up, true)
  window.addEventListener('mousedown', cancel, true); window.addEventListener('wheel', cancel, { capture: true, passive: true })
  window.addEventListener('blur', cancel); window.addEventListener('resize', cancel)
  return () => {
    window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true)
    window.removeEventListener('mousedown', cancel, true); window.removeEventListener('wheel', cancel, true)
    window.removeEventListener('blur', cancel); window.removeEventListener('resize', cancel)
  }
}
