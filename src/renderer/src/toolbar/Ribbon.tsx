/**
 * Word-style ribbon: File (backstage) + Home / Insert / Design / Layout / References / Review / View,
 * plus contextual Table Design / Table Layout / Picture Format tabs. Collapsible (double-click a tab,
 * Ctrl+F1). State-reflecting: re-renders on every document transaction (useDoc tick).
 */
import { useEffect, type JSX } from 'react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { useDoc } from '@renderer/state/doc'
import { useUi, type RibbonTab } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { useSettings } from '@renderer/state/settings'
import { isInTable } from '@core/commands'
import { selectedObject } from '@renderer/commands/actions/common'
import { run } from '@renderer/commands/registry'
import { HomeTab } from './tabs/HomeTab'
import { InsertTab } from './tabs/InsertTab'
import { DesignTab, LayoutTab, ReferencesTab, ReviewTab, ViewTab } from './tabs/OtherTabs'
import { PictureFormatTab, TableDesignTab, TableLayoutTab } from './tabs/ContextTabs'
import { useFonts } from './fonts'
import type { EditorState } from 'prosemirror-state'

export const MAIN_TABS: [RibbonTab, string][] = [['home', 'Home'], ['insert', 'Insert'], ['design', 'Design'], ['layout', 'Layout'], ['references', 'References'], ['review', 'Review'], ['view', 'View']]

/** Contextual tabs available for the current selection. */
export function contextualTabs(state: EditorState): { group: string; tabs: [RibbonTab, string][] }[] {
  const out: { group: string; tabs: [RibbonTab, string][] }[] = []
  if (isInTable(state)) out.push({ group: 'Table Tools', tabs: [['tableDesign', 'Table Design'], ['tableLayout', 'Layout']] })
  const obj = selectedObject(state)
  if (obj && obj.node.type.name !== 'equation') out.push({ group: obj.node.type.name === 'image' ? 'Picture Tools' : obj.node.type.name === 'chart' ? 'Chart Tools' : 'Drawing Tools', tabs: [['pictureFormat', obj.node.type.name === 'image' ? 'Picture Format' : 'Shape Format']] })
  return out
}

/**
 * The ribbon rows scroll horizontally on narrow windows but must never scroll vertically: overflow-y:hidden
 * boxes can still be scrolled by focus()/scrollIntoView(), which would shift the ribbon content up.
 */
export function pinVertical(e: { currentTarget: HTMLElement }): void { if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0 }

export function Ribbon(): JSX.Element {
  const tab = useUi(s => s.ribbonTab)
  const collapsed = useUi(s => s.ribbonCollapsed)
  const state = useDoc(s => s.state)
  useDoc(s => s.tick)
  useUi(s => s.painter); useUi(s => s.rightPane); useUi(s => s.showNavigation); useUi(s => s.showClaude);
  useEditorView(s => s.mode); useEditorView(s => s.showMarks); useEditorView(s => s.showRuler); useEditorView(s => s.zoom)
  useSettings(s => s.unit)
  useEffect(() => { void useFonts.getState().load() }, [])
  const ctx = contextualTabs(state)
  const ctxIds = ctx.flatMap(g => g.tabs.map(t => t[0]))
  const active: RibbonTab = MAIN_TABS.some(t => t[0] === tab) || ctxIds.includes(tab) ? tab : 'home'
  const select = (id: RibbonTab) => useUi.getState().set({ ribbonTab: id, ...(collapsed ? {} : {}) })
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const all: RibbonTab[] = [...MAIN_TABS.map(t => t[0]), ...ctxIds]
    const i = all.indexOf(active)
    const next = all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]
    select(next)
    requestAnimationFrame(() => (document.querySelector(`[data-tab="${next}"]`) as HTMLElement | null)?.focus())
  }
  const tabBtn = ([id, label]: [RibbonTab, string], contextual = false) => <button key={id} type="button" role="tab" data-tab={id} aria-selected={active === id} tabIndex={active === id ? 0 : -1}
    className={`ribbon-tab ${active === id ? 'active' : ''} ${contextual ? 'contextual' : ''}`}
    onClick={() => { if (collapsed && active === id) useUi.getState().set({ ribbonCollapsed: false }); select(id) }}
    onDoubleClick={() => useUi.getState().set({ ribbonCollapsed: !collapsed })}>{label}</button>
  return <div className={`ribbon ${collapsed ? 'collapsed' : ''}`}>
    <div className="ribbon-tabs" role="tablist" aria-label="Ribbon" onKeyDown={onKey} onScroll={pinVertical}>
      <button type="button" className="ribbon-file" onClick={() => run('app.backstage', 'info')} aria-haspopup="dialog">File</button>
      {MAIN_TABS.map(t => tabBtn(t))}
      {ctx.map(g => <div key={g.group} className="ribbon-ctx-group" aria-label={g.group}><span className="ribbon-ctx-label">{g.group}</span><div className="ribbon-ctx-tabs">{g.tabs.map(t => tabBtn(t, true))}</div></div>)}
      <span className="ribbon-tabs-spacer" />
      <button type="button" className="icon-btn ribbon-collapse" aria-label={collapsed ? 'Pin the ribbon' : 'Collapse the ribbon'} title={`${collapsed ? 'Pin the Ribbon' : 'Collapse the Ribbon'} (${navigator.platform.includes('Mac') ? '⌘⌥R' : 'Ctrl+F1'})`} onClick={() => run('view.toggleRibbon')}>
        {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      </button>
    </div>
    {!collapsed && <div className="ribbon-body" role="tabpanel" aria-label={active} onScroll={pinVertical} onWheel={e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY }}>
      {active === 'home' && <HomeTab />}
      {active === 'insert' && <InsertTab />}
      {active === 'design' && <DesignTab />}
      {active === 'layout' && <LayoutTab />}
      {active === 'references' && <ReferencesTab />}
      {active === 'review' && <ReviewTab />}
      {active === 'view' && <ViewTab />}
      {active === 'tableDesign' && <TableDesignTab />}
      {active === 'tableLayout' && <TableLayoutTab />}
      {active === 'pictureFormat' && <PictureFormatTab />}
    </div>}
  </div>
}
