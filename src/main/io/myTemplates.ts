/** My Templates: the user's own .dotx files, shown in File › New. */
import { basename, extname, join, resolve, dirname } from 'node:path'
import { mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { atomicWrite } from './disk'
import type { UserTemplate } from '../../shared/files'

const TYPES = new Set(['.dotx', '.dotm'])

export class TemplateFolder {
  constructor(readonly dir: string) {}
  async list(): Promise<UserTemplate[]> {
    const out: UserTemplate[] = []
    for (const name of await readdir(this.dir).catch(() => [] as string[])) {
      // Word leaves "~$name" lock files next to open documents.
      if (!TYPES.has(extname(name).toLowerCase()) || name.startsWith('~$') || name.startsWith('.')) continue
      const path = join(this.dir, name), s = await stat(path).catch(() => null)
      if (s?.isFile()) out.push({ path, name: basename(name, extname(name)), modified: s.mtimeMs, size: s.size })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }
  /** Only files directly inside the folder. */
  check(path: string): string {
    const full = resolve(path)
    if (dirname(full) !== resolve(this.dir) || !TYPES.has(extname(full).toLowerCase())) throw new Error('Not a template in My Templates')
    return full
  }
  read(path: string): Promise<Uint8Array> { return readFile(this.check(path)).then(b => new Uint8Array(b)) }
  pathFor(name: string): string {
    const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120)
    if (!clean || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean)) throw new Error('Type a name for the template.')
    return join(this.dir, clean + '.dotx')
  }
  async exists(name: string): Promise<boolean> { return stat(this.pathFor(name)).then(() => true, () => false) }
  async save(name: string, bytes: Uint8Array): Promise<string> { const path = this.pathFor(name); await mkdir(this.dir, { recursive: true }); await atomicWrite(path, bytes); return path }
}
