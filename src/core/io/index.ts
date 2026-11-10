/** DOM-free format dispatch; HTML parsing is supplied by the renderer adapter. */
import type { Node as PMNode } from 'prosemirror-model'
import { documentFromText, plainText } from '../model/document'
import { importDocx } from './docx/import'
import { importMarkdown } from './markdown'
export { exportDocx } from './docx/export'
export { exportMarkdown } from './markdown'
export { exportHtml } from './html'
export type ImportFormat = 'docx' | 'txt' | 'md' | 'html'
let htmlImporter: ((html: string) => PMNode) | undefined
export const registerHtmlImporter = (importer: (html: string) => PMNode): void => { htmlImporter = importer }
export const formatForPath = (path: string): ImportFormat | null => {
  const ext = /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase()
  return ext === 'docx' ? 'docx' : ext === 'txt' ? 'txt' : ext === 'md' || ext === 'markdown' ? 'md' : ext === 'html' || ext === 'htm' ? 'html' : null
}
export async function importDocument(bytes: Uint8Array, format: ImportFormat): Promise<PMNode> {
  if (format === 'docx') return importDocx(bytes)
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')
  if (format === 'txt') return documentFromText(text)
  if (format === 'md') return importMarkdown(text)
  if (htmlImporter) return htmlImporter(text)
  throw new Error('HTML import requires the renderer HTML adapter.')
}
export function exportText(doc: PMNode): string { return plainText(doc) }
