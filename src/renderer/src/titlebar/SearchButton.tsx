/** The search box in the title bar (opens command search). */
import type { JSX } from 'react'
import { Search } from 'lucide-react'
import { shortcutLabel } from '@renderer/state/ui'
import { shortcutFor, useShortcuts } from '@renderer/commands/shortcuts'
import { openCommandSearch } from '@renderer/search/store'
import '@renderer/search/search.css'

export function SearchButton(): JSX.Element {
  useShortcuts()
  const keys = shortcutFor('app.search')
  return <button type="button" className="titlebar-search" aria-label="Search commands" title={`Search commands, styles and text${keys ? ` (${shortcutLabel(keys)})` : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => openCommandSearch()}>
    <Search size={13} /><span>Search</span>{keys && <kbd>{shortcutLabel(keys)}</kbd>}</button>
}
