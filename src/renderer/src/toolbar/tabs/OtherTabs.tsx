/** Design, Layout, References, Review and View tabs. */
import type { JSX } from 'react'
import {
  Palette, Droplet, Stamp, Rows3, PanelsTopLeft, RectangleVertical, FileText, Columns2, FileX2, IndentIncrease, IndentDecrease, ArrowUpToLine, ArrowDownToLine,
  WrapText, TableOfContents, RefreshCw, FileSignature, NotebookPen, ChevronsDown, Captions, Braces, MessageSquarePlus, MessageSquareX,
  ChevronLeft, ChevronRight, MessagesSquare, MessageSquareCheck, FilePenLine, Eye, PanelRight, Check, X, BookOpen, Monitor, FileType,
  ZoomIn, Percent, File, MoveHorizontal, ListOrdered, BringToFront, SquareSplitVertical, AlignVerticalSpaceAround, Link2, ListTree
} from 'lucide-react'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { useFormatting, useLive } from '../commandState'
import { docState } from '@renderer/commands/focus'
import { run, isEnabled } from '@renderer/commands/registry'
import { RButton, RCheck, RColor, RDropdown, RSpin, RSplit, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import * as menus from '../menus'
import { WritingGroups } from './WritingGroups'
import { PageBordersButton, ThemesGroup } from './DesignGroups'
import { ArrangeButtons } from './ObjectTabs'
import { AddTextButton, CitationsGroup, FiguresButtons, IndexGroup } from './ReferenceGroups'
import { STYLE_SETS } from '@renderer/commands/actions/layout'
import { ClaudeLogo } from '@renderer/claude/ClaudeLogo'
import { AccessibilityGroup, ClaudeWritingGroup, CompareGroup } from './ReviewToolGroups'
import { useSettings } from '@renderer/state/settings'
import { formatLength, parseLength } from '@renderer/util/units'
import { useEditorView } from '@renderer/editor/viewState'
import { markupSupported } from '@renderer/commands/actions/review'
import { splitViewAvailable } from '@renderer/util/editorBridge'
import { fontStack } from '@core/model/styles'
import { themeOf } from '@core/model/themes'
import { ProtectGroup } from './ProtectGroup'
import { MoreViewsGroup, WindowGroup } from './OutliningTab'

function useUnit() { return useSettings(s => s.unit) }

const STYLE_SET_KEYS = Object.keys(STYLE_SETS)
/** Style Sets gallery: the Normal style's font marks the current set. */
function StyleSetGallery(): JSX.Element {
  const normalFont = useDoc(s => {
    const sheet = docAttrs(s.state.doc).styles
    return sheet.styles.find(x => x.id === 'Normal')?.run?.fontFamily ?? sheet.defaults.run.fontFamily
  })
  const theme = useDoc(s => themeOf(docAttrs(s.state.doc).settings))
  const enabled = useLive(() => STYLE_SET_KEYS.map(k => isEnabled('design.styleSet', k) ? '1' : '0').join(''))
  return <div className="rb-gallery" role="listbox" aria-label="Style Sets">
        <div className="rb-gallery-items">{Object.entries(STYLE_SETS).map(([k, s], i) => <button key={k} type="button" role="option" aria-selected={normalFont === s.body} className={`styleset-tile ${normalFont === s.body ? 'active' : ''}`} title={s.label}
          disabled={enabled[i] !== '1'} onMouseDown={e => e.preventDefault()} onClick={() => run('design.styleSet', k)}>
          <span style={{ fontFamily: fontStack(s.heading), color: s.color(theme), fontSize: 13 }}>Title</span>
          <span style={{ fontFamily: fontStack(s.heading), color: s.color(theme), fontSize: 9 }}>Heading 1</span>
          <span className="styleset-lines" style={{ fontFamily: fontStack(s.body) }}>Body text lorem ipsum</span>
          <small>{s.label}</small>
        </button>)}</div>
      </div>
}

export function DesignTab(): JSX.Element {
  // Only the colour button's initial swatch: read once, like RColor's own state.
  const settings = docAttrs(docState().doc).settings as unknown as Record<string, unknown>
  return <>
    <ThemesGroup />
    <RGroup label="Document Formatting" icon={Palette} priority={-1} gallery className="rb-group-styles">
      <StyleSetGallery />
    </RGroup>
    <RGroup label="Spacing" icon={Rows3} compact>
      <RDropdown icon={Rows3} label="Paragraph Spacing" large items={menus.spacingPresetMenu} />
      <RDropdown icon={Palette} label="Style Sets" large items={menus.styleSetsMenu} />
    </RGroup>
    <RGroup label="Page Background" icon={Droplet} compact>
      <RDropdown icon={Stamp} label="Watermark" large items={menus.watermarkMenu} enabled={() => isEnabled('design.watermark')} />
      <RColor icon={Droplet} label="Page Color" command="design.pageColor" initial={(settings.pageColor as string | undefined) ?? '#FFF2CC'} noneLabel="No Color" />
      <PageBordersButton />
    </RGroup>
  </>
}

/** Indent / spacing spinners: each subscribes to its own value at the selection. */
function ParagraphSpin(props: { kind: 'indentLeft' | 'indentRight' | 'spaceBefore' | 'spaceAfter' }): JSX.Element {
  const unit = useUnit()
  const u = unit === 'pt' ? 'pt' : unit
  const value = useFormatting(f => f[props.kind], 'document')
  const inPara = useDoc(s => core.paragraphAt(s.state) !== null)
  const fmt = (pt: number) => formatLength(pt, u)
  const parse = (s: string) => parseLength(s, u)
  const fmtPt = (pt: number) => `${Math.round(pt * 10) / 10} pt`
  const parsePt = (s: string) => parseLength(s, 'pt')
  const step = u === 'cm' ? 7.2 : 9
  switch (props.kind) {
    case 'indentLeft': return <RSpin icon={IndentIncrease} label="Left" value={value} step={step} format={fmt} parse={parse} min={-1584} max={1584} disabled={!inPara} onCommit={v => run('format.setIndent', { left: v })} />
    case 'indentRight': return <RSpin icon={IndentDecrease} label="Right" value={value} step={step} format={fmt} parse={parse} min={-1584} max={1584} disabled={!inPara} onCommit={v => run('format.setIndent', { right: v })} />
    case 'spaceBefore': return <RSpin icon={ArrowUpToLine} label="Before" value={value} step={6} format={fmtPt} parse={parsePt} min={0} max={1584} disabled={!inPara} onCommit={v => run('format.setSpacing', { before: v })} />
    case 'spaceAfter': return <RSpin icon={ArrowDownToLine} label="After" value={value} step={6} format={fmtPt} parse={parsePt} min={0} max={1584} disabled={!inPara} onCommit={v => run('format.setSpacing', { after: v })} />
  }
}

export function LayoutTab(): JSX.Element {
  return <>
    <RGroup label="Page Setup" icon={PanelsTopLeft} priority={-1} compact launcher="layout.pageSetup">
      <RDropdown icon={PanelsTopLeft} label="Margins" large items={menus.marginsMenu} />
      <RDropdown icon={RectangleVertical} label="Orientation" large items={menus.orientationMenu} />
      <RDropdown icon={FileText} label="Size" large items={menus.sizeMenu} />
      <RDropdown icon={Columns2} label="Columns" large items={menus.columnsMenu} />
      <RStack>
        <RDropdown icon={FileX2} label="Breaks" showLabel items={menus.breaksMenu} />
        <RDropdown icon={ListOrdered} label="Line Numbers" showLabel items={menus.lineNumbersMenu} />
        <RDropdown icon={AlignVerticalSpaceAround} label="Vertical Alignment" showLabel items={menus.vAlignMenu} title="Vertical alignment of the text on the page (this section)" />
      </RStack>
    </RGroup>
    <RGroup label="Paragraph" icon={IndentIncrease} priority={-1} launcher="format.paragraph">
      <RStack className="rb-spin-stack">
        <div className="rb-spin-title">Indent</div>
        <ParagraphSpin kind="indentLeft" />
        <ParagraphSpin kind="indentRight" />
      </RStack>
      <RStack className="rb-spin-stack">
        <div className="rb-spin-title">Spacing</div>
        <ParagraphSpin kind="spaceBefore" />
        <ParagraphSpin kind="spaceAfter" />
      </RStack>
    </RGroup>
    <RGroup label="Arrange" icon={BringToFront} compact>
      <RDropdown icon={MoveHorizontal} label="Position" large items={menus.positionMenu} enabled={() => isEnabled('picture.positionPreset', 'inline') || isEnabled('picture.align', 'left')} />
      <RDropdown icon={WrapText} label="Wrap Text" large items={menus.wrapMenu} enabled={() => isEnabled('picture.wrap', 'inline')} />
      <ArrangeButtons />
    </RGroup>
  </>
}

export function ReferencesTab(): JSX.Element {
  return <>
    <RGroup label="Table of Contents" icon={TableOfContents} priority={-1}>
      <RDropdown icon={TableOfContents} label="Table of Contents" large items={menus.tocMenu} />
      <RStack><RButton icon={RefreshCw} label="Update Table" command="references.updateToc" showLabel /><AddTextButton /></RStack>
    </RGroup>
    <RGroup label="Footnotes" icon={FileSignature} priority={-1} compact>
      <RButton icon={FileSignature} label="Insert Footnote" command="insert.footnote" large />
      <RStack>
        <RButton icon={NotebookPen} label="Insert Endnote" command="insert.endnote" showLabel />
        <RSplit icon={ChevronsDown} label="Next Footnote" command="references.nextFootnote" showLabel items={menus.footnoteNavMenu} />
      </RStack>
    </RGroup>
    <CitationsGroup />
    <RGroup label="Captions" icon={Captions} compact>
      <RButton icon={Captions} label="Insert Caption" command="insert.caption" large />
      <RStack><RButton icon={Link2} label="Cross-reference" command="references.crossReference" showLabel /><FiguresButtons /></RStack>
    </RGroup>
    <IndexGroup />
    <RGroup label="Fields" icon={Braces} compact>
      <RButton icon={RefreshCw} label="Update Fields" command="references.updateFields" large />
      <RButton icon={Braces} label="Insert Field" command="insert.field" large />
    </RGroup>
  </>
}

export function ReviewTab(): JSX.Element {
  const markup = useEditorView(s => s.markup ?? 'all')
  const label = { all: 'All Markup', simple: 'Simple Markup', none: 'No Markup', original: 'Original' }[markup]
  return <>
    <WritingGroups />
    <AccessibilityGroup />
    <ClaudeWritingGroup />
    <RGroup label="Comments" icon={MessagesSquare} priority={-1} compact>
      <RButton icon={MessageSquarePlus} label="New Comment" command="insert.comment" large />
      <RSplit icon={MessageSquareX} label="Delete" command="review.deleteComment" large items={menus.deleteCommentMenu} />
      <RStack>
        <RButton icon={ChevronLeft} label="Previous" command="review.previousComment" showLabel />
        <RButton icon={ChevronRight} label="Next" command="review.nextComment" showLabel />
        <RButton icon={MessageSquareCheck} label="Resolve" command="review.resolveComment" showLabel />
      </RStack>
      <RButton icon={MessagesSquare} label="Show Comments" command="view.toggleComments" large />
    </RGroup>
    <RGroup label="Tracking" icon={FilePenLine} priority={-1} compact>
      <RButton icon={FilePenLine} label="Track Changes" command="review.trackChanges" large />
      <RStack>
        <RDropdown icon={Eye} label={label} showLabel items={menus.markupMenu} disabled={!markupSupported()} title={markupSupported() ? 'Display for Review' : 'Display for Review (not available in this build)'} />
        <RButton icon={PanelRight} label="Reviewing Pane" command="review.reviewingPane" showLabel />
      </RStack>
    </RGroup>
    <RGroup label="Changes" icon={Check} priority={-1} compact>
      <RSplit icon={Check} label="Accept" command="review.acceptChange" large items={menus.acceptMenu} />
      <RSplit icon={X} label="Reject" command="review.rejectChange" large items={menus.rejectMenu} />
      <RStack>
        <RButton icon={ChevronLeft} label="Previous" command="review.previousChange" showLabel />
        <RButton icon={ChevronRight} label="Next" command="review.nextChange" showLabel />
      </RStack>
    </RGroup>
    <ProtectGroup />
    <CompareGroup />
  </>
}

export function ViewTab(): JSX.Element {
  return <>
    <RGroup label="Views" icon={FileType} priority={-1} compact>
      <RButton icon={BookOpen} label="Read Mode" command="view.readMode" large />
      <RButton icon={FileType} label="Print Layout" command="view.printLayout" large />
      <RButton icon={Monitor} label="Web Layout" command="view.webLayout" large />
      <RButton icon={ListTree} label="Outline" command="view.outline" large />
    </RGroup>
    <MoreViewsGroup />
    <RGroup label="Show" icon={Eye} priority={-1}>
      <RStack>
        <RCheck label="Ruler" command="view.toggleRuler" />
        <RCheck label="Navigation Pane" command="view.toggleNavigation" />
        <RCheck label="Formatting Marks" command="view.toggleFormattingMarks" />
      </RStack>
    </RGroup>
    <WindowGroup>{splitViewAvailable() && <RButton icon={SquareSplitVertical} label="Split" command="view.split" large />}</WindowGroup>
    <RGroup label="Zoom" icon={ZoomIn} compact>
      <RButton icon={ZoomIn} label="Zoom" command="view.zoom" large />
      <RButton icon={Percent} label="100%" command="view.zoomReset" large />
      <RStack>
        <RButton icon={File} label="One Page" command="view.onePage" showLabel />
        <RButton icon={MoveHorizontal} label="Page Width" command="view.pageWidth" showLabel />
      </RStack>
    </RGroup>
    <RGroup label="Claude" icon={ClaudeLogo} compact>
      <RButton icon={ClaudeLogo} label="Claude Panel" command="view.toggleClaude" large />
      <RStack><RButton label="New Chat" command="claude.newChat" showLabel /></RStack>
    </RGroup>
  </>
}
