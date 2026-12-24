import { useEffect, useRef, useState, type JSX } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowUp, Check, ChevronDown, Clock3, ExternalLink, LoaderCircle, Plus, Settings2, Square, FileText, X } from 'lucide-react'
import { FilePenLine, MapPin, Paperclip, RotateCcw, Trash2 } from 'lucide-react'
import type { ClaudeSettings, ClaudeStatus, SessionSummary } from '@core/api/protocol'
import { CLAUDE_EFFORTS, CLAUDE_MODELS, CLAUDE_POLICY_NOTICE, CLAUDE_POLICY_URL, DEFAULT_CLAUDE_EFFORT, DEFAULT_CLAUDE_MODEL, type ClaudeEffort, type ClaudeModel } from '@core/api/protocol'
import { useUi } from '@renderer/state/ui'
import { ClaudeLogo } from './ClaudeLogo'
import { ensureChatBridge, useChat, type ChatMessage, type ToolCard } from './chat'
import { jumpToBlock } from './executor'
import { liveContext } from './executor'
import { isReadTool } from '@core/api'
import { boundedResult } from '@core/api/output'
import './claude.css'
import { ACCEPT, attachFiles, clearAttachments, removeAttachment, takeAttachments, useAttachments } from './attachments'
import { blockOf, documentChanges } from './changes'
import { needsMore, suggestPrompts, type Suggestion } from './prompts'
import { asksForReview, useReviewMode } from './reviewMode'
import { findBlockById } from '@core/model/document'
import { listChanges, readPassage } from '@core/commands'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { resolveApproval, useApprovals } from './approvals'
import { Exit, usePresentList } from '@renderer/motion/Exit'
import { motionState } from '@renderer/motion/presence'
import { takeQuestion } from './ask'

const defaultSettings: ClaudeSettings = { model: DEFAULT_CLAUDE_MODEL, effort: DEFAULT_CLAUDE_EFFORT, allowWeb: false, allowLocalTools: false, cliPath: '', hasApiKey: false }
const short = (value: unknown, limit = 100): string => { const text = typeof value === 'string' ? value : JSON.stringify(value); return text?.length > limit ? text.slice(0, limit) + '…' : text ?? '' }

function Tool({ call }: { call: ToolCard }): JSX.Element {
  const block = blockOf(call)
  const safeArgs = boundedResult(call.args)
  const summary = [call.tool.replaceAll('_', ' '), typeof call.args.action === 'string' ? call.args.action.replaceAll('_', ' ') : '', typeof call.result?.message === 'string' ? call.result.message : ''].filter(Boolean).join(' · ')
  return <details className={`claude-tool ${call.error ? 'claude-tool-error' : ''}`}>
    <summary>{call.done ? call.error ? <X size={13} /> : <Check size={13} /> : <LoaderCircle className="claude-spin" size={13} />}<span>{summary}</span><small>{short(safeArgs, 35)}</small><ChevronDown size={12} /></summary>
    <div className="claude-tool-body"><div className="claude-tool-label">Arguments</div><pre>{short(JSON.stringify(safeArgs, null, 2), 6000)}</pre>{call.error ? <p role="alert">{call.error}</p> : call.done ? <><div className="claude-tool-label">Result</div><pre>{short(JSON.stringify(boundedResult(call.result ?? {}), null, 2), 6000)}</pre></> : <p>Waiting for document…</p>}
      {block && <button className="claude-jump" onClick={() => { if (!jumpToBlock(block)) useChat.setState({ error: "That part of the document no longer exists." }) }}><FileText size={13} /> Jump to text</button>}
    </div>
  </details>
}

const currentSuggestions = (): Suggestion[] => { const { state } = useDoc.getState(); return suggestPrompts(state, { changes: listChanges(state.doc).length, attachments: useAttachments.getState().files.length }) }
/** Suggestions for the open document, refreshed a moment after it or the selection changes while they are visible. */
function useSuggestions(active: boolean): Suggestion[] {
  const [list, setList] = useState<Suggestion[]>(currentSuggestions)
  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => { timer = undefined; setList(old => { const next = currentSuggestions(); return JSON.stringify(old) === JSON.stringify(next) ? old : next }) }, later = () => { timer ??= setTimeout(update, 600) }
    update()
    const offDoc = useDoc.subscribe((s, prev) => { if (s.state.doc !== prev.state.doc || !s.state.selection.eq(prev.state.selection)) later() }), offFiles = useAttachments.subscribe(later)
    return () => { offDoc(); offFiles(); if (timer) clearTimeout(timer) }
  }, [active])
  return list
}

/** What this reply changed, each with a link to the place. */
function Changes({ message }: { message: ChatMessage }): JSX.Element | null {
  const changes = documentChanges(message.tools), [all, setAll] = useState(false)
  if (!changes.length) return null
  const { doc } = useDoc.getState().state
  return <div className="claude-changes"><strong>Changed in the document</strong><ul>{(all ? changes : changes.slice(0, 6)).map(c => {
    const found = c.block ? findBlockById(doc, c.block) : null, full = found ? readPassage(doc, found.pos, found.pos + found.node.nodeSize).text.trim() : '', text = full.slice(0, 60), label = `${c.label}${c.count > 1 ? ` (${c.count})` : ''}`
    return <li key={c.key}>{found ? <button type="button" title="Show in the document" onClick={() => { jumpToBlock(c.block!) }}><MapPin size={11} /> {label}{text ? <span>“{text}{full.length > 60 ? '…' : ''}”</span> : null}</button> : <span className="claude-change-gone">{label}</span>}</li>
  })}</ul><div className="claude-change-actions">{changes.length > 6 && !all && <button type="button" onClick={() => setAll(true)}>Show all {changes.length}</button>}{listChanges(doc).some(c => c.author === 'Claude') && <button type="button" onClick={() => useUi.getState().set({ rightPane: 'reviewing' })}>Review tracked changes</button>}</div></div>
}

export function ClaudePanel(): JSX.Element {
  const chat = useChat()
  const approvals = useApprovals(s => s.items)
  // Resolved/expired approval cards collapse out instead of vanishing.
  const approvalCards = usePresentList(approvals, a => a.id)
  const [input, setInput] = useState('')
  const [settings, setSettings] = useState<ClaudeSettings>(defaultSettings)
  const [status, setStatus] = useState<ClaudeStatus | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [history, setHistory] = useState<SessionSummary[]>([])
  const [apiKey, setApiKey] = useState('')
  const [cliPath, setCliPath] = useState('')
  const [saving, setSaving] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const ready = Boolean(window.api?.claude?.send)
  const files = useAttachments(s => s.files), review = useReviewMode(), filePath = useDoc(s => s.filePath)
  const suggestions = useSuggestions(!chat.messages.length)
  const picker = useRef<HTMLInputElement>(null), [dropping, setDropping] = useState(false)
  const document_ = () => ({ path: useDoc.getState().filePath, name: documentTitle() })
  // Earlier chats about this document can be reopened from the empty panel; Save As moves the chat along.
  useEffect(() => { if (!ready) return; if (useChat.getState().messages.length) void window.api.claude.chatDocument(document_()).catch(() => {}); else void window.api.claude.history().then(setHistory).catch(() => {}) }, [filePath])
  const report = (err: unknown) => useChat.setState({ error: err instanceof Error ? err.message : String(err) })
  const openLink = (url?: string) => { if (url && /^https?:\/\//i.test(url)) void window.api.claude.openLink(url).catch(report) }
  const refreshStatus = () => window.api.claude.status().then(setStatus).catch(report)
  useEffect(() => {
    ensureChatBridge()
    if (!ready) return
    void window.api.claude.settings().then(s => { setSettings(s); setCliPath(s.cliPath) }).catch(report)
    void refreshStatus()
  }, [])
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [chat.messages, chat.busy])
  // UI commands ("Ask Claude", "New chat") from the ribbon, menu and shortcuts.
  const newChatRef = useRef<() => Promise<void>>(async () => {})
  const askRef = useRef<() => void>(() => {})
  useEffect(() => {
    const onCommand = (e: Event) => {
      const kind = (e as CustomEvent<{ kind?: string }>).detail?.kind
      if (kind === 'newChat') void newChatRef.current()
      else if (kind === 'focus') textarea.current?.focus()
      else if (kind === 'ask') askRef.current()
    }
    // A question asked from command search or help before this panel had loaded.
    askRef.current()
    window.addEventListener('quill:claude', onCommand)
    return () => window.removeEventListener('quill:claude', onCommand)
  }, [])
  async function send(text = input, again = false): Promise<void> {
    if (!text.trim() || chat.busy || !ready || status?.ready === false || files.some(f => f.state === 'reading')) return
    const attachments = again ? [] : takeAttachments()
    if (!again) { useChat.getState().append({ id: crypto.randomUUID(), role: 'user', text: text.trim(), ...(attachments.length ? { attachments: attachments.map(a => a.name) } : {}) }); setInput('') }
    useChat.setState({ busy: true }); useReviewMode.setState({ turn: asksForReview(text) })
    const request = again ? `Try that again, differently. If your last reply changed the document, revise those changes instead of adding to them.\n\nMy request was: ${text.trim()}` : text.trim()
    try { await window.api.claude.send({ text: request, context: liveContext(), document: document_(), ...(attachments.length ? { attachments } : {}) }) } catch (err) { report(err); useChat.setState({ busy: false }); useReviewMode.setState({ turn: false }) }
    textarea.current?.focus()
  }
  /** Ask for another version of the last reply. */
  async function tryAgain(): Promise<void> {
    const { messages } = useChat.getState(), at = messages.map(m => m.role).lastIndexOf('user')
    if (at < 0 || chat.busy) return
    // The document keeps what the old reply did; the new one is told to revise it.
    useChat.setState({ messages: messages.slice(0, at + 1), error: '' }); await send(messages[at].text, true)
  }
  const suggest = (s: Suggestion): void => { if (needsMore(s)) { setInput(s.prompt.replace(/ ?…$/, ' ')); setTimeout(() => { const el = textarea.current; if (!el) return; el.focus(); const gap = el.value.indexOf('…'); if (gap >= 0) el.setSelectionRange(gap, gap + 1); else el.setSelectionRange(el.value.length, el.value.length) }, 0) } else void send(s.prompt) }
  async function deleteChat(s: SessionSummary): Promise<void> {
    if (!window.confirm(`Delete the chat “${s.title}”? This can’t be undone.`)) return
    try { await window.api.claude.deleteChat(s.id); setHistory(h => h.filter(x => x.id !== s.id)); if (useChat.getState().sessionId === s.id) { chat.reset(); useChat.setState({ sessionId: '' }) } } catch (err) { report(err) }
  }
  async function signIn(): Promise<void> { try { await window.api.claude.login() } catch (err) { report(err) } }
  async function saveSettings(patch: Partial<ClaudeSettings> & { apiKey?: string }): Promise<void> {
    setSaving(true)
    try { const next = await window.api.claude.updateSettings(patch); setSettings(next); setApiKey(''); await refreshStatus() } catch (err) { report(err) } finally { setSaving(false) }
  }
  async function newChat(): Promise<void> {
    try { await window.api.claude.newChat(); chat.reset(); clearAttachments(); useChat.setState({ sessionId: '' }); setShowHistory(false); textarea.current?.focus() } catch (err) { report(err) }
  }
  newChatRef.current = newChat
  // Send it when Claude can take it; otherwise leave it in the box for the person to send.
  askRef.current = () => { const q = takeQuestion(); if (!q) return; if (chat.busy || !ready || status?.ready === false) { setInput(q); textarea.current?.focus() } else void send(q) }
  async function toggleHistory(): Promise<void> {
    setShowHistory(!showHistory)
    if (!showHistory) try { setHistory(await window.api.claude.history()) } catch (err) { report(err) }
  }
  async function resume(id: string): Promise<void> {
    try { const messages = await window.api.claude.resume(id); chat.reset(messages); useChat.setState({ sessionId: id }); setShowHistory(false) } catch (err) { report(err) }
  }
  const here = history.filter(s => filePath ? s.document?.path === filePath : false), others = history.filter(s => !here.includes(s))
  const chatRow = (s: SessionSummary) => <div key={s.id} className="claude-history-row"><button onClick={() => void resume(s.id)} title={s.document?.path ?? s.title}><span>{s.title}</span><small>{!here.includes(s) && s.document ? `${s.document.name} · ` : ''}{new Date(s.updatedAt).toLocaleDateString()}</small></button><button aria-label={`Delete chat ${s.title}`} title="Delete chat" onClick={() => void deleteChat(s)}><Trash2 size={13} /></button></div>
  const editing = chat.messages.some(m => m.tools?.some(t => !t.done && !isReadTool(t.tool, t.args)))
  const dragged = (e: React.DragEvent): boolean => ready && [...e.dataTransfer.types].includes('Files')
  return <section className={`claude-panel${dropping ? ' claude-dropping' : ''}`} aria-label="Document assistant"
    onDragOver={e => { if (dragged(e)) { e.preventDefault(); e.stopPropagation(); setDropping(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false) }} onDrop={e => { if (dragged(e)) { e.preventDefault(); e.stopPropagation(); setDropping(false); attachFiles(e.dataTransfer.files) } }}>
    <header className="claude-header"><div className="claude-title"><span className="claude-mark"><ClaudeLogo size={19} /></span><div><strong>Claude</strong><span>Document assistant</span></div></div><div className="claude-actions">
      <button title="Chat history" aria-label="Chat history" aria-expanded={showHistory} disabled={!ready || chat.busy} onClick={() => void toggleHistory()}><Clock3 size={16} /></button>
      <button title="New chat" aria-label="New chat" disabled={!ready} onClick={() => void newChat()}><Plus size={18} /></button>
      <button title="Assistant settings" aria-label="Assistant settings" aria-expanded={showSettings} disabled={!ready} onClick={() => { setShowSettings(!showSettings); setApiKey(''); setCliPath(settings.cliPath) }}><Settings2 size={16} /></button>
      <button title="Close panel (your chat stays open)" aria-label="Close Claude panel" onClick={() => useUi.getState().set({ showClaude: false })}><X size={17} /></button>
    </div></header>
    <div className="claude-toolbar"><span className={`claude-status-dot ${status?.ready ? 'claude-connected' : ''}`} /><span title={status?.message}>{!ready ? 'Desktop connection unavailable' : !status ? 'Checking connection…' : status.auth === 'api-key' ? 'API credentials' : status.auth === 'claude-code' ? 'Claude Code · signed in' : status.auth === 'missing' ? 'Setup needed' : 'Connection not verified'}</span><select aria-label="Claude model" title="Model" value={settings.model} disabled={chat.busy || saving || !ready} onChange={e => void saveSettings({ model: e.target.value as ClaudeModel })}>{CLAUDE_MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select><select className="claude-effort" aria-label="Reasoning effort" title="Reasoning effort" value={settings.effort} disabled={chat.busy || saving || !ready} onChange={e => void saveSettings({ effort: e.target.value as ClaudeEffort })}>{CLAUDE_EFFORTS.map(x => <option key={x.id} value={x.id}>{x.label} effort</option>)}</select></div>
    <Exit>{showSettings && <div className="claude-settings" data-motion="drawer" data-state="open"><div className="claude-section-title"><strong>Assistant settings</strong><button aria-label="Close settings" onClick={() => { setShowSettings(false); setApiKey('') }}><X size={15} /></button></div>
      <label className="claude-toggle"><input type="checkbox" checked={settings.allowWeb} disabled={saving || chat.busy} onChange={e => void saveSettings({ allowWeb: e.target.checked })} /><span>Allow web search & fetch<small>Document contents are not sent to websites unless you ask.</small></span></label>
      <label className="claude-toggle"><input type="checkbox" checked={settings.allowLocalTools} disabled={saving || chat.busy} onChange={e => { if (!e.target.checked || window.confirm('Local tools can read and change files and run shell commands with your OS permissions. Only enable this for trusted requests. Enable local tools?')) void saveSettings({ allowLocalTools: e.target.checked }) }} /><span>Advanced: allow local tools<small className="claude-warning">Can read/write your files and execute commands. Not a sandbox.</small></span></label>
      <label>Claude executable override<input value={cliPath} onChange={e => setCliPath(e.target.value)} placeholder="Automatic (your installed Claude Code)" spellCheck={false} /></label>
      <small>{status?.cliPath ? <>Using {status.cliSource === 'installed' ? 'your installed Claude Code' : status.cliSource === 'custom' ? 'the Claude Code you chose' : 'the Claude Code bundled with Mythra Quill'}: <code>{status.cliPath}</code></> : 'Claude Code not found yet.'}</small>
      <label>Optional: your own Anthropic API key<input type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder={settings.hasApiKey ? 'Key configured — enter to replace' : 'sk-ant-…'} /></label>
      <small>{status?.secureStorage ? 'API key encrypted with your operating system’s secure storage.' : 'Secure storage unavailable: new keys stay in memory only until Mythra Quill quits.'} Only needed if you prefer API billing instead of your Claude subscription. Settings changes restart the agent, preserving chat history.</small>
      <small>When you send a message, your selection and document context go to your configured AI provider. Claude Code saves chat and tool history locally.</small>
      <div className="claude-settings-buttons"><button className="claude-primary" disabled={saving || chat.busy} onClick={() => void saveSettings({ cliPath, ...(apiKey.trim() ? { apiKey } : {}) })}>{saving ? 'Saving…' : 'Save settings'}</button>{settings.hasApiKey && <button disabled={saving || chat.busy} onClick={() => void saveSettings({ apiKey: '' })}>Remove stored key</button>}<button onClick={() => void signIn()}>Sign in with Claude Code</button><button onClick={() => void refreshStatus()}>Check connection</button></div>
      <p className="claude-policy">{CLAUDE_POLICY_NOTICE} <a href={CLAUDE_POLICY_URL} onClick={e => { e.preventDefault(); openLink(CLAUDE_POLICY_URL) }}>Read policy <ExternalLink size={11} /></a></p>
    </div>}</Exit>
    <Exit>{showHistory && <div className="claude-history" data-motion="drawer" data-state="open"><strong>Recent chats</strong><p>Chats remember conversations, not document versions. Resuming operates on the current document.</p>{here.length > 0 && <><h4>This document</h4>{here.map(chatRow)}</>}{others.length > 0 && <>{here.length > 0 && <h4>Other chats</h4>}{others.map(chatRow)}</>}{!history.length && <p>No saved chats yet.</p>}</div>}</Exit>
    <div className="claude-messages" role="log" aria-label="Chat messages" aria-live="polite" aria-busy={chat.busy}>
      {!chat.messages.length && <div className="claude-empty"><div className="claude-empty-grid" aria-hidden="true"><span>¶</span><i /><i /><i /><i /><i /></div><h2>Write it together.</h2><p>Ask Claude to draft, edit, format, or review your document. Every edit is visible and undoable.</p><div className="claude-suggestions">{suggestions.map(s => <button key={s.label} disabled={chat.busy || !ready || status?.ready === false} onClick={() => suggest(s)}>{s.label}<ArrowUp size={14} /></button>)}</div>{here[0] && <button type="button" className="claude-resume" onClick={() => void resume(here[0].id)}><Clock3 size={12} /> Continue: {here[0].title}</button>}</div>}
      {status?.ready === false && <div className="claude-setup"><strong>Connect your assistant</strong><p>{status.message}</p><div className="claude-settings-buttons"><button className="claude-primary" onClick={() => void signIn()}>Sign in with Claude Code</button><button onClick={() => void refreshStatus()}>I’ve signed in — check again</button><button onClick={() => setShowSettings(true)}>Other options</button></div><small>Opens a terminal running <code>claude auth login</code>. Sign-in happens in Claude Code and Anthropic’s own page; Mythra Quill never sees your credentials.</small></div>}
      {chat.messages.map((m, i) => <article key={m.id} className={`claude-message claude-message-${m.role}`}><div className="claude-message-author">{m.role === 'user' ? 'You' : 'Claude'}</div>{m.attachments?.map(name => <span key={name} className="claude-file"><Paperclip size={11} />{name}</span>)}{m.thinking && <details className="claude-thinking"><summary>Thinking</summary><p>{m.thinking}</p></details>}{m.text && <div className="claude-markdown"><Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} onClick={e => { e.preventDefault(); openLink(href) }}>{children}</a>, img: ({ alt }) => <span>[Image: {alt ?? 'external image'}]</span> }}>{m.text}</Markdown></div>}{m.tools?.map(t => <Tool key={t.id} call={t} />)}{m.role === 'assistant' && !(chat.busy && i === chat.messages.length - 1) && <Changes message={m} />}{m.role === 'assistant' && i === chat.messages.length - 1 && !chat.busy && <button type="button" className="claude-again" onClick={() => void tryAgain()}><RotateCcw size={12} /> Try again</button>}</article>)}
      {chat.busy && <div className="claude-working"><LoaderCircle size={13} className="claude-spin" />{editing ? 'Claude is editing…' : 'Claude is working…'}</div>}
      {chat.error && <div className="claude-error" role="alert"><button aria-label="Dismiss error" onClick={() => useChat.setState({ error: '' })}><X size={13} /></button>{chat.error}</div>}<div ref={bottom} />
    </div>
    <footer className="claude-footer">{approvalCards.map(({ item: a, closing }) => <div className="claude-approval" key={a.id} role="alert" data-motion="drawer" data-state={motionState(closing)} inert={closing} style={{ maxHeight: 600 }}><strong>Allow this document change?</strong><p>{a.description}</p><small>This may remove or replace existing contents. Approval expires after one minute. You can undo completed edits.</small><div><button onClick={() => resolveApproval(a.id, false)}>Decline</button><button className="claude-primary" onClick={() => resolveApproval(a.id, true)}>Allow change</button></div></div>)}<form className="claude-composer" onSubmit={e => { e.preventDefault(); void send() }}>{files.length > 0 && <div className="claude-files">{files.map(f => <span key={f.id} className={`claude-file${f.state === 'error' ? ' claude-file-error' : ''}`} title={f.error ?? f.name}>{f.state === 'reading' ? <LoaderCircle size={11} className="claude-spin" /> : <Paperclip size={11} />}{f.name}{f.error && <em>{f.error}</em>}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => removeAttachment(f.id)}><X size={11} /></button></span>)}</div>}<textarea ref={textarea} aria-label="Message Claude" onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); attachFiles(e.clipboardData.files) } }} placeholder="Ask about your document…" value={input} rows={3} disabled={!ready} onChange={e => setInput(e.target.value)} onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !composing.current && e.keyCode !== 229) { e.preventDefault(); void send() } }} /><div className="claude-composer-bottom"><button type="button" className="claude-tool-btn" aria-label="Attach files" title="Attach files or pictures. Claude can read them; they aren’t added to the document" disabled={!ready} onClick={() => picker.current?.click()}><Paperclip size={14} /></button><input ref={picker} type="file" multiple hidden accept={ACCEPT} onChange={e => { if (e.target.files) attachFiles(e.target.files); e.target.value = '' }} /><button type="button" className={`claude-tool-btn claude-review${review.on || review.turn ? ' on' : ''}`} aria-pressed={review.on || review.turn} disabled={!ready || chat.busy} title="Claude only suggests: its edits are tracked changes and comments you can accept or reject" onClick={() => useReviewMode.setState({ on: !review.on })}><FilePenLine size={13} /> Suggest only</button><span>{chat.busy ? '' : 'Enter to send'}</span>{chat.busy ? <button type="button" className="claude-stop" aria-label="Stop Claude" onClick={() => void window.api.claude.interrupt().catch(report)}><Square size={13} fill="currentColor" /> Stop</button> : <button type="submit" className="claude-send" aria-label="Send message" disabled={!input.trim() || !ready || status?.ready === false}><ArrowUp size={17} /></button>}</div></form>
      <div className="claude-footnote"><span>Check important results. Undo any edit.</span>{chat.cost > 0 && <span title={`${chat.inputTokens.toLocaleString()} input · ${chat.outputTokens.toLocaleString()} output tokens. SDK estimated cost; not a subscription invoice.`}>${chat.cost.toFixed(4)} estimated</span>}</div>
      {status?.auth === 'claude-code' && <button className="claude-policy-link" onClick={() => setShowSettings(true)}>Using your Claude Code sign-in · usage terms</button>}
    </footer>
  </section>
}
