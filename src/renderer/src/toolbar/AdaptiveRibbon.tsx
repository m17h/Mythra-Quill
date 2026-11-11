/**
 * Adaptive ribbon (same pattern as Cellar's toolbar/AdaptiveRibbon.tsx). The body measures every group in four
 * reductions (full / compact / icons / collapsed) on an offscreen DOM clone and picks the widest layout that
 * fits (see ribbonFit.ts), so a tab never scrolls horizontally. Collapsed groups become a single button that
 * opens the whole group in a popover.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { ChevronDown, SquareArrowOutDownRight } from 'lucide-react'
import { onCommand, run } from '@renderer/commands/registry'
import { useUi } from '@renderer/state/ui'
import { usePresence } from '@renderer/motion/presence'
import { FloatingLayer } from './FloatingLayer'
import { tip, type Icon } from './controls'
import { fitRibbon, type GroupWidths, type Reduction } from './ribbonFit'

const FitContext = createContext<Record<string, Reduction>>({})

/** Transient layers opened from inside a group popup. They are portals, so DOM containment can't see them. */
const CHILD_LAYERS = '.floating-layer:not(.rb-group-layer), .menu, .popup, .rb-combo-list'

/** Clone DOM, not React trees: measuring never mounts duplicate stores, effects or popovers. */
export function AdaptiveRibbon({ children, label }: { children: ReactNode; label?: string }): JSX.Element {
  const body = useRef<HTMLDivElement>(null)
  const [modes, setModes] = useState<Record<string, Reduction>>({})
  useLayoutEffect(() => {
    const el = body.current!
    const measure = () => {
      const probe = el.cloneNode(true) as HTMLDivElement
      probe.removeAttribute('role')
      probe.removeAttribute('aria-label')
      probe.className = 'ribbon-measure'
      probe.inert = true
      probe.setAttribute('aria-hidden', 'true')
      document.body.appendChild(probe)
      const nodes = Array.from(probe.children) as HTMLElement[]
      const groups: GroupWidths[] = nodes.map((group) => ({
        id: group.dataset.group!, full: 0, compact: 0, icons: 0, collapsed: 0,
        canCompact: group.dataset.compact === 'true' || group.dataset.gallery === 'true', priority: Number(group.dataset.priority)
      }))
      // Batch writes then reads: four offscreen layout passes, not four per group.
      for (const mode of ['full', 'compact', 'icons', 'collapsed'] as const) {
        nodes.forEach((group) => { group.dataset.reduction = mode })
        nodes.forEach((group, i) => { groups[i][mode] = group.getBoundingClientRect().width })
      }
      probe.remove()
      const style = getComputedStyle(el)
      // Two spare pixels absorb fractional font metrics / device scale rounding.
      const available = el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) - 2
      const fit = fitRibbon(groups, available)
      const next = Object.fromEntries(groups.map((g, i) => [g.id, fit[i]]))
      setModes((old) => JSON.stringify(old) === JSON.stringify(next) ? old : next)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(el)
    // Observe natural-content changes (labels that follow the selection, conditional commands), not our own modes.
    const mutations = new MutationObserver(measure)
    mutations.observe(el, { childList: true, subtree: true, characterData: true })
    let disposed = false
    void document.fonts?.ready.then(() => { if (!disposed) measure() })
    return () => { disposed = true; observer?.disconnect(); mutations.disconnect() }
  }, [])
  return <FitContext value={modes}><div className="ribbon-body" ref={body} role="tabpanel" aria-label={label}>{children}</div></FitContext>
}

/** Group caption with Quill's optional dialog launcher (bottom-right arrow). */
function GroupLabel(props: { label: string; launcher?: string; launcherArg?: unknown }): JSX.Element {
  return <div className="rb-group-label"><span>{props.label}</span>
    {props.launcher && <button type="button" className="rb-launcher" aria-label={`${props.label} settings`} title={tip(`${props.label} Settings`, props.launcher)} onMouseDown={e => e.preventDefault()} onClick={() => run(props.launcher!, props.launcherArg)}><SquareArrowOutDownRight size={10} /></button>}
  </div>
}

/**
 * A ribbon group that participates in fitting. `priority`: larger values collapse first (primary editing groups
 * use -1). `compact`: large buttons may restack into three small rows. `gallery`: the group's gallery may show
 * fewer tiles before the group collapses.
 */
export function AdaptiveGroup(props: { label: string; icon: Icon; compact?: boolean; gallery?: boolean; priority?: number; launcher?: string; launcherArg?: unknown; className?: string; children: ReactNode }): JSX.Element {
  const reduction = useContext(FitContext)[props.label] ?? 'full'
  const [open, setOpen] = useState(false)
  const isOpen = useRef(open)
  isOpen.current = open
  const anchor = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const dismissalEvent = useRef<Event | null>(null)
  const { mounted, closing } = usePresence(open)
  // FloatingLayer's outside/scroll handlers use DOM containment. Child palettes, menus and comboboxes
  // are portals, so keep their parent group alive until they execute a command or dismiss.
  // Register at group mount, before any of those transient layers register their own listeners.
  useEffect(() => {
    const record = (event: Event) => {
      dismissalEvent.current = event
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isOpen.current) return
      // Consume before global editor/popup Escape handlers can steal the restored focus.
      event.preventDefault()
      event.stopImmediatePropagation()
      setOpen(false)
      const ui = useUi.getState()
      if (ui.menu || ui.popup) ui.set({ menu: null, popup: null })
      anchor.current?.focus()
    }
    window.addEventListener('mousedown', record, true)
    window.addEventListener('scroll', record, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', record, true)
      window.removeEventListener('scroll', record, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [])
  const close = () => {
    // eventPhase becomes NONE after dispatch; stale pointer events must not suppress Escape/resize.
    const event = dismissalEvent.current
    const target = event?.eventPhase ? event.target : null
    if (target instanceof Element && target.closest(CHILD_LAYERS)) return
    setOpen(false)
    if (popup.current?.contains(document.activeElement) || document.activeElement?.closest('.floating-layer:not(.rb-group-layer)')) anchor.current?.focus()
  }
  useEffect(() => { if (open) return onCommand(() => setOpen(false)) }, [open])
  useLayoutEffect(() => {
    const active = document.activeElement
    if (reduction === 'collapsed' && content.current?.contains(active)) anchor.current?.focus()
    else if (reduction !== 'collapsed' && (popup.current?.contains(active) || active === anchor.current)) {
      content.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus()
    }
    setOpen(false)
  }, [reduction])
  useLayoutEffect(() => {
    if (!open) return
    const focusFirst = () => popup.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus()
    focusFirst()
    if (popup.current?.contains(document.activeElement) || typeof requestAnimationFrame === 'undefined') return
    // FloatingLayer stays visibility:hidden until it has positioned itself (after this commit), and hidden
    // elements can't take focus, so retry once it is visible.
    const frame = requestAnimationFrame(focusFirst)
    return () => cancelAnimationFrame(frame)
  }, [open])
  const I = props.icon
  return (
    <div className={`rb-group rb-adaptive-group ${props.className ?? ''}`} role="group" aria-label={props.label} data-group={props.label} data-reduction={reduction} data-compact={!!props.compact} data-gallery={props.gallery ? 'true' : undefined} data-priority={props.priority ?? 0}>
      <div className="rb-group-body" ref={content}>{props.children}</div>
      <GroupLabel label={props.label} launcher={props.launcher} launcherArg={props.launcherArg} />
      <button ref={anchor} type="button" className="rb-btn rb-large rb-group-trigger" title={props.label} aria-label={props.label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true) } }}>
        <I size={22} strokeWidth={1.75} /><span className="rb-label">{props.label}</span><ChevronDown size={10} className="rb-caret" />
      </button>
      {mounted && <FloatingLayer anchor={anchor} onClose={close} className="rb-group-layer" maxHeight={360} closing={closing}>
        <div ref={popup} className={`rb-group-popup ${props.className ?? ''}`} role="dialog" aria-label={props.label}>
          <div className="rb-group-body">{props.children}</div><GroupLabel label={props.label} launcher={props.launcher} launcherArg={props.launcherArg} />
        </div>
      </FloatingLayer>}
    </div>
  )
}
