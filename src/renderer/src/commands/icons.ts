/** Icons of commands outside their ribbon button: command search, Quick Access Toolbar, shortcuts dialog. */
import type { ComponentType } from 'react'
import {
  AppWindow, Zap,
  AArrowDown, AArrowUp, ArrowDownAZ, Baseline, Bold, Bookmark, BookOpen, Braces, Brush, Calculator, CalendarClock, Captions, CaseSensitive, CaseUpper, ChartColumn, Check, ChevronLeft, ChevronRight,
  CircleHelp, ClipboardPaste, Columns2, Copy, Crosshair, Eraser, Eye, EyeOff, File, FileDown, FilePenLine, FilePlus, FileText, FileType, FolderOpen, Grid3x3, Heading1, Heading2, Heading3, Highlighter,
  Image, IndentDecrease, IndentIncrease, Italic, Keyboard, Link2, Link2Off, List, ListOrdered, ListTree, Maximize, MessageSquarePlus, MessagesSquare, Minus, Monitor, MoveHorizontal, NotebookPen, Omega, PaintBucket,
  Paintbrush, PanelLeft, PanelsTopLeft, PanelTop, Percent, Pilcrow, Printer, Redo2, RefreshCw, Repeat, Replace, RotateCw, Ruler, Save, SaveAll, Scissors, Search, Settings, Shapes, Sigma, Sparkles, SpellCheck2,
  SquareSplitVertical, Stamp, Strikethrough, Subscript, Superscript, Table, TableOfContents, TextAlignCenter, TextAlignEnd, TextAlignJustify, TextAlignStart, TextSelect, Type, Underline, Undo2, X, ZoomIn, ZoomOut
} from 'lucide-react'
import { ClaudeLogo } from '@renderer/claude/ClaudeLogo'

export type CommandIcon = ComponentType<{ size?: number; strokeWidth?: number }>

const ICONS: Record<string, CommandIcon> = {
  'file.new': FilePlus, 'file.open': FolderOpen, 'file.save': Save, 'file.saveAs': SaveAll, 'file.print': Printer, 'file.exportPdf': FileDown, 'file.export': FileDown, 'file.close': X, 'file.properties': FileText,
  'edit.undo': Undo2, 'edit.redo': Redo2, 'edit.repeat': Repeat, 'edit.cut': Scissors, 'edit.copy': Copy, 'edit.paste': ClipboardPaste, 'edit.pasteText': ClipboardPaste, 'edit.pasteMerge': ClipboardPaste, 'edit.pasteSpecial': ClipboardPaste,
  'edit.find': Search, 'edit.advancedFind': Search, 'edit.replace': Replace, 'edit.goTo': Crosshair, 'edit.selectAll': TextSelect, 'edit.formatPainter': Paintbrush, 'edit.copyFormat': Paintbrush, 'edit.pasteFormat': Brush, 'edit.delete': X,
  'format.bold': Bold, 'format.italic': Italic, 'format.underline': Underline, 'format.strike': Strikethrough, 'format.doubleStrike': Strikethrough, 'format.superscript': Superscript, 'format.subscript': Subscript,
  'format.caps': CaseUpper, 'format.smallCaps': CaseUpper, 'format.hidden': EyeOff, 'format.clear': Eraser, 'format.clearCharacter': Eraser, 'format.growFont': AArrowUp, 'format.shrinkFont': AArrowDown, 'format.changeCase': CaseSensitive,
  'format.fontColor': Baseline, 'format.highlight': Highlighter, 'format.fontFamily': Type, 'format.fontSize': Type, 'format.font': Type, 'format.paragraph': Pilcrow, 'format.tabs': MoveHorizontal,
  'format.alignLeft': TextAlignStart, 'format.alignCenter': TextAlignCenter, 'format.alignRight': TextAlignEnd, 'format.justify': TextAlignJustify, 'format.increaseIndent': IndentIncrease, 'format.decreaseIndent': IndentDecrease,
  'format.bullets': List, 'format.numbering': ListOrdered, 'format.multilevel': ListTree, 'format.shading': PaintBucket, 'format.borders': Grid3x3, 'format.borderPreset': Grid3x3, 'format.style': Paintbrush, 'format.styles': Paintbrush,
  'format.heading1': Heading1, 'format.heading2': Heading2, 'format.heading3': Heading3, 'format.normal': Pilcrow, 'format.sort': ArrowDownAZ, 'format.columns': Columns2, 'format.newStyle': Paintbrush, 'format.modifyStyle': Paintbrush,
  'insert.pageBreak': File, 'insert.blankPage': File, 'insert.table': Table, 'insert.textToTable': Table, 'insert.image': Image, 'insert.shape': Shapes, 'insert.chart': ChartColumn, 'insert.link': Link2, 'insert.removeLink': Link2Off,
  'insert.bookmark': Bookmark, 'insert.comment': MessageSquarePlus, 'insert.footnote': NotebookPen, 'insert.endnote': NotebookPen, 'insert.header': PanelTop, 'insert.footer': PanelTop, 'insert.dateTime': CalendarClock, 'insert.field': Braces,
  'insert.symbol': Omega, 'insert.equation': Sigma, 'insert.horizontalRule': Minus, 'insert.toc': TableOfContents, 'insert.caption': Captions, 'insert.textBox': Type,
  'layout.margins': PanelsTopLeft, 'layout.marginsPreset': PanelsTopLeft, 'layout.orientation': RotateCw, 'layout.pageSetup': PanelsTopLeft, 'layout.paper': FileText, 'layout.size': FileText,
  'design.watermark': Stamp, 'design.watermarkPreset': Stamp, 'design.pageColor': PaintBucket,
  'references.updateToc': RefreshCw, 'references.updateFields': RefreshCw, 'references.crossReference': Link2, 'references.nextFootnote': ChevronRight, 'references.previousFootnote': ChevronLeft,
  'review.spelling': SpellCheck2, 'review.wordCount': Calculator, 'review.trackChanges': FilePenLine, 'review.acceptChange': Check, 'review.acceptAll': Check, 'review.rejectChange': X, 'review.rejectAll': X, 'review.nextChange': ChevronRight,
  'review.previousChange': ChevronLeft, 'review.nextComment': ChevronRight, 'review.previousComment': ChevronLeft, 'view.toggleComments': MessagesSquare,
  'view.printLayout': FileType, 'view.webLayout': Monitor, 'view.readMode': BookOpen, 'view.toggleRuler': Ruler, 'view.toggleNavigation': PanelLeft, 'view.toggleFormattingMarks': Pilcrow, 'view.toggleClaude': ClaudeLogo,
  'view.zoomIn': ZoomIn, 'view.zoomOut': ZoomOut, 'view.zoomReset': Percent, 'view.zoom': ZoomIn, 'view.zoomTo': ZoomIn, 'view.onePage': File, 'view.pageWidth': MoveHorizontal, 'view.split': SquareSplitVertical, 'view.toggleRibbon': PanelTop,
  'view.focusMode': Maximize, 'view.outline': ListTree, 'view.multiplePages': Columns2,
  'claude.focus': ClaudeLogo, 'claude.newChat': ClaudeLogo, 'app.settings': Settings, 'app.backstage': FileText, 'app.search': Search, 'help.open': CircleHelp, 'help.shortcuts': Keyboard, 'help.whatsNew': Sparkles
}
const BY_PREFIX: Record<string, CommandIcon> = { table: Table, picture: Image, format: Type, insert: FilePlus, layout: PanelsTopLeft, design: PaintBucket, references: TableOfContents, review: FilePenLine, view: Eye, claude: ClaudeLogo, file: FileText, help: CircleHelp, nav: PanelLeft, window: AppWindow, app: Settings, edit: FilePenLine }

/** The command's icon, else one for its category, so commands added later still show something sensible. */
export function commandIcon(id: string): CommandIcon {
  return ICONS[id] ?? BY_PREFIX[id.split('.')[0]] ?? Zap
}
