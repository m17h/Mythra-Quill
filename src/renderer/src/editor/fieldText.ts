/** Text of an inline field: citations keep their italics, index entries show their code (only with formatting marks). */
import type { Node as PMNode } from 'prosemirror-model'
import { resultToRuns } from '@core/refs/engine'

export function renderField(dom: HTMLElement, node: PMNode, text: string): void {
  const type = String(node.attrs.fieldType).toUpperCase()
  dom.classList.toggle('q-field-xe', type === 'XE')
  dom.classList.toggle('q-field-citation', type === 'CITATION')
  if (type === 'XE') { dom.textContent = `{ ${String(node.attrs.instruction ?? '').trim()} }`; return }
  const runs = type === 'CITATION' && node.attrs.format ? resultToRuns(text, node.attrs.format) : null
  if (!runs?.some(r => r.italic)) { dom.textContent = text; return }
  dom.textContent = ''
  for (const r of runs) {
    if (!r.italic) { dom.appendChild(document.createTextNode(r.text)); continue }
    const i = document.createElement('i'); i.textContent = r.text; dom.appendChild(i)
  }
}
