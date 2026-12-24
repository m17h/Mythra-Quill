/**
 * Renders the currently open dialog from ui.dialog, plus the generic message and prompt dialogs.
 * Every dialog module is a lazily loaded chunk (not needed for the first paint or typing); the small
 * message/prompt/shape dialogs stay in the entry so confirmations never wait for a chunk.
 */
import { Fragment, useEffect, useState, type ComponentType, type JSX } from 'react'
import { toast, useUi, type DialogState } from '@renderer/state/ui'
import { lazyComponent } from '@renderer/util/lazyComponent'
import { DialogClosingContext, Field, Modal, closeDialog } from './Modal'
import { ShapesPopup } from '@renderer/toolbar/galleries'
import { MOTION, usePresentValue } from '@renderer/motion/presence'

/** A dialog from a lazily loaded module: nothing (then a loading box) until the chunk arrives. */
function dialog<M, P extends object>(load: () => Promise<M>, pick: (m: M) => ComponentType<P>) {
  return lazyComponent(load, pick, { fallback: () => <DialogLoading />, onError: () => { closeDialog(); toast('That dialog could not be opened. Please try again.') } })
}
const formatDialogs = () => import('./FormatDialogs')
const documentDialogs = () => import('./DocumentDialogs')
const insertDialogs = () => import('./InsertDialogs')
const layoutDialogs = () => import('./LayoutDialogs')
const FontDialog = dialog(formatDialogs, m => m.FontDialog)
const ParagraphDialog = dialog(formatDialogs, m => m.ParagraphDialog)
const TabsDialog = dialog(formatDialogs, m => m.TabsDialog)
const StyleDialog = dialog(formatDialogs, m => m.StyleDialog)
const NumberingDialog = dialog(formatDialogs, m => m.NumberingDialog)
const BordersDialog = dialog(formatDialogs, m => m.BordersDialog)
const PageSetupDialog = dialog(documentDialogs, m => m.PageSetupDialog)
const PropertiesDialog = dialog(documentDialogs, m => m.PropertiesDialog)
const SettingsDialog = dialog(documentDialogs, m => m.SettingsDialog)
const WatermarkDialog = dialog(documentDialogs, m => m.WatermarkDialog)
const WordCountDialog = dialog(documentDialogs, m => m.WordCountDialog)
const ZoomDialog = dialog(documentDialogs, m => m.ZoomDialog)
const BookmarkDialog = dialog(insertDialogs, m => m.BookmarkDialog)
const ChartDialog = dialog(() => import('./ChartDialog'), m => m.ChartDialog)
const ThemeColorsDialog = dialog(() => import('./ThemeDialogs'), m => m.ThemeColorsDialog)
const ThemeFontsDialog = dialog(() => import('./ThemeDialogs'), m => m.ThemeFontsDialog)
const PageBordersDialog = dialog(() => import('./PageBordersDialog'), m => m.PageBordersDialog)
const IconDialog = dialog(() => import('./IconDialog'), m => m.IconDialog)
const DiagramDialog = dialog(() => import('./DiagramDialog'), m => m.DiagramDialog)
const CompressDialog = dialog(() => import('./CompressDialog'), m => m.CompressDialog)
const FormatObjectDialog = dialog(() => import('./FormatObjectDialog'), m => m.FormatObjectDialog)
const DateTimeDialog = dialog(insertDialogs, m => m.DateTimeDialog)
const EquationDialog = dialog(insertDialogs, m => m.EquationDialog)
const FieldDialog = dialog(insertDialogs, m => m.FieldDialog)
const InsertTableDialog = dialog(insertDialogs, m => m.InsertTableDialog)
const LinkDialog = dialog(insertDialogs, m => m.LinkDialog)
const SymbolDialog = dialog(insertDialogs, m => m.SymbolDialog)
const TablePropertiesDialog = dialog(insertDialogs, m => m.TablePropertiesDialog)
const TextToTableDialog = dialog(insertDialogs, m => m.TextToTableDialog)
const FindDialog = dialog(() => import('./FindDialog'), m => m.FindDialog)
const ColumnsDialog = dialog(layoutDialogs, m => m.ColumnsDialog)
const LineNumbersDialog = dialog(layoutDialogs, m => m.LineNumbersDialog)
const SortDialog = dialog(() => import('./SortDialog'), m => m.SortDialog)
const PasteSpecialDialog = dialog(() => import('./PasteSpecialDialog'), m => m.PasteSpecialDialog)
const PictureLayoutDialog = dialog(() => import('./PictureDialogs'), m => m.PictureLayoutDialog)
const AutoCorrectDialog = dialog(() => import('./AutoCorrectDialog'), m => m.AutoCorrectDialog)
const LanguageDialog = dialog(() => import('./LanguageDialog'), m => m.LanguageDialog)
const quickPartsDialogs = () => import('./QuickPartsDialogs')
const SaveQuickPartDialog = dialog(quickPartsDialogs, m => m.SaveQuickPartDialog)
const QuickPartsDialog = dialog(quickPartsDialogs, m => m.QuickPartsDialog)
const CustomizeDialog = dialog(() => import('./CustomizeDialog'), m => m.CustomizeDialog)
const HelpDialog = dialog(() => import('@renderer/help/HelpDialog'), m => m.HelpDialog)
const AltTextDialog = dialog(() => import('./AltTextDialog'), m => m.AltTextDialog)
const CompareDialog = dialog(() => import('./CompareDialog'), m => m.CompareDialog)
const CrossReferenceDialog = dialog(() => import('./CrossReferenceDialog'), m => m.CrossReferenceDialog)
const fileDialogs = () => import('./FileDialogs')
const OpenPasswordDialog = dialog(fileDialogs, m => m.OpenPasswordDialog)
const EncryptDialog = dialog(fileDialogs, m => m.EncryptDialog)
const ExportPdfDialog = dialog(fileDialogs, m => m.ExportPdfDialog)
const InspectDialog = dialog(fileDialogs, m => m.InspectDialog)
const SaveTemplateDialog = dialog(fileDialogs, m => m.SaveTemplateDialog)
const VersionHistoryDialog = dialog(() => import('./VersionHistoryDialog'), m => m.VersionHistoryDialog)
const mailingsDialogs = () => import('./MailingsDialogs')
const stationeryDialogs = () => import('./StationeryDialogs')
const formDialogs = () => import('./FormDialogs')
const RecipientsDialog = dialog(() => import('./RecipientsDialog'), m => m.RecipientsDialog)
const MergeFieldDialog = dialog(mailingsDialogs, m => m.MergeFieldDialog)
const AddressBlockDialog = dialog(mailingsDialogs, m => m.AddressBlockDialog)
const GreetingLineDialog = dialog(mailingsDialogs, m => m.GreetingLineDialog)
const MatchFieldsDialog = dialog(mailingsDialogs, m => m.MatchFieldsDialog)
const MergeRuleDialog = dialog(mailingsDialogs, m => m.MergeRuleDialog)
const FinishDialog = dialog(mailingsDialogs, m => m.FinishDialog)
const MergeProgressDialog = dialog(mailingsDialogs, m => m.MergeProgressDialog)
const EnvelopesDialog = dialog(stationeryDialogs, m => m.EnvelopesDialog)
const LabelsDialog = dialog(stationeryDialogs, m => m.LabelsDialog)
const ControlPropertiesDialog = dialog(formDialogs, m => m.ControlPropertiesDialog)
const StartProtectionDialog = dialog(formDialogs, m => m.StartProtectionDialog)
const StopProtectionDialog = dialog(formDialogs, m => m.StopProtectionDialog)
const referenceDialogs = () => import('./references')
const CaptionDialog = dialog(referenceDialogs, m => m.CaptionDialog)
const ReferenceDialog = dialog(referenceDialogs, m => m.ReferenceDialog)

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

/** Nothing while a dialog chunk loads (usually a few ms); a small loading box only if it takes >150 ms. */
export const SLOW_DIALOG_MS = 150
function DialogLoading(): JSX.Element | null {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), SLOW_DIALOG_MS); return () => clearTimeout(t) }, [])
  return slow ? <Modal title="Loading…" width={260}><p role="status" className="muted">Loading…</p></Modal> : null
}

function DialogBody({ d }: { d: DialogState }): JSX.Element | null {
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
    case 'toc': case 'tableOfFigures': case 'index': case 'markIndexEntry': case 'citation': case 'source': case 'manageSources': case 'formula': return <ReferenceDialog d={d} />
    case 'watermark': return <WatermarkDialog />
    case 'autoCorrect': return <AutoCorrectDialog tab={d.tab} />
    case 'language': return <LanguageDialog />
    case 'saveQuickPart': return <SaveQuickPartDialog />
    case 'quickParts': return <QuickPartsDialog />
    case 'openPassword': return <OpenPasswordDialog name={d.name} wrong={d.wrong} onPassword={d.onPassword} />
    case 'encrypt': return <EncryptDialog />
    case 'exportPdf': return <ExportPdfDialog />
    case 'inspect': return <InspectDialog />
    case 'saveTemplate': return <SaveTemplateDialog />
    case 'versionHistory': return <VersionHistoryDialog />
    case 'recipients': return <RecipientsDialog mode={d.mode} />
    case 'mergeField': return <MergeFieldDialog />
    case 'addressBlock': return <AddressBlockDialog />
    case 'greetingLine': return <GreetingLineDialog />
    case 'matchFields': return <MatchFieldsDialog />
    case 'mergeRule': return <MergeRuleDialog rule={d.rule} />
    case 'mergeFinish': return <FinishDialog to={d.to} />
    case 'mergeProgress': return <MergeProgressDialog />
    case 'envelopes': return <EnvelopesDialog merge={d.merge} />
    case 'labels': return <LabelsDialog merge={d.merge} />
    case 'controlProperties': return <ControlPropertiesDialog pos={d.pos} />
    case 'startProtection': return <StartProtectionDialog mode={d.mode} />
    case 'stopProtection': return <StopProtectionDialog />
    case 'themeColors': return <ThemeColorsDialog />
    case 'themeFonts': return <ThemeFontsDialog />
    case 'pageBorders': return <PageBordersDialog />
    case 'icons': return <IconDialog pos={d.pos} />
    case 'diagram': return <DiagramDialog pos={d.pos} />
    case 'compress': return <CompressDialog pos={d.pos} />
    case 'formatObject': return <FormatObjectDialog tab={d.tab} />
    case 'customize': return <CustomizeDialog tab={d.tab} command={d.command} />
    case 'help': return <HelpDialog page={d.page} topic={d.topic} query={d.query} />
    case 'altText': return <AltTextDialog pos={d.pos} />
    case 'compare': return <CompareDialog mode={d.mode} />
    case 'message': return <MessageDialog d={d} />
    case 'prompt': return <PromptDialog d={d} />
    default: return null
  }
}

const dialogIds = new WeakMap<object, number>()
let dialogSeq = 0

export function Dialogs(): JSX.Element | null {
  const d = useUi(s => s.dialog)
  // Keep the last dialog on screen (inert) while it animates out.
  const shown = usePresentValue(d, MOTION.fast)
  if (!shown.value) return null
  // Every opened dialog gets a fresh instance, so one opened while the previous is still
  // animating out never inherits its state.
  let id = dialogIds.get(shown.value)
  if (id === undefined) dialogIds.set(shown.value, (id = ++dialogSeq))
  return <DialogClosingContext.Provider value={shown.closing}>
    <Fragment key={id}><DialogBody d={shown.value} /></Fragment>
  </DialogClosingContext.Provider>
}
