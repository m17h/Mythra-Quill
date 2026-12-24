/** Lightweight floating panel anchored to a screen rect (equation / footnote editors). */
export interface Popover { el: HTMLElement; close(): void }

export function openPopover(anchor: DOMRect, className: string, onClose: () => void): Popover {
  const el = document.createElement('div')
  el.className = `q-popover ${className}`
  el.style.position = 'fixed'
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - 420, anchor.left))}px`
  el.style.top = `${Math.min(window.innerHeight - 80, anchor.bottom + 6)}px`
  document.body.appendChild(el)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    document.removeEventListener('mousedown', outside, true)
    window.removeEventListener('blur', close)
    onClose()
    el.remove()
  }
  const outside = (e: MouseEvent) => { if (!el.contains(e.target as Node) && !(e.target as Element).closest?.('.rb-keep-note, .menu, .modal-backdrop')) close() }
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0)
  return { el, close }
}
