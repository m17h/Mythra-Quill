/** Renders the currently open dialog from ui.dialog, plus the generic message and prompt dialogs. */
import { useState, type JSX } from 'react'
import { useUi, type DialogState } from '@renderer/state/ui'
import { Field, Modal, closeDialog } from './Modal'
import { BordersDialog, FontDialog, NumberingDialog, ParagraphDialog, StyleDialog, TabsDialog } from './FormatDialogs'
import { PageSetupDialog, PropertiesDialog, SettingsDialog, WatermarkDialog, WordCountDialog, ZoomDialog } from './DocumentDialogs'
import { BookmarkDialog, CaptionDialog, ChartDialog, DateTimeDialog, EquationDialog, FieldDialog, InsertTableDialog, LinkDialog, SymbolDialog, TablePropertiesDialog, TextToTableDialog, TocDialog } from './InsertDialogs'
import { FindDialog } from './FindDialog'
import { ColumnsDialog, LineNumbersDialog } from './LayoutDialogs'
import { SortDialog } from './SortDialog'
import { PasteSpecialDialog } from './PasteSpecialDialog'
import { PictureLayoutDialog } from './PictureDialogs'
import { CrossReferenceDialog } from './CrossReferenceDialog'
import { ShapesPopup } from '@renderer/toolbar/galleries'

function MessageDialog({ d }: { d: Extract<DialogState, { type: 'message' }> }): JSX.Element {
  const buttons = d.buttons ?? ['OK']
  return <Modal title={d.title} width={400} cancelLabel={buttons.length > 1 ? buttons[buttons.length - 1] : 'OK'} onCancel={() => d.onResult?.(buttons[buttons.length - 1])}
    footer={buttons.slice(0, -1).map((b, i) => <button key={b} type="button" className={`btn ${i === 0 ? 'primary' : ''}`} onClick={() => { closeDialog(); d.onResult?.(b) }}>{b}</button>)}>
    <div className="message-body">{d.message}</div>
  </Modal>
}
function PromptDialog({ d }: { d: Extract<DialogState, { type: 'prompt' }> }): JSX.Element {
  const [v, setV] = useState(d.value ?? '')
  return <Modal title={d.title} width={400} onOk={() => { d.onOk(v) }}>
    <Field label={d.label}><textarea className="dlg-textarea" rows={3} value={v} onChange={e => setV(e.target.value)} data-autofocus /></Field>
  </Modal>
}
function ShapeDialog(): JSX.Element { return <Modal title="Insert Shape" width={300}><ShapesPopup /></Modal> }

export function Dialogs(): JSX.Element | null {
  const d = useUi(s => s.dialog)
  if (!d) return null
  switch (d.type) {
    case 'font': return <FontDialog />
    case 'paragraph': return <ParagraphDialog tab={d.tab} />
    case 'tabs': return <TabsDialog />
    case 'pageSetup': return <PageSetupDialog tab={d.tab} />
    case 'find': return <FindDialog tab={d.tab} />
    case 'insertTable': return <InsertTableDialog />
    case 'textToTable': return <TextToTableDialog />
    case 'link': return <LinkDialog />
    case 'bookmark': return <BookmarkDialog />
    case 'symbol': return <SymbolDialog />
    case 'equation': return <EquationDialog />
    case 'dateTime': return <DateTimeDialog />
    case 'field': return <FieldDialog />
    case 'wordCount': return <WordCountDialog />
    case 'style': return <StyleDialog mode={d.mode} styleId={d.styleId} fromSelection={d.fromSelection} />
    case 'numbering': return <NumberingDialog kind={d.kind} />
    case 'columns': return <ColumnsDialog />
    case 'lineNumbers': return <LineNumbersDialog />
    case 'sort': return <SortDialog />
    case 'pasteSpecial': return <PasteSpecialDialog />
    case 'pictureLayout': return <PictureLayoutDialog />
    case 'crossReference': return <CrossReferenceDialog />
    case 'borders': return <BordersDialog />
    case 'tableProperties': return <TablePropertiesDialog />
    case 'caption': return <CaptionDialog />
    case 'properties': return <PropertiesDialog />
    case 'zoom': return <ZoomDialog />
    case 'settings': return <SettingsDialog />
    case 'chart': return <ChartDialog pos={d.pos} />
    case 'shape': return <ShapeDialog />
    case 'toc': return <TocDialog />
    case 'watermark': return <WatermarkDialog />
    case 'message': return <MessageDialog d={d} />
    case 'prompt': return <PromptDialog d={d} />
    default: return null
  }
}
