/** Starting points that fit the document: what is selected, how far along it is, open comments and tracked changes. */
import type { EditorState } from 'prosemirror-state'
import { docAttrs, documentStats } from '@core/model/document'
import { isInTable } from '@core/commands'

export interface Suggestion { label: string; prompt: string }
const PLACEHOLDER = '…'
/** A suggestion ending in "…" is a start for the user to complete; the others are sent as they are. */
export const needsMore = (s: Suggestion): boolean => s.prompt.endsWith(PLACEHOLDER)

export function suggestPrompts(state: EditorState, options: { changes: number; attachments?: number } = { changes: 0 }): Suggestion[] {
  const { doc, selection } = state, attrs = docAttrs(doc), words = documentStats(doc).words, out: Suggestion[] = []
  const add = (label: string, prompt = label): void => { if (out.length < 5) out.push({ label, prompt }) }
  if (options.attachments) { add('Summarize the attached files'); add(words > 20 ? 'Use the attached files to improve this document' : 'Draft this document from the attached files') }
  if (words < 20) {
    add('Draft a letter…', 'Draft a letter in this document. It is to … and is about …')
    add('Write a project proposal…', 'Write a one-page project proposal in this document about …')
    add('Set up a report', 'Set up this document as a report with a title, headings, a table of contents and page numbers, with short placeholder text in each section')
    add('Make meeting notes…', 'Turn these rough notes into meeting minutes with decisions and actions: …')
    return out
  }
  let headings = 0, fake = 0
  doc.descendants(n => {
    if (n.type.name !== 'paragraph') return true
    if (/^Heading\d$/.test(String(n.attrs.styleId))) headings++
    else if (n.content.size > 2 && n.content.size < 80 && n.childCount > 0) { let bold = true; n.forEach(c => { if (!c.marks.some(m => m.type.name === 'bold')) bold = false }); if (bold) fake++ }
    return false
  })
  const open = attrs.comments.filter(c => !c.parentId && !c.resolved).length
  if (!selection.empty) { add('Explain what I selected', 'Explain the selected text and tell me if anything in it is unclear or wrong'); if (isInTable(state)) add('Check the numbers in this table') }
  if (open) add(open === 1 ? 'Answer the open comment' : `Work through the ${open} open comments`, 'Work through the open comments: answer each one in its thread, and suggest the changes they ask for as tracked changes')
  if (options.changes) add('Explain the tracked changes', 'Summarize the tracked changes in this document: what changed, by whom, and what I should look at closely before accepting them')
  add('Review this document', 'Review this document. Suggest fixes and clearer wording as tracked changes, and put bigger questions in comments')
  if (words > 400) add('Summarize this document', 'Summarize this document here in the chat, with the main points and any decisions or deadlines')
  if (!headings && (fake > 1 || words > 500)) add('Give this document real headings', 'Give this document a clear structure with real heading styles, without changing the wording')
  else if (headings > 4 && words > 1500) add('Check the structure', 'Look at the outline of this document and tell me what is missing, repeated or in the wrong place')
  if (words <= 400) add('Continue writing', 'Continue writing this document from where it ends, in the same style')
  return out
}
