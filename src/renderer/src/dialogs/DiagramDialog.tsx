/** Insert > Diagram: layout list, text pane (Tab indents) and a live preview. */
import { useMemo, useRef, useState, type JSX } from 'react'
import * as core from '@core/commands'
import { DIAGRAM_LAYOUTS, DIAGRAM_STYLES, defaultDiagramText, diagramImage, diagramSource, outlineText, parseOutline, type DiagramLayout, type DiagramSource } from '@core/model/diagram'
import { exec, target } from '@renderer/commands/focus'
import { currentTheme, selectInserted } from '@renderer/commands/actions/visual'
import { Modal } from './Modal'

/** Tab / Shift+Tab over the selected lines of a textarea. */
export function indentLines(text: string, from: number, to: number, out: boolean): { text: string; from: number; to: number } {
  const start = text.lastIndexOf('\n', from - 1) + 1, endAt = text.indexOf('\n', Math.max(from, to - (to > from && text[to - 1] === '\n' ? 1 : 0))), end = endAt < 0 ? text.length : endAt
  const lines = text.slice(start, end).split('\n'), next = lines.map(l => out ? l.replace(/^(\t| {1,2})/, '') : '\t' + l), d = next.map((l, i) => l.length - lines[i].length)
  return { text: text.slice(0, start) + next.join('\n') + text.slice(end), from: Math.max(start, from + d[0]), to: to + d.reduce((a, b) => a + b, 0) }
}
export function DiagramDialog({ pos }: { pos?: number }): JSX.Element {
  const node = pos !== undefined ? target('text').state.doc.nodeAt(pos) : null, old = node?.attrs.source as DiagramSource | undefined, theme = currentTheme(), area = useRef<HTMLTextAreaElement>(null)
  const [layout, setLayout] = useState<DiagramLayout>(old?.layout ?? 'process'), [style, setStyle] = useState(old?.style ?? 'filled'), [multicolor, setMulti] = useState(old?.multicolor ?? false), [text, setText] = useState(() => old ? outlineText(old.items) : defaultDiagramText('process')), [touched, setTouched] = useState(!!old)
  const items = useMemo(() => parseOutline(text), [text])
  const source = useMemo(() => {
    // An edited diagram keeps its own colours, fonts and shape; a new layout gets that layout's size.
    const keep = old ? { colors: old.colors, ink: old.ink, font: old.font, ...(layout === old.layout ? { width: old.width, height: old.height } : {}) } : {}
    return items.length ? diagramSource(layout, items, theme, { style, multicolor, ...keep }) : null
  }, [layout, items, style, multicolor])
  const img = useMemo(() => source && diagramImage(source), [source])
  const change = (l: DiagramLayout) => { setLayout(l); if (!touched) setText(defaultDiagramText(l)) }
  const ok = () => {
    if (!img || !source) return false
    if (!node) return exec(selectInserted(core.insertImage(img)), true, 'text')
    const oldAlt = old ? diagramImage(old).alt : '', k = Number(node.attrs.width) / (old?.width || Number(node.attrs.width))
    return exec(core.patchObject(pos!, a => ({ src: img.src, source, ...(a.alt === oldAlt ? { alt: img.alt } : {}), ...(source.width !== old?.width || source.height !== old?.height ? { width: Math.round(source.width * k), height: Math.round(source.height * k), crop: null } : {}) })), true, 'text')
  }
  return <Modal title={node ? 'Edit Diagram' : 'Insert Diagram'} width={860} okLabel={node ? 'Update' : 'Insert'} okDisabled={!img} onOk={ok}>
    <div className="diagram-cols">
      <div className="list-box diagram-layouts" role="listbox" aria-label="Diagram layout">{DIAGRAM_LAYOUTS.map(l => <div key={l.id} role="option" aria-selected={layout === l.id} tabIndex={0} className={`list-item ${layout === l.id ? 'active' : ''}`} onClick={() => change(l.id)} onKeyDown={e => { if (e.key === ' ') { e.preventDefault(); change(l.id) } }}><span>{l.label}</span><small>{l.hint}</small></div>)}</div>
      <div className="col gap no-enter"><span className="field-label">One item per line. Tab indents, Shift+Tab goes back.</span>
        <textarea ref={area} className="dlg-textarea diagram-text" aria-label="Diagram text" data-autofocus spellCheck value={text} onChange={e => { setText(e.target.value); setTouched(true) }} onKeyDown={e => {
          if (e.key !== 'Tab' || e.ctrlKey || e.altKey) return
          e.preventDefault(); e.stopPropagation(); const el = e.currentTarget, r = indentLines(text, el.selectionStart, el.selectionEnd, e.shiftKey); setText(r.text); setTouched(true); requestAnimationFrame(() => el.setSelectionRange(r.from, r.to))
        }} /></div>
      <div className="col gap">
        <div className="dlg-paper diagram-preview">{img ? <img src={img.src} alt={img.alt} /> : <span className="muted">Type some text to see the diagram.</span>}</div>
        <div className="row gap" style={{ alignItems: 'center' }}><div className="seg" role="group" aria-label="Style">{DIAGRAM_STYLES.map(s => <button key={s.id} type="button" aria-pressed={style === s.id} onClick={() => setStyle(s.id)}>{s.label}</button>)}</div>
          <label className="check"><input type="checkbox" checked={multicolor} onChange={e => setMulti(e.target.checked)} />Different color for each item</label></div>
        <span className="muted small">The colors follow the document theme.</span>
      </div>
    </div>
  </Modal>
}
