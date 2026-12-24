/** What the file dialogs do: passwords, templates and earlier versions. */
import type { Node as PMNode } from 'prosemirror-model'
import * as core from '@core/commands'
import { exec } from '@renderer/commands/focus'
import { useDoc } from '@renderer/state/doc'
import { toast } from '@renderer/state/ui'
import type { UserTemplate, VersionInfo } from '../../../shared/files'
import { fileInfo, setFileInfo } from './fileInfo'
import { docxBytes } from './formats'
import { importOpened, readWithPassword } from './openFile'

/** Electron wraps errors from the main process; people should see only the sentence. */
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')

export async function encryptDocument(password: string): Promise<void> {
  const generation = useDoc.getState().generation, protection = await window.api.files.setPassword(password)
  if (useDoc.getState().generation !== generation) return
  setFileInfo({ protection }); useDoc.setState({ dirty: true })
  toast('Password set. Save the document to apply it.', 6000)
}
export function removePassword(): void {
  setFileInfo({ protection: null }); useDoc.setState({ dirty: true })
  toast('Password removed. Save the document to apply it.', 6000)
}

/** False when a template of that name exists and `replace` is not set. */
export async function saveAsTemplate(name: string, replace = false): Promise<boolean> {
  const path = await window.api.files.saveTemplate(name, await docxBytes(useDoc.getState().state.doc, true), replace, fileInfo().protection)
  if (path) toast('Template saved. Find it in File › New.', 5000)
  return path !== null
}
const thumbs = new Map<string, Promise<PMNode | null>>()
/** The template's contents for its thumbnail; null when it can't be shown (it needs a password, or is damaged). */
export function templateDoc(t: UserTemplate): Promise<PMNode | null> {
  const key = `${t.path}|${t.modified}|${t.size}`
  let p = thumbs.get(key)
  if (!p) { p = window.api.files.open(t.path).then(r => r.status === 'ok' ? importOpened(r) : null).catch(() => null); thumbs.set(key, p) }
  return p
}

export const VERSION_LABELS: Record<VersionInfo['kind'], string> = { original: 'Before the first change here', save: 'Saved', auto: 'While editing', before: 'Replaced later' }
/** Null when it needs a password the user doesn't give. */
export async function readVersion(path: string, id: string): Promise<{ doc: PMNode; bytes: Uint8Array; format: string } | null> {
  const file = await readWithPassword(password => window.api.files.readVersion(path, id, fileInfo().protection, password))
  return file && { doc: await importOpened(file), bytes: file.bytes, format: file.format }
}
export function restoreVersion(doc: PMNode, at: number): void {
  const before = useDoc.getState().state.doc
  exec(core.replaceDocument(doc))
  if (useDoc.getState().state.doc === before) return // a protected document says why itself
  toast(`Version from ${new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} restored. Undo brings the other one back.`, 7000)
}
