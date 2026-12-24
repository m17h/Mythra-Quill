/** The few building blocks that come with the app. */
import { schema, type BlockJSON } from '@core/model/schema'
import type { BuildingBlock } from '@core/proofing/buildingBlocks'

const text = (s: string, ...marks: string[]) => schema.text(s, marks.map(m => schema.marks[m].create()))
const para = (content: ReturnType<typeof text>[] = [], attrs: Record<string, unknown> = {}) => schema.nodes.paragraph.create(attrs, content)
const cell = (content = para()) => schema.nodes.table_cell.create({ colwidth: [208] }, content)
const grid = (header: string[], rows: number) => schema.nodes.table.create({ styleId: 'TableGrid', width: 100, widthType: 'pct' }, [
  schema.nodes.table_row.create({ header: true }, header.map(h => cell(para([text(h, 'bold')])))),
  ...Array.from({ length: rows }, () => schema.nodes.table_row.create(null, header.map(() => cell())))
])
const block = (id: string, name: string, category: string, description: string, content: ReturnType<typeof para>[], insertAs: BuildingBlock['insertAs'] = 'paragraphs', gallery: BuildingBlock['gallery'] = 'quickParts'): BuildingBlock =>
  ({ id: `builtin:${id}`, name, category, description, gallery, insertAs, content: content.map(n => n.toJSON() as BlockJSON), styles: [], numbering: [], modified: '', builtin: true })
const line = '_'.repeat(32)

let cache: BuildingBlock[] | null = null
export const builtinBlocks = (): BuildingBlock[] => cache ??= [
  block('signature', 'Signature line', 'Letters', 'A line to sign on, with name and date', [para([text(line)], { spaceBefore: 36, spaceAfter: 0 }), para([text('Name')], { spaceAfter: 12 }), para([text('Date: ' + '_'.repeat(20))])]),
  block('closing', 'Letter closing', 'Letters', 'Kind regards and room for a name', [para([text('Kind regards,')], { spaceAfter: 36 }), para([text('[Your name]')])]),
  block('meeting', 'Meeting notes', 'Meetings', 'Date, attendees, notes and an action table', [
    para([text('Meeting notes')], { styleId: 'Heading1' }), para([text('Date: ', 'bold')]), para([text('Attendees: ', 'bold')]), para([text('Notes')], { styleId: 'Heading2' }), para(), para([text('Actions')], { styleId: 'Heading2' }), grid(['Action', 'Owner', 'Due'], 3)
  ]),
  block('actions', 'Action table', 'Meetings', 'Action, owner and due date', [grid(['Action', 'Owner', 'Due'], 4)]),
  block('confidential', 'Confidentiality notice', 'Notices', 'A short notice for the end of a document', [para([text('Confidential: ', 'bold'), text('this document is intended only for the person or organisation it is addressed to. If you received it by mistake, please delete it and tell the sender.')])])
]
