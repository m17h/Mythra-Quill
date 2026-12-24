/**
 * Put text on the clipboard from a button. The app denies the web clipboard permission, so this uses the copy
 * command, which needs only the user's click.
 */
export function copyOut(plain: string, html?: string): boolean {
  const fill = (e: ClipboardEvent): void => {
    e.preventDefault(); e.stopImmediatePropagation()
    e.clipboardData?.setData('text/plain', plain)
    if (html) e.clipboardData?.setData('text/html', html)
  }
  window.addEventListener('copy', fill, true)
  try { return document.execCommand('copy') } catch { return false } finally { window.removeEventListener('copy', fill, true) }
}
