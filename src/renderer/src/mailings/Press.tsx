/**
 * The hidden window that lays out merged documents for PDF and printing (src/main/merge.ts): only the editor,
 * with its print rendering prepared, showing one document after another.
 */
import { useEffect, type JSX } from 'react'
import { schema } from '@core/model/schema'
import { Editor } from '@renderer/editor/Editor'
import { preparePrint } from '@renderer/editor/print'
import { useDoc } from '@renderer/state/doc'

export function Press(): JSX.Element {
  useEffect(() => {
    let restore: (() => void) | null = null
    return window.api.merge.press.onJob(job => {
      void (async () => {
        restore?.(); restore = null
        useDoc.getState().setDocument(schema.nodeFromJSON(JSON.parse(job.doc)))
        await document.fonts.ready
        restore = await preparePrint()
      })().then(() => window.api.merge.press.done(job.id), (e: unknown) => window.api.merge.press.done(job.id, e instanceof Error ? e.message : String(e)))
    })
  }, [])
  return <div className="app"><div className="main"><div className="workspace"><div className="workspace-row"><Editor /></div></div></div></div>
}
