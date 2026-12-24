/** The whole of a comparison without UI: read both files, compare, write the result. Used by the worker and, if it can't start, in the window. */
import { Node as PMNode } from 'prosemirror-model'
import { schema } from '@core/model/schema'
import { combineDocuments, compareDocuments, type CompareOptions, type CompareSummary } from '@core/compare'
import { exportDocx } from '@core/io/docx/export'
import { importDocx } from '@core/io/docx/import'

/** A Word file, or a document that is already read. */
export type CompareSource = { bytes: Uint8Array } | { json: unknown }
export interface CompareJob { original: CompareSource; revised: CompareSource; options: Partial<CompareOptions>; combine: boolean }
export interface CompareOutput { bytes: Uint8Array; summary: CompareSummary }
export type CompareReply = { ok: true; output: CompareOutput } | { ok: false; message: string }

const read = async (s: CompareSource): Promise<PMNode> => 'bytes' in s ? importDocx(s.bytes) : PMNode.fromJSON(schema, s.json)
export async function compareJob(job: CompareJob): Promise<CompareOutput> {
  const [original, revised] = [await read(job.original), await read(job.revised)]
  const { doc, summary } = (job.combine ? combineDocuments : compareDocuments)(original, revised, job.options)
  return { bytes: await exportDocx(doc), summary }
}
