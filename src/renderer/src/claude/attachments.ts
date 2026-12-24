/** Files the user adds to a message: read in this window, sent as text or pictures. Nothing is sent before Send. */
import { create } from 'zustand'
import type { Node as PMNode } from 'prosemirror-model'
import { ATTACHMENT_LIMITS, type ChatAttachment } from '@core/api/protocol'
import { formatForPath } from '@core/io/paths'
import { loadFileFormats } from '../files/useFileCommands'

export interface PendingFile { id: string; name: string; state: 'reading' | 'ready' | 'error'; error?: string; attachment?: ChatAttachment }
export const useAttachments = create<{ files: PendingFile[] }>(() => ({ files: [] }))
/** Documents attached in this chat, by name, for compare_document. */
export const attachedDocuments = new Map<string, PMNode>()

const PLAIN = /\.(txt|md|markdown|csv|tsv|json|xml|yaml|yml|log|rtf|tex|srt|vtt)$/i
const PICTURES: Record<string, 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
export const ACCEPT = '.docx,.docm,.dotx,.rtf,.odt,.txt,.md,.markdown,.html,.htm,.csv,.tsv,.json,.pdf,.png,.jpg,.jpeg,.gif,.webp'

function base64(bytes: Uint8Array): string { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s) }
export async function readAttachment(file: Pick<File, 'name' | 'type' | 'size' | 'arrayBuffer'>): Promise<{ attachment: ChatAttachment; document?: PMNode }> {
  if (file.size > 30_000_000) throw new Error('This file is too large. The limit is 30 MB.')
  const name = file.name.slice(0, 300), ext = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '', bytes = new Uint8Array(await file.arrayBuffer())
  const mediaType = PICTURES[ext] ?? Object.values(PICTURES).find(t => t === file.type)
  if (mediaType || ext === 'pdf') {
    const data = base64(bytes)
    if (data.length > ATTACHMENT_LIMITS.image) throw new Error(`This ${mediaType ? 'picture' : 'PDF'} is too large. The limit is 5 MB.`)
    return { attachment: mediaType ? { kind: 'image', name, mediaType, data } : { kind: 'pdf', name, data } }
  }
  const text = (value: string): ChatAttachment => { if (!value.trim()) throw new Error('This file has no text.'); return { kind: 'text', name, text: value.length > ATTACHMENT_LIMITS.text ? `${value.slice(0, ATTACHMENT_LIMITS.text - 60)}\n[The rest of this file was left out: it is too long.]` : value } }
  const format = formatForPath(name)
  if (format && format !== 'txt' && format !== 'md') { const io = await loadFileFormats(), document = await io.importDocument(bytes, format); return { attachment: text(io.exportMarkdown(document)), document } }
  if (format || PLAIN.test(name) || file.type.startsWith('text/')) {
    const content = new TextDecoder().decode(bytes)
    return { attachment: text(content), ...(format ? { document: await (await loadFileFormats()).importDocument(bytes, format) } : {}) }
  }
  throw new Error('This type of file can’t be attached. Use Word, PDF, text, web page or picture files.')
}
const patch = (id: string, value: Partial<PendingFile>): void => useAttachments.setState(s => ({ files: s.files.map(f => f.id === id ? { ...f, ...value } : f) }))
export function attachFiles(files: Iterable<File>): void {
  for (const file of files) {
    const id = crypto.randomUUID(), full = useAttachments.getState().files.length >= ATTACHMENT_LIMITS.count
    if (full) return
    // Pasted pictures are all called "image.png".
    let name = file.name || 'Picture.png'
    for (let n = 2; useAttachments.getState().files.some(f => f.name === name) || attachedDocuments.has(name); n++) name = file.name.replace(/( \(\d+\))?(\.[^.]*)?$/, (_a, _n, ext: string | undefined) => ` (${n})${ext ?? ''}`)
    useAttachments.setState(s => ({ files: [...s.files, { id, name, state: 'reading' }] }))
    readAttachment({ name, type: file.type, size: file.size, arrayBuffer: () => file.arrayBuffer() }).then(({ attachment, document }) => {
      if (!useAttachments.getState().files.some(f => f.id === id)) return
      if (document) attachedDocuments.set(name, document)
      patch(id, { state: 'ready', attachment })
    }, err => patch(id, { state: 'error', error: err instanceof Error ? err.message : String(err) }))
  }
}
export function removeAttachment(id: string): void { const f = useAttachments.getState().files.find(x => x.id === id); if (f) attachedDocuments.delete(f.name); useAttachments.setState(s => ({ files: s.files.filter(x => x.id !== id) })) }
/** The files of the message being sent; they leave the composer but stay available to compare_document. */
export function takeAttachments(): ChatAttachment[] { const { files } = useAttachments.getState(); useAttachments.setState({ files: [] }); return files.flatMap(f => f.attachment ? [f.attachment] : []) }
export function clearAttachments(): void { attachedDocuments.clear(); useAttachments.setState({ files: [] }) }
