/** Menus of the References tab's citation, contents and index controls. */
import * as core from '@core/commands'
import { headingFor } from '@core/refs/engine'
import type { MenuItem } from '@renderer/state/ui'
import { docState } from '@renderer/commands/focus'
import { citationStyle, documentSources } from '@renderer/commands/actions/references'

const m = (label: string, command: string, arg?: unknown, extra: Partial<MenuItem> = {}): MenuItem => ({ label, command, arg, ...extra })
const sep: MenuItem = { separator: true }
const short = (s: string) => s.length > 70 ? `${s.slice(0, 69)}…` : s

export function insertCitationMenu(): MenuItem[] {
  const list = documentSources().map(s => ({ tag: s.tag, label: core.sourceLabel(s) })).sort((a, b) => a.label.localeCompare(b.label))
  return [
    ...(list.length ? [{ label: 'Sources in This Document', heading: true }, ...list.slice(0, 15).map(s => m(short(s.label), 'references.insertCitation', s.tag)), ...(list.length > 15 ? [m(`All ${list.length} Sources…`, 'references.insertCitation')] : []), sep, m('Citation with Pages, Prefix or Suffix…', 'references.insertCitation')] : []),
    m('Add New Source…', 'references.newSource'), m('Add New Placeholder…', 'references.newPlaceholder')
  ]
}
export function citationStyleMenu(): MenuItem[] {
  const now = citationStyle()
  return [...(core.isForeignStyle(now) ? [{ label: `${core.styleLabel(now)} (from Word)`, checked: true, disabled: true }] : []), ...core.BIB_STYLES.map(s => m(s.label, 'references.citationStyle', s.id, { checked: s.id === now }))]
}
export function bibliographyMenu(): MenuItem[] {
  const own = headingFor(citationStyle()), titles = [own, ...['Bibliography', 'References', 'Works Cited'].filter(t => t !== own)]
  return [{ label: 'Built-In', heading: true }, ...titles.map(t => m(t, 'references.insertBibliography', t)), sep, m('Insert Bibliography without a Heading', 'references.insertBibliography', 'none')]
}
export function addTextMenu(): MenuItem[] {
  const style = core.paragraphAt(docState())?.node.attrs.styleId as string | undefined
  return [m('Do Not Show in Table of Contents', 'references.addText', 0, { checked: !/^Heading[1-3]$/.test(style ?? '') }), ...[1, 2, 3].map(l => m(`Level ${l}`, 'references.addText', l, { checked: style === `Heading${l}` }))]
}
