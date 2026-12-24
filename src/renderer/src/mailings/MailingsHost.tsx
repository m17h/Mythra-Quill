/** Window-level mail merge upkeep: merged documents arriving in a new window, and the list remembered per document. */
import { useEffect } from 'react'
import { schema } from '@core/model/schema'
import { useDoc } from '@renderer/state/doc'
import { toast } from '@renderer/state/ui'
import { onLayout } from '@renderer/editor/events'
import { NO_LIST, useMailings } from './store'

export function MailingsHost(): null {
  useEffect(() => {
    const api = window.api?.merge
    if (!api) return
    void api.takeDocument().then(merged => {
      if (!merged) return
      useDoc.getState().setDocument(schema.nodeFromJSON(JSON.parse(merged.doc)))
      useDoc.setState({ untitledName: merged.title, dirty: true })
    }).catch(e => toast(`The merged document could not be opened. ${e instanceof Error ? e.message : ''}`, 8000))
    const look = () => { const { generation, filePath } = useDoc.getState(); if (filePath) setTimeout(() => void api.remembered().then(r => {
      if (!r || useDoc.getState().generation !== generation || useMailings.getState().list) return
      useMailings.setState({ remembered: { name: r.name, missing: r.missing } })
      toast(r.missing ? `The recipient list ${r.name} used with this document was moved or deleted. Choose it with Mailings > Select Recipients.` : `This document was used with the recipient list ${r.name}. To use it again, choose Mailings > Select Recipients.`, 9000)
    }).catch(() => {}), 0) }
    const off = useDoc.subscribe((s, prev) => {
      if (s.generation !== prev.generation) { useMailings.setState(NO_LIST); look() }
      // Saved for the first time, or under another name: link the list to that file.
      else if (s.filePath !== prev.filePath && useMailings.getState().source) void import('./actions').then(a => a.remember())
    })
    // Pages are drawn again after edits: fill in their header and footer fields once more.
    const offLayout = onLayout(() => { if (useMailings.getState().preview) void import('./actions').then(a => a.previewStories()) })
    const offHighlight = useMailings.subscribe(s => document.documentElement.toggleAttribute('data-merge-highlight', s.highlight))
    return () => { off(); offLayout(); offHighlight() }
  }, [])
  return null
}
