/**
 * Word-style ribbon: File (backstage) + Home / Insert / Design / Layout / References / Review / View,
 * plus contextual Table Design / Table Layout / Picture Format tabs. Collapsible (double-click a tab,
 * Ctrl+F1). The ribbon itself subscribes only to the active tab and to derived primitives ("in a table",
 * "selected object kind"); each control subscribes to the state it shows (toolbar/commandState.ts), so
 * plain typing re-renders nothing here. The body is an
 * AdaptiveRibbon: groups compact, drop labels and collapse to fit the window instead of scrolling (as in Cellar).
 */
import { useEffect, useMemo, type JSX } from 'react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { useDoc } from '@renderer/state/doc'
import { useUi, type RibbonTab } from '@renderer/state/ui'
import { isInTable } from '@core/commands'
import { selectedObject } from '@renderer/commands/actions/common'
import { run } from '@renderer/commands/registry'
import { HomeTab } from './tabs/HomeTab'
import { InsertTab } from './tabs/InsertTab'
import { DesignTab, LayoutTab, ReferencesTab, ReviewTab, ViewTab } from './tabs/OtherTabs'
import { MailingsTab } from './tabs/MailingsTab'
import { TableDesignTab, TableLayoutTab } from './tabs/ContextTabs'
import { ObjectFormatTab } from './tabs/ObjectTabs'
import { OutliningTab } from './tabs/OutliningTab'
import { useOutlineView } from '@renderer/editor/outlineView'
import { useFonts } from './fonts'
import { AdaptiveRibbon } from './AdaptiveRibbon'
import type { EditorState } from 'prosemirror-state'

export const MAIN_TABS: [RibbonTab, string][] = [['home', 'Home'], ['insert', 'Insert'], ['design', 'Design'], ['layout', 'Layout'], ['references', 'References'], ['mailings', 'Mailings'], ['review', 'Review'], ['view', 'View']]

type ContextGroup = { group: string; tabs: [RibbonTab, string][] }
/** Node type name of the selected image/shape/chart/equation, or null. A primitive the ribbon can subscribe to. */
export function selectedObjectKind(state: EditorState): string | null {
  return selectedObject(state)?.node.type.name ?? null
}
/** Contextual tab groups for "cursor in a table" and the selected object kind. */
export function contextualGroups(inTable: boolean, objectKind: string | null): ContextGroup[] {
  const out: ContextGroup[] = []
  if (inTable) out.push({ group: 'Table Tools', tabs: [['tableDesign', 'Table Design'], ['tableLayout', 'Layout']] })
  if (objectKind && objectKind !== 'equation') out.push({ group: objectKind === 'image' ? 'Picture Tools' : objectKind === 'chart' ? 'Chart Tools' : 'Drawing Tools', tabs: [['pictureFormat', objectKind === 'image' ? 'Picture Format' : objectKind === 'chart' ? 'Chart Format' : 'Shape Format']] })
  return out
}
/** Contextual tabs available for the current selection. */
export function contextualTabs(state: EditorState): ContextGroup[] {
  return contextualGroups(isInTable(state), selectedObjectKind(state))
}

export function Ribbon(): JSX.Element {
  const tab = useUi(s => s.ribbonTab)
  const collapsed = useUi(s => s.ribbonCollapsed)
  // Derived primitives: moving the caret within a table, or typing, does not re-render the ribbon.
  const inTable = useDoc(s => isInTable(s.state))
  const objectKind = useDoc(s => selectedObjectKind(s.state))
  useEffect(() => { void useFonts.getState().load() }, [])
  const outlining = useOutlineView(s => s.on)
  const ctx = useMemo((): ContextGroup[] => [...(outlining ? [{ group: 'Outline View', tabs: [['outlining', 'Outlining']] as [RibbonTab, string][] }] : []), ...contextualGroups(inTable, objectKind)], [inTable, objectKind, outlining])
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
    <div className="ribbon-tabs" role="tablist" aria-label="Ribbon" onKeyDown={onKey}>
      <button type="button" className="ribbon-file" onClick={() => run('app.backstage', 'info')} aria-haspopup="dialog">File</button>
      {MAIN_TABS.map(t => tabBtn(t))}
      {ctx.map(g => <div key={g.group} className="ribbon-ctx-group" aria-label={g.group}><span className="ribbon-ctx-label">{g.group}</span><div className="ribbon-ctx-tabs">{g.tabs.map(t => tabBtn(t, true))}</div></div>)}
      <span className="ribbon-tabs-spacer" />
      <button type="button" className="icon-btn ribbon-collapse" aria-label={collapsed ? 'Pin the ribbon' : 'Collapse the ribbon'} title={`${collapsed ? 'Pin the Ribbon' : 'Collapse the Ribbon'} (${navigator.platform.includes('Mac') ? '⌘⌥R' : 'Ctrl+F1'})`} onClick={() => run('view.toggleRibbon')}>
        {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      </button>
    </div>
    {/* A fresh measurement owner per tab prevents stale reductions or open group popups (as in Cellar). */}
    {!collapsed && <div className="ribbon-content">
      <AdaptiveRibbon key={active} label={active}>
        {active === 'home' && <HomeTab />}
        {active === 'insert' && <InsertTab />}
        {active === 'design' && <DesignTab />}
        {active === 'layout' && <LayoutTab />}
        {active === 'references' && <ReferencesTab />}
        {active === 'mailings' && <MailingsTab />}
        {active === 'review' && <ReviewTab />}
        {active === 'view' && <ViewTab />}
        {active === 'tableDesign' && <TableDesignTab />}
        {active === 'tableLayout' && <TableLayoutTab />}
        {active === 'pictureFormat' && <ObjectFormatTab />}
        {active === 'outlining' && <OutliningTab />}
      </AdaptiveRibbon>
    </div>}
  </div>
}
