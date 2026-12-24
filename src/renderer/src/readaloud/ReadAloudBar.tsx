/** Floating controls for Read Aloud. */
import { useEffect, useState, type JSX } from 'react'
import { Pause, Play, Settings2, SkipBack, SkipForward, X } from 'lucide-react'
import { useDoc } from '@renderer/state/doc'
import { useSettings } from '@renderer/state/settings'
import { changeReading, moveParagraph, stopReading, togglePlaying, useReadAloud } from './readAloud'

export function ReadAloudBar(): JSX.Element | null {
  const { open, playing, voices } = useReadAloud()
  const { voice, rate } = useSettings(s => s.proofing)
  const generation = useDoc(s => s.generation)
  const [settings, setSettings] = useState(false)
  useEffect(() => () => stopReading(), [generation])
  if (!open) return null
  return <div className="read-aloud" role="toolbar" aria-label="Read Aloud" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); stopReading() } }}>
    <button type="button" className="icon-btn" aria-label="Previous paragraph" title="Previous paragraph" onClick={() => moveParagraph(-1)}><SkipBack size={16} /></button>
    <button type="button" className="icon-btn" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={togglePlaying}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
    <button type="button" className="icon-btn" aria-label="Next paragraph" title="Next paragraph" onClick={() => moveParagraph(1)}><SkipForward size={16} /></button>
    <button type="button" className={`icon-btn ${settings ? 'active' : ''}`} aria-label="Read Aloud settings" title="Speed and voice" aria-expanded={settings} onClick={() => setSettings(!settings)}><Settings2 size={16} /></button>
    <button type="button" className="icon-btn" aria-label="Stop reading" title="Stop" onClick={stopReading}><X size={16} /></button>
    {settings && <div className="read-aloud-settings">
      <label className="field"><span className="field-label">Speed: {rate}×</span><input type="range" min={0.5} max={2} step={0.1} value={rate} onChange={e => changeReading({ rate: Number(e.target.value) })} /></label>
      <label className="field"><span className="field-label">Voice</span><select value={voice} onChange={e => changeReading({ voice: e.target.value })}><option value="">Match the document language</option>{voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}</select></label>
    </div>}
  </div>
}
