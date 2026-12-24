import type { JSX } from 'react'
import {
  FilePlus2, FileX2, SeparatorHorizontal, Table, Image, Shapes, ChartColumn, Link, Bookmark, MessageSquarePlus, PanelTop, PanelBottom, Hash,
  CalendarClock, Braces, Minus, Omega, Sigma, TextCursorInput, LetterText, SquareDashed
} from 'lucide-react'
import { RButton, RDropdown, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { ShapesPopup, TableGridPicker } from '../galleries'
import * as menus from '../menus'
import { QuickPartsButton } from './WritingGroups'
import { FormsGroup } from './FormsGroup'
import { BookImage, CaseSensitive, Smile, Workflow } from 'lucide-react'
import { CoversPopup, WordArtPopup } from '../visualGalleries'
import { isEnabled } from '@renderer/commands/registry'

export function InsertTab(): JSX.Element {
  return <>
    <RGroup label="Pages" icon={FilePlus2} compact>
      <RDropdown icon={BookImage} label="Cover Page" large enabled={() => isEnabled('insert.coverPage')} popup={() => <CoversPopup />} />
      <RStack>
        <RButton icon={FilePlus2} label="Blank Page" command="insert.blankPage" showLabel />
        <RButton icon={SeparatorHorizontal} label="Page Break" command="insert.pageBreak" showLabel />
        <RDropdown icon={FileX2} label="Breaks" showLabel items={menus.breaksMenu} />
      </RStack>
    </RGroup>
    <RGroup label="Tables" icon={Table} priority={-1}>
      <RDropdown icon={Table} label="Table" large popup={() => <TableGridPicker />} />
    </RGroup>
    <RGroup label="Illustrations" icon={Image} priority={-1} compact>
      <RButton icon={Image} label="Pictures" command="insert.image" large />
      <RDropdown icon={Shapes} label="Shapes" large popup={() => <ShapesPopup />} />
      <RButton icon={Smile} label="Icons" command="insert.icons" large />
      <RButton icon={Workflow} label="Diagram" command="insert.diagram" large />
      <RButton icon={ChartColumn} label="Chart" command="insert.chart" large />
    </RGroup>
    <RGroup label="Links" icon={Link} compact>
      <RButton icon={Link} label="Link" command="insert.link" large />
      <RButton icon={Bookmark} label="Bookmark" command="insert.bookmark" large />
    </RGroup>
    <RGroup label="Comments" icon={MessageSquarePlus}>
      <RButton icon={MessageSquarePlus} label="Comment" command="insert.comment" large />
    </RGroup>
    <RGroup label="Header & Footer" icon={PanelTop} compact>
      <RDropdown icon={PanelTop} label="Header" large items={() => menus.headerMenu('header')} />
      <RDropdown icon={PanelBottom} label="Footer" large items={() => menus.headerMenu('footer')} />
      <RDropdown icon={Hash} label="Page Number" large items={menus.pageNumberMenu} />
    </RGroup>
    <RGroup label="Text" icon={SquareDashed} compact>
      <RButton icon={SquareDashed} label="Text Box" command="insert.textBox" large />
      <QuickPartsButton />
      <RDropdown icon={CaseSensitive} label="WordArt" large enabled={() => isEnabled('insert.wordArt')} popup={() => <WordArtPopup />} />
      <RStack>
        <RButton icon={CalendarClock} label="Date & Time" command="insert.dateTime" showLabel />
        <RButton icon={Braces} label="Field" command="insert.field" showLabel />
        <RButton icon={Minus} label="Horizontal Line" command="insert.horizontalRule" showLabel />
      </RStack>
      <RStack>
        <RDropdown icon={LetterText} label="Drop Cap" showLabel items={menus.dropCapMenu} />
        <RButton icon={TextCursorInput} label="Bookmark" command="insert.bookmark" showLabel />
      </RStack>
    </RGroup>
    <FormsGroup />
    <RGroup label="Symbols" icon={Omega} compact>
      <RButton icon={Sigma} label="Equation" command="insert.equation" large />
      <RDropdown icon={Omega} label="Symbol" large items={menus.symbolMenu} />
    </RGroup>
  </>
}
