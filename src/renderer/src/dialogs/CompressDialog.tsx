/** Picture Format > Compress Pictures. */
import { useMemo, useState, type JSX } from 'react'
import { docState, dispatchTr } from '@renderer/commands/focus'
import { toast } from '@renderer/state/ui'
import { compressPictures, dataUrlSize, planCompression } from '@renderer/pictures/compress'
import { closeDialog, Field, Modal } from './Modal'

const size = (b: number) => b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`
export function CompressDialog({ pos }: { pos?: number }): JSX.Element {
  const [only, setOnly] = useState(pos !== undefined), [ppi, setPpi] = useState(220), [crop, setCrop] = useState(true), [busy, setBusy] = useState(''), [error, setError] = useState('')
  const plan = useMemo(() => planCompression(docState(), { ppi: ppi || null, deleteCropped: crop, only: only ? pos : undefined }), [only, ppi, crop]), total = plan.reduce((s, p) => s + dataUrlSize(p.src), 0)
  const ok = () => {
    setBusy('Compressing…'); setError('')
    compressPictures(docState(), { ppi: ppi || null, deleteCropped: crop, only: only ? pos : undefined }, (a, b) => setBusy(`Compressing ${a} of ${b}…`)).then(r => {
      const tr = r.apply(docState()); if (tr) dispatchTr(tr)
      closeDialog(); toast(tr ? `Compressed ${r.count} ${r.count === 1 ? 'picture' : 'pictures'} and saved ${size(r.saved)}.` : 'The pictures are already as small as they can be at this resolution.', 5000)
    }).catch(e => { setBusy(''); setError(e instanceof Error ? e.message : String(e)) })
    return false
  }
  return <Modal title="Compress Pictures" width={420} okLabel="Compress" okDisabled={!!busy || !plan.length} onOk={ok}>
    {pos !== undefined && <label className="check"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} />Apply only to this picture</label>}
    <label className="check"><input type="checkbox" checked={crop} onChange={e => setCrop(e.target.checked)} />Delete cropped areas of pictures</label>
    <Field label="Target resolution:"><select value={ppi} onChange={e => setPpi(Number(e.target.value))}><option value={330}>High fidelity (330 ppi)</option><option value={220}>Print (220 ppi)</option><option value={150}>Web (150 ppi)</option><option value={96}>Email (96 ppi)</option><option value={0}>Keep the resolution</option></select></Field>
    <span className="muted small" role="status">{error || busy || (plan.length ? `${plan.length} ${plan.length === 1 ? 'picture' : 'pictures'}, ${size(total)}. Drawings (SVG) and animated GIFs are not changed.` : 'There are no pictures to compress.')}</span>
  </Modal>
}
