/** Editing restrictions in .docx: w:documentProtection, w:writeProtection and Mark as Final. */
import type { DocProtection, DocSettings } from '../../model/schema'
import { all, child, on, tag, txt, xml, type X } from './xml'

const EDIT: Record<DocProtection['mode'], string> = { readOnly: 'readOnly', comments: 'comments', trackedChanges: 'trackedChanges', forms: 'forms' }
const SIDS: Record<string, string> = { 4: 'SHA-1', 12: 'SHA-256', 13: 'SHA-384', 14: 'SHA-512' }
export function protectionXml(s: DocSettings): string {
  const p = s.protection, sid = Object.keys(SIDS).find(k => SIDS[k] === (p?.algorithm ?? 'SHA-512'))
  return (s.readOnlyRecommended ? tag('w:writeProtection', { 'w:recommended': 1 }) : '')
    + (p ? tag('w:documentProtection', { 'w:edit': EDIT[p.mode], 'w:enforcement': 1, ...(p.hash ? { 'w:cryptProviderType': 'rsaAES', 'w:cryptAlgorithmClass': 'hash', 'w:cryptAlgorithmType': 'typeAny', 'w:cryptAlgorithmSid': sid, 'w:cryptSpinCount': p.spinCount, 'w:hash': p.hash, 'w:salt': p.salt } : {}) }) : '')
}
export function readProtection(settings: X | undefined, custom: X | undefined): Partial<DocSettings> {
  const out: Partial<DocSettings> = {}, p = child(settings, 'documentProtection')?.attrs
  const mode = (Object.keys(EDIT) as DocProtection['mode'][]).find(m => EDIT[m] === p?.edit)
  // Without enforcement Word only remembers the last choice.
  if (p && mode && ['1', 'true', 'on'].includes(p.enforcement ?? '')) {
    const hash = p.hashValue ?? p.hash
    out.protection = { mode, ...(hash ? { hash, salt: p.saltValue ?? p.salt ?? '', spinCount: Number(p.spinCount ?? p.cryptSpinCount ?? 0) || 0, algorithm: p.algorithmName ?? SIDS[p.cryptAlgorithmSid ?? ''] ?? 'SHA-1' } : {}) }
    if (mode === 'trackedChanges') out.trackChanges = true
  }
  if (on(child(settings, 'writeProtection')) && ['1', 'true', 'on'].includes(child(settings, 'writeProtection')!.attrs.recommended ?? '')) out.readOnlyRecommended = true
  if (all(custom, 'property').some(x => x.attrs.name === '_MarkAsFinal' && /^(1|true)$/i.test(txt(x).trim()))) out.markedFinal = true
  return out
}
export const CUSTOM_PROPERTIES_TYPE = 'application/vnd.openxmlformats-officedocument.custom-properties+xml'
export const finalPropertyXml = (): string => xml('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="_MarkAsFinal"><vt:bool>true</vt:bool></property></Properties>')
