/** Title bar AutoSave switch: per file, shown once the document has one. */
import type { JSX } from 'react'
import { useDoc } from '@renderer/state/doc'
import { autoSaveOn, isNativePath, useAutoSave, useFileInfo } from '@renderer/files/fileInfo'
import { fileCommand } from '@renderer/util/native'

export function AutoSaveSwitch(): JSX.Element | null {
  const path = useDoc(s => s.filePath)
  const on = useAutoSave(s => autoSaveOn(path, s.paths))
  const paused = useFileInfo(i => i.autosavePaused)
  if (!isNativePath(path)) return null
  return <button type="button" role="switch" aria-checked={on} className={`autosave ${on ? paused ? 'paused' : 'on' : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => fileCommand('file.autoSave')}
    title={on ? paused ? 'AutoSave is paused. Save the document to continue.' : 'AutoSave is on: changes are saved to the file as you work.' : 'AutoSave is off. Turn it on to save changes to this file as you work.'}>
    <span>AutoSave</span><i aria-hidden="true" /></button>
}
