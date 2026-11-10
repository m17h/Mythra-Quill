/** Built-in templates for File > New, built as documents with core model helpers. */
import type { Node as PMNode } from 'prosemirror-model'
import { schema } from '@core/model/schema'
import { createDocument, newId } from '@core/model/document'
import { createTable } from '@core/commands'

type Inline = string | { text: string; marks?: string[] }
const t = (s: Inline): PMNode => typeof s === 'string' ? schema.text(s) : schema.text(s.text, (s.marks ?? []).map(m => schema.marks[m].create()))
function p(styleId: string, content: Inline | Inline[] = [], attrs: Record<string, unknown> = {}): PMNode {
  const parts = (Array.isArray(content) ? content : [content]).filter(x => typeof x !== 'string' || x.length)
  return schema.nodes.paragraph.create({ id: newId('p'), styleId, ...attrs }, parts.map(t))
}
const bullet = (text: string) => p('ListParagraph', text, { numId: 'bullet', numLevel: 0 })

export interface Template { id: string; name: string; description: string; build: () => PMNode }

export const TEMPLATES: Template[] = [
  {
    id: 'letter', name: 'Letter', description: 'A simple business letter',
    build: () => createDocument([
      p('Normal', '[Your Name]'), p('Normal', '[Street Address]'), p('Normal', '[City, ST ZIP Code]'), p('Normal', ''),
      p('Normal', new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })), p('Normal', ''),
      p('Normal', '[Recipient Name]'), p('Normal', '[Title]'), p('Normal', '[Company]'), p('Normal', '[Street Address]'), p('Normal', '[City, ST ZIP Code]'), p('Normal', ''),
      p('Normal', 'Dear [Recipient Name],'),
      p('Normal', 'To get started right away, just select any placeholder text (such as this) and start typing to replace it with your own.'),
      p('Normal', 'Want to change the look? On the Design tab, choose a style set to change fonts and colors for the whole letter.'),
      p('Normal', 'Sincerely,'), p('Normal', ''), p('Normal', '[Your Name]')
    ])
  },
  {
    id: 'report', name: 'Report', description: 'Title page, headings and a table of contents',
    build: () => createDocument([
      p('Title', '[Report Title]'), p('Subtitle', '[Report Subtitle]'), p('Normal', [{ text: 'Prepared by ', marks: [] }, { text: '[Author]', marks: ['italic'] }]),
      schema.nodes.toc.create({ id: newId('toc'), levels: 3, title: 'Contents', entries: [] }),
      p('Heading1', 'Introduction'), p('Normal', 'Describe the purpose of this report. Use the Styles gallery on the Home tab to format headings so they appear in the table of contents.'),
      p('Heading2', 'Background'), p('Normal', 'Summarize the background and context.'),
      p('Heading1', 'Findings'), bullet('First key finding'), bullet('Second key finding'), bullet('Third key finding'),
      createTable(4, 3, { styleId: 'GridTable4Accent1', header: true }),
      p('Heading1', 'Conclusion'), p('Normal', 'State your conclusions and recommended next steps.')
    ])
  },
  {
    id: 'resume', name: 'Resume', description: 'A clean, single-column resume',
    build: () => createDocument([
      p('Title', '[Your Name]', { align: 'left' }), p('Normal', '[Email] · [Phone] · [City, State] · [LinkedIn]'),
      p('Heading1', 'Objective'), p('Normal', 'To replace this text, just click it and start typing. Briefly state your career objective, or summarize what makes you stand out.'),
      p('Heading1', 'Experience'), p('Heading2', '[Job Title] · [Company]'), p('Normal', [{ text: '[Dates From] – [To]', marks: ['italic'] }]),
      bullet('Summarize your key responsibilities, leadership, and most stellar accomplishments.'), bullet('Use action verbs and quantify results where possible.'),
      p('Heading2', '[Job Title] · [Company]'), p('Normal', [{ text: '[Dates From] – [To]', marks: ['italic'] }]), bullet('Describe your impact.'),
      p('Heading1', 'Education'), p('Heading2', '[Degree] · [School]'), p('Normal', '[Graduation date] · [Honors, relevant coursework]'),
      p('Heading1', 'Skills'), bullet('[Skill]'), bullet('[Skill]'), bullet('[Skill]')
    ])
  },
  {
    id: 'memo', name: 'Memo', description: 'An interoffice memorandum',
    build: () => createDocument([
      p('Title', 'Memo'),
      p('Normal', [{ text: 'To: ', marks: ['bold'] }, '[Recipient names]']), p('Normal', [{ text: 'From: ', marks: ['bold'] }, '[Your name]']),
      p('Normal', [{ text: 'CC: ', marks: ['bold'] }, '[Names]']), p('Normal', [{ text: 'Date: ', marks: ['bold'] }, new Date().toLocaleDateString()]),
      p('Normal', [{ text: 'Re: ', marks: ['bold'] }, '[Subject]']),
      schema.nodes.horizontal_rule.create(),
      p('Normal', 'Start writing your memo here. Keep it short and focused: state the purpose up front, give the essential details, and close with any action required.'),
      p('Heading2', 'Action items'), bullet('[Item]'), bullet('[Item]')
    ])
  }
]
