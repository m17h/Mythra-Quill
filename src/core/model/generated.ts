/** Pictures drawn from a stored source (diagrams and icons). */
import { diagramSvg, checkDiagram } from './diagram'
import { checkIcon, iconSvg } from './icons'
import { svgDataUrl } from './svg'

/** Redraw a generated picture; null when `source` is not one Quill can draw. */
export function drawSource(source: unknown): string | null {
  const kind = (source as { kind?: string } | null)?.kind
  try { return kind === 'diagram' ? svgDataUrl(diagramSvg(checkDiagram(source))) : kind === 'icon' ? svgDataUrl(iconSvg(checkIcon(source))) : null } catch { return null }
}
