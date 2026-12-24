/**
 * `virtual:lucide-data`: outlines and aliases of every icon in the bundled lucide-react package, as one
 * module for Insert > Icons. lucide-react itself only offers components, or one tiny chunk per icon.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

const ID = 'virtual:lucide-data', RESOLVED = '\0' + ID
export function readLucide(): Record<string, [node: unknown, aliases: string[]]> {
  const dir = join(dirname(createRequire(import.meta.url).resolve('lucide-react/package.json')), 'dist/esm/icons'), out: Record<string, [unknown, string[]]> = {}
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.mjs')) continue
    // Alias files only re-export another icon and have no data of their own.
    const m = /const __iconData = (\{[\s\S]*?\n\});/.exec(readFileSync(join(dir, file), 'utf8')); if (!m) continue
    const d = new Function(`return ${m[1]}`)() as { name: string; node: [string, Record<string, unknown>][]; aliases?: string[] }
    out[d.name] = [d.node.map(([tag, { key: _key, ...attrs }]) => [tag, attrs]), d.aliases ?? []]
  }
  return out
}
export function lucideData(): Plugin {
  return { name: 'quill-lucide-data', resolveId: id => id === ID ? RESOLVED : undefined, load: id => id === RESOLVED ? `export default JSON.parse(${JSON.stringify(JSON.stringify(readLucide()))})` : undefined }
}
