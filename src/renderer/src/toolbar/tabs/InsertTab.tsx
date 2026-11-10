import type { JSX } from 'react'
import {
  FilePlus2, FileX2, SeparatorHorizontal, Table, Image, Shapes, ChartColumn, Link, Bookmark, MessageSquarePlus, PanelTop, PanelBottom, Hash,
  CalendarClock, Braces, Minus, Omega, Sigma, TextCursorInput, LetterText, SquareDashed
} from 'lucide-react'
import { RButton, RDropdown, RGroup, RStack } from '../controls'
import { ShapesPopup, TableGridPicker } from '../galleries'
import * as menus from '../menus'

export function InsertTab(): JSX.Element {
  return <>
    <RGroup label="Pages">
      <RStack>
        <RButton icon={FilePlus2} label="Blank Page" command="insert.blankPage" showLabel />
        <RButton icon={SeparatorHorizontal} label="Page Break" command="insert.pageBreak" showLabel />
        <RDropdown icon={FileX2} label="Breaks" showLabel items={menus.breaksMenu} />
      </RStack>
    </RGroup>
    <RGroup label="Tables">
      <RDropdown icon={Table} label="Table" large popup={() => <TableGridPicker />} />
    </RGroup>
    <RGroup label="Illustrations">
      <RButton icon={Image} label="Pictures" command="insert.image" large />
      <RDropdown icon={Shapes} label="Shapes" large popup={() => <ShapesPopup />} />
      <RButton icon={ChartColumn} label="Chart" command="insert.chart" large />
    </RGroup>
    <RGroup label="Links">
      <RButton icon={Link} label="Link" command="insert.link" large />
      <RButton icon={Bookmark} label="Bookmark" command="insert.bookmark" large />
    </RGroup>
    <RGroup label="Comments">
      <RButton icon={MessageSquarePlus} label="Comment" command="insert.comment" large />
    </RGroup>
    <RGroup label="Header & Footer">
      <RDropdown icon={PanelTop} label="Header" large items={() => menus.headerMenu('header')} />
      <RDropdown icon={PanelBottom} label="Footer" large items={() => menus.headerMenu('footer')} />
      <RDropdown icon={Hash} label="Page Number" large items={menus.pageNumberMenu} />
    </RGroup>
    <RGroup label="Text">
      <RButton icon={SquareDashed} label="Text Box" command="insert.textBox" large />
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
    <RGroup label="Symbols">
      <RButton icon={Sigma} label="Equation" command="insert.equation" large />
      <RDropdown icon={Omega} label="Symbol" large items={menus.symbolMenu} />
    </RGroup>
  </>
}
