/** References tab: Citations & Bibliography and Index groups, and the extra Table of Contents and Captions buttons. */
import type { JSX } from 'react'
import { BookMarked, BookOpenText, Images, Library, Quote, RefreshCw, Tag, TextQuote, WholeWord } from 'lucide-react'
import { isEnabled } from '@renderer/commands/registry'
import { styleLabel } from '@core/refs/sources'
import { citationStyle } from '@renderer/commands/actions/references'
import { RButton, RDropdown, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { useLive } from '../commandState'
import * as menus from '../referenceMenus'

export const AddTextButton = (): JSX.Element => <RDropdown icon={WholeWord} label="Add Text" showLabel items={menus.addTextMenu} enabled={() => isEnabled('references.addText', 1)} title="Add the current paragraph to the table of contents" />

const SHORT: Record<string, string> = { apa: 'APA', mla: 'MLA', chicago: 'Chicago', 'chicago-notes': 'Chicago notes', harvard: 'Harvard', ieee: 'IEEE' }
export function CitationsGroup(): JSX.Element {
  const style = useLive(() => { const id = citationStyle(); return SHORT[id] ?? styleLabel(id) })
  return <RGroup label="Citations & Bibliography" icon={Quote} compact className="rb-keep-note">
    <RDropdown icon={Quote} label="Insert Citation" large items={menus.insertCitationMenu} enabled={() => isEnabled('references.insertCitation')} />
    <RStack>
      <RButton icon={Library} label="Manage Sources" command="references.manageSources" showLabel />
      <RDropdown icon={BookOpenText} label={`Style: ${style}`} showLabel items={menus.citationStyleMenu} enabled={() => isEnabled('references.citationStyle', 'apa')} title="Citation style" />
      <RDropdown icon={BookMarked} label="Bibliography" showLabel items={menus.bibliographyMenu} enabled={() => isEnabled('references.insertBibliography')} />
    </RStack>
  </RGroup>
}
export const FiguresButtons = (): JSX.Element => <>
  <RButton icon={Images} label="Insert Table of Figures" command="references.insertTableOfFigures" showLabel />
  <RButton icon={RefreshCw} label="Update Table" command="references.updateToc" showLabel />
</>
export function IndexGroup(): JSX.Element {
  return <RGroup label="Index" icon={TextQuote} compact>
    <RButton icon={Tag} label="Mark Entry" command="references.markIndexEntry" large />
    <RStack>
      <RButton icon={TextQuote} label="Insert Index" command="references.insertIndex" showLabel />
      <RButton icon={RefreshCw} label="Update Index" command="references.updateToc" showLabel />
    </RStack>
  </RGroup>
}
