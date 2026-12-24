/** Works out what a file really is from its contents, so a wrong or old extension still opens or gets a useful answer. */
import { basename } from 'node:path'
import { extensionOf, formatForPath, type ImportFormat } from '../../core/io/paths'
import { containerKind } from './encryption'
import { zipEntries } from './zipInfo'

export type Sniffed =
  | { kind: 'document'; format: ImportFormat; macros: boolean; customXml?: boolean }
  | { kind: 'encrypted' }
  | { kind: 'unsupported'; message: string }

const WORD97 = (name: string) => `“${name}” is in the old Word 97–2003 format (.doc), which Mythra Quill can’t read. Open it in Word, LibreOffice or Google Docs, save it as a Word Document (.docx), and open that copy here.`
const PAGES = (name: string) => `“${name}” is a Pages document, which only Apple's Pages can read. In Pages (on a Mac, an iPad or at icloud.com), choose Export To › Word, then open the .docx file here.`
const unsupported = (message: string): Sniffed => ({ kind: 'unsupported', message })

export function sniff(path: string, bytes: Uint8Array): Sniffed {
  const name = basename(path), ext = extensionOf(path), byName = formatForPath(path)
  const kind = containerKind(bytes)
  if (kind === 'encrypted') return { kind: 'encrypted' }
  if (kind === 'doc') return unsupported(WORD97(name))
  if (kind === 'other') return unsupported(`“${name}” is not a Word document. It may be a spreadsheet, a presentation or a file from another Office program.`)
  const entries = zipEntries(bytes)
  if (entries) {
    const names = new Set(entries.map(e => e.name))
    if (names.has('word/document.xml') || [...names].some(n => /^\/?word\//i.test(n))) return { kind: 'document', format: 'docx', macros: names.has('word/vbaProject.bin'), customXml: [...names].some(n => /^customXml\/item\d+\.xml$/i.test(n)) }
    if ([...names].some(n => /^Index(\/|\.zip$)/.test(n)) || ext === 'pages') return unsupported(PAGES(name))
    if (names.has('content.xml') && names.has('mimetype')) return { kind: 'document', format: 'odt', macros: false }
    if (byName !== 'docx' && byName !== 'odt') return unsupported(`“${name}” is not a document Mythra Quill can open.`)
    return { kind: 'document', format: byName, macros: false }
  }
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1').replace(/^\u00ef\u00bb\u00bf/, '').trimStart()
  if (head.startsWith('{\\rtf')) return { kind: 'document', format: 'rtf', macros: false }
  if (byName === 'txt' || byName === 'md' || byName === 'html') return { kind: 'document', format: byName, macros: false }
  if (/^(<!doctype html|<html|<\?xml[^>]*>\s*<html)/i.test(head)) return { kind: 'document', format: 'html', macros: false }
  if (ext === 'pages') return unsupported(PAGES(name))
  if (ext === 'doc' || ext === 'dot') return unsupported(WORD97(name))
  if (ext === 'gdoc') return unsupported(`“${name}” is only a shortcut to a Google Docs document. In Google Docs, choose File › Download › Microsoft Word, then open the .docx file here.`)
  if (ext === 'wps' || ext === 'wpd') return unsupported(`Mythra Quill can’t read “${name}”. Open it in the program that made it or in LibreOffice, save it as a Word Document (.docx), and open that copy here.`)
  if (!bytes.length) return unsupported(`“${name}” is empty, so there is nothing to open.`)
  return unsupported(`“${name}” is damaged or is not the kind of file its name says.`)
}
