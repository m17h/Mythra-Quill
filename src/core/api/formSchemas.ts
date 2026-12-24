/** Tool definitions for content controls and mail merge (spread into the registry in schemas.ts). */
import { z } from 'zod'

const short = z.string().max(200), value = z.union([z.string().max(100000), z.boolean(), z.number()])
export const formSchemas = <A extends z.ZodTypeAny>(anchor: A) => ({
  content_controls: {
    description: 'Fillable form fields (Word content controls): list; create text/checkbox/dropdown/combo/date controls at an anchor; fill one or many by id, tag or title; change properties; remove a control but keep its text. Dates as YYYY-MM-DD, check boxes true/false, lists by item text. In a document restricted to filling in forms, only list and fill work.',
    schema: z.object({
      action: z.enum(['list', 'create', 'fill', 'properties', 'remove']), target: anchor.optional(), id: short.optional(),
      type: z.enum(['text', 'checkbox', 'dropdown', 'combo', 'date']).optional(),
      title: short.optional(), tag: short.optional(), placeholder: z.string().max(1000).optional(), items: z.array(z.union([z.string().max(1000), z.object({ text: z.string().max(1000), value: z.string().max(1000).optional() }).strict()])).max(1000).optional(),
      dateFormat: short.optional(), multiLine: z.boolean().optional(), locked: z.boolean().optional(), contentLocked: z.boolean().optional(), value: value.optional(),
      values: z.array(z.object({ control: short, value }).strict()).min(1).max(500).optional()
    }).strict()
  },
  mail_merge: {
    description: 'Mail merge. status: merge fields used and the loaded recipient list (columns and count, no records). insert_field: put a MERGEFIELD, address block, greeting line, If...Then...Else, Skip Record If or Next Record rule at an anchor. preview: text of the document for one record. merge: open the merged result as a new document in its own window. rows (array of objects keyed by column) replaces the loaded list for preview and merge; without rows the list the user loaded on the Mailings tab is used.',
    schema: z.object({
      action: z.enum(['status', 'insert_field', 'preview', 'merge']), target: anchor.optional(),
      kind: z.enum(['field', 'address_block', 'greeting_line', 'if', 'skip_if', 'next_record']).default('field'),
      field: short.optional(), textBefore: z.string().max(1000).optional(), textAfter: z.string().max(1000).optional(), dateFormat: short.optional(), numberFormat: short.optional(), textFormat: z.enum(['Upper', 'Lower', 'FirstCap', 'Caps']).optional(),
      condition: z.object({ field: short, op: z.enum(['=', '<>', '<', '>', '<=', '>=']), value: z.string().max(1000) }).strict().optional(), then: z.string().max(10000).optional(), else: z.string().max(10000).optional(),
      rows: z.array(z.record(z.string().min(1).max(200), z.union([z.string().max(20000), z.number(), z.boolean(), z.null()]))).min(1).max(500).optional(),
      record: z.number().int().min(1).default(1), from: z.number().int().min(1).optional(), to: z.number().int().min(1).optional(), type: z.enum(['letters', 'directory', 'labels', 'envelopes']).optional()
    }).strict()
  }
})
export const isFormReadTool = (name: string, args?: Record<string, unknown>): boolean => name === 'content_controls' && args?.action === 'list' || name === 'mail_merge' && ['status', 'preview', 'merge'].includes(String(args?.action))
