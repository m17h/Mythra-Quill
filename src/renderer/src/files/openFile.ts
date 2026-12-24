/** Opening: passwords, files that only look like documents, and what becomes the document's own file. */
import type { Node as PMNode } from 'prosemirror-model'
import { extensionOf, isTemplatePath } from '@core/io/paths'
import type { OpenResult } from '../../../shared/files'
import { ask, tell } from './ask'
import { loadFileFormats } from './formats'
import { isNativePath } from './fileInfo'

type Opened = Extract<OpenResult, { status: 'ok' }>
/** Reads until it has a document, asking for the password as often as needed. Null when the user gives up. */
export async function readWithPassword(read: (password?: string) => Promise<OpenResult>): Promise<Opened | null> {
  let result = await read()
  while (result.status === 'password') {
    const { name, wrong } = result
    const password = await ask<string | null>(answer => ({ type: 'openPassword', name, wrong, onPassword: answer }), null)
    if (password === null) return null
    result = await read(password)
  }
  if (result.status === 'unsupported') { tell('This file can’t be opened', result.message); return null }
  return result
}
export async function importOpened(file: Opened): Promise<PMNode> { return (await loadFileFormats()).importDocument(file.bytes, file.format) }

const nameOf = (path: string): string => (path.split(/[\\/]/).at(-1) ?? path).replace(/\.[^.]+$/, '')
/** Which path Save writes back to, and what an untitled result is called. */
export function placeOf(file: Opened, recovery: boolean): { path: string | null; name: string | null; dirty: boolean } {
  if (recovery) return { path: null, name: null, dirty: true }
  if (isTemplatePath(file.path)) return { path: null, name: null, dirty: false }
  // Saving over a file with macros would delete them, so its contents open as a new document.
  if (file.macros || extensionOf(file.path) === 'docm') return { path: null, name: nameOf(file.path), dirty: false }
  if (isNativePath(file.path) && extensionOf(file.path) === file.format) return { path: file.path, name: null, dirty: false }
  return { path: null, name: nameOf(file.path), dirty: true }
}
