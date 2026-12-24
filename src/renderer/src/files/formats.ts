/** Turning the document into each file type. All converters are lazy chunks, loaded on the first file operation. */
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '@core/model/document'

export type ExportFormat = 'pdf' | 'docx' | 'dotx' | 'rtf' | 'odt' | 'epub' | 'md' | 'html' | 'txt'
export const EXPORT_FORMATS: readonly ExportFormat[] = ['pdf', 'docx', 'dotx', 'rtf', 'odt', 'epub', 'md', 'html', 'txt']
let io: Promise<typeof import('@core/io')> | null = null
export function loadFileFormats(): Promise<typeof import('@core/io')> {
  if (!io) {
    io = Promise.all([import('@core/io'), import('./html'), import('@renderer/pictures/raster')]).then(([m, html]) => { m.registerHtmlImporter(html.importHtml); return m })
    io.catch(() => { io = null }) // a failed chunk load can be retried by the next operation
  }
  return io
}

const hasPictures = (doc: PMNode): boolean => { let found = false; doc.descendants(n => { if (found) return false; const t = n.type.name; if (t === 'image' || t === 'chart' || t === 'footnote' || (t === 'section' && /"type":"(image|chart)"/.test(JSON.stringify([n.attrs.headers, n.attrs.footers])))) found = true; return !found }); return found }
export async function docxBytes(doc: PMNode, template = false): Promise<Uint8Array> {
  const { exportDocx } = await loadFileFormats()
  return exportDocx(doc, { template })
}
async function plain(doc: PMNode, options: import('./pictures').PlainPictureOptions): Promise<PMNode> { return hasPictures(doc) ? (await import('./pictures')).withPlainPictures(doc, options) : doc }

export async function formatBytes(doc: PMNode, format: Exclude<ExportFormat, 'pdf'>, title = ''): Promise<Uint8Array | string> {
  const io = await loadFileFormats()
  switch (format) {
    case 'docx': return docxBytes(doc)
    case 'dotx': return docxBytes(doc, true)
    case 'rtf': return io.exportRtf(await plain(doc, { keep: /png|jpe?g|emf|wmf/, charts: true }))
    case 'odt': return io.exportOdt(await plain(doc, { keep: /png|jpe?g|gif|svg/, charts: true, crop: true, rotation: true }))
    case 'epub': return io.exportEpub(await plain(doc, { keep: /png|jpe?g|gif|svg/, charts: true, crop: true, rotation: true }), { title: docAttrs(doc).metadata.title || title })
    case 'md': return io.exportMarkdown(doc)
    case 'html': return io.exportHtml(doc)
    case 'txt': return io.exportText(doc)
  }
}

/** What a format other than Word's can't keep, for the question before the first save. Empty when nothing would change. */
export function lostIn(doc: PMNode, format: string): string[] {
  if (format !== 'rtf' && format !== 'odt') return []
  const a = docAttrs(doc), lost = new Set<string>()
  doc.descendants(n => {
    switch (n.type.name) {
      case 'chart': lost.add('charts become pictures'); break
      case 'content_control': lost.add('form fields become plain text'); break
      case 'field': if (format === 'odt' && /^(CITATION|MERGEFIELD|IF|NEXT|NEXTIF|SKIPIF|MERGEREC|MERGESEQ|ADDRESSBLOCK|GREETINGLINE|FORMULA)$/.test(n.attrs.fieldType)) lost.add('citations, table formulas and mail merge fields become plain text'); break
      case 'image': case 'shape': if (n.attrs.effects) lost.add('picture and shape effects are removed'); break
    }
    if (n.type.name === 'section' && n.attrs.pageBorders) lost.add('page borders are removed')
    if (n.marks.some(m => m.type.name === 'text_effect')) lost.add('text effects are removed')
    return true
  })
  if (a.settings.watermark) lost.add('the watermark is removed')
  if (a.settings.bibliography?.sources.length) lost.add('the list of sources for citations is removed')
  if (a.settings.protection) lost.add('editing restrictions are removed')
  return [...lost]
}
