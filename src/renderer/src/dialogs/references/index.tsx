/** One lazily loaded chunk with the dialogs of the References tab. */
import type { JSX } from 'react'
import { FormulaDialog } from './FormulaDialog'
import { ContentsDialog, IndexDialog, MarkEntryDialog, TableOfFiguresDialog } from './ListDialogs'
import { CitationDialog, ManageSourcesDialog, SourceDialog } from './SourceDialogs'
import type { ReferenceDialogState } from './state'

export { CaptionDialog } from './ListDialogs'
export function ReferenceDialog({ d }: { d: ReferenceDialogState }): JSX.Element {
  switch (d.type) {
    case 'citation': return <CitationDialog edit={d.edit} />
    case 'source': return <SourceDialog tag={d.tag} insert={d.insert} />
    case 'manageSources': return <ManageSourcesDialog />
    case 'toc': return <ContentsDialog id={d.id} />
    case 'tableOfFigures': return <TableOfFiguresDialog id={d.id} />
    case 'index': return <IndexDialog id={d.id} />
    case 'markIndexEntry': return <MarkEntryDialog pos={d.pos} />
    case 'formula': return <FormulaDialog />
  }
}
