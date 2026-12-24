/** DOM-free format dispatch; HTML parsing is supplied by the renderer adapter. */
import type { Node as PMNode } from 'prosemirror-model'
import { documentFromText } from '../model/document'
import { documentText } from './listText'
import { importDocx } from './docx/import'
import { importMarkdown } from './markdown'
export { exportDocx } from './docx/export'
export { exportMarkdown } from './markdown'
export { exportHtml } from './html'
export { decodeText } from './text'
import { decodeText } from './text'
import type { ImportFormat } from './paths'
import type { EpubOptions } from './epub'
export { formatForPath, type ImportFormat } from './paths'
let htmlImporter: ((html: string) => PMNode) | undefined
export const registerHtmlImporter = (importer: (html: string) => PMNode): void => { htmlImporter = importer }
export async function importDocument(bytes: Uint8Array, format: ImportFormat): Promise<PMNode> {
  if (format === 'docx') return importDocx(bytes)
  if (format === 'odt') return (await import('./odt/import')).importOdt(bytes)
  if (format === 'rtf') return (await import('./rtf/import')).importRtf(bytes)
  const text = decodeText(bytes, format === 'html')
  if (format === 'txt') return documentFromText(text)
  if (format === 'md') return importMarkdown(text)
  if (htmlImporter) return htmlImporter(text)
  throw new Error('HTML import requires the renderer HTML adapter.')
}
/** Other export formats, each loaded when first used. */
export const exportRtf = async (doc: PMNode): Promise<Uint8Array> => (await import('./rtf/export')).exportRtf(doc)
export const exportOdt = async (doc: PMNode): Promise<Uint8Array> => (await import('./odt/export')).exportOdt(doc)
export const exportEpub = async (doc: PMNode, options?: EpubOptions): Promise<Uint8Array> => (await import('./epub')).exportEpub(doc, options)
export function exportText(doc: PMNode): string { return documentText(doc) }
