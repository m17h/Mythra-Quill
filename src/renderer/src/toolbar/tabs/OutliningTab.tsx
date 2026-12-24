/** Outlining tab (shown in Outline view) and the View tab's added groups. */
import type { JSX } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookCopy, ChevronsLeft, ChevronsRight, Columns2, Focus, Grid2x2, LayoutGrid, ListTree, Minus, Moon, Move, Plus, SquareStack, SquarePlus, X } from 'lucide-react'
import { RButton, RCheck, RDropdown, RRow, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { useLive } from '../commandState'
import { currentLevel } from '@renderer/commands/actions/views'
import { useOutlineView } from '@renderer/editor/outlineView'
import { run } from '@renderer/commands/registry'
import type { MenuItem } from '@renderer/state/ui'

export const outlineLevelMenu = (): MenuItem[] => {
  const cur = currentLevel()
  return [...Array.from({ length: 9 }, (_, i): MenuItem => ({ label: `Level ${i + 1}`, command: 'outline.setLevel', arg: i + 1, checked: cur === i + 1 })), { separator: true }, { label: 'Body Text', command: 'outline.setLevel', arg: 0, checked: cur === 0 }]
}
const showLevelMenu = (): MenuItem[] => {
  const cur = useOutlineView.getState().level
  return [...Array.from({ length: 9 }, (_, i): MenuItem => ({ label: `Level ${i + 1}`, command: 'outline.showLevel', arg: i + 1, checked: cur === i + 1 })), { separator: true }, { label: 'All Levels', command: 'outline.showLevel', arg: 0, checked: cur === 0 }]
}

export function OutliningTab(): JSX.Element {
  const level = useLive(currentLevel), shown = useOutlineView(s => s.level)
  return <>
    <RGroup label="Outline Tools" icon={ListTree} priority={-1}>
      <RStack>
        <RRow>
          <RButton icon={ChevronsLeft} label="Promote to Heading 1" command="outline.toHeading1" />
          <RButton icon={ArrowLeft} label="Promote" command="outline.promote" />
          <RDropdown label="Outline Level" items={outlineLevelMenu}><span className="rb-label">{level ? `Level ${level}` : 'Body Text'}</span></RDropdown>
          <RButton icon={ArrowRight} label="Demote" command="outline.demote" />
          <RButton icon={ChevronsRight} label="Demote to Body Text" command="outline.toBody" />
        </RRow>
        <RRow>
          <RButton icon={ArrowUp} label="Move Up" command="outline.moveUp" />
          <RButton icon={ArrowDown} label="Move Down" command="outline.moveDown" />
          <RButton icon={Plus} label="Expand" command="outline.expand" />
          <RButton icon={Minus} label="Collapse" command="outline.collapse" />
        </RRow>
      </RStack>
      <RStack>
        <RDropdown label="Show Level" items={showLevelMenu}><span className="rb-label">Show: {shown ? `Level ${shown}` : 'All Levels'}</span></RDropdown>
        <RCheck label="Show Text Formatting" command="outline.formatting" />
        <RCheck label="Show First Line Only" command="outline.firstLine" />
      </RStack>
    </RGroup>
    <RGroup label="Close" icon={X} priority={-1}>
      <RButton icon={X} label="Close Outline View" large onClick={() => run('view.printLayout')} />
    </RGroup>
  </>
}

/** View tab: views that go beyond Word's basic three. */
export function MoreViewsGroup(): JSX.Element {
  return <RGroup label="Immersive" icon={Focus} priority={-1}>
    <RButton icon={Focus} label="Focus Mode" command="view.focusMode" large />
    <RButton icon={LayoutGrid} label="Multiple Pages" command="view.multiplePages" large />
    <RButton icon={Moon} label="Dark Page" command="view.darkPage" large />
  </RGroup>
}
export function WindowGroup({ children }: { children?: JSX.Element | false }): JSX.Element {
  return <RGroup label="Window" icon={SquareStack}>
    <RButton icon={SquarePlus} label="New Window" command="window.new" large />
    {children}
    <RStack>
      <RButton icon={Grid2x2} label="Arrange All" command="window.arrangeAll" showLabel />
      <RButton icon={Columns2} label="View Side by Side" command="window.sideBySide" showLabel />
      <RButton icon={Move} label="Synchronous Scrolling" command="window.syncScroll" showLabel />
    </RStack>
    <RButton icon={BookCopy} label="Switch Windows" command="window.switch" large />
  </RGroup>
}
