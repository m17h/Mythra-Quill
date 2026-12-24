/** The one instance of each file service, created on first use (the data folder is known only once the app is ready). */
import { app } from 'electron'
import { join } from 'node:path'
import { Documents, ProtectionStore } from './documents'
import { TemplateFolder } from './myTemplates'
import { VersionStore } from './versions'

export const protections = new ProtectionStore()
let documentsFor: { dir: string; documents: Documents } | null = null
export function documents(): Documents {
  const dir = join(app.getPath('userData'), 'versions')
  if (documentsFor?.dir !== dir) documentsFor = { dir, documents: new Documents(new VersionStore(dir), protections) }
  return documentsFor.documents
}
export const templates = (): TemplateFolder => new TemplateFolder(join(app.getPath('userData'), 'Templates'))
