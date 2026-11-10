import { expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import { assertTrustedSender, trustedRendererUrl } from './trusted'
it('only trusts the bundled entry or exact configured dev app pathname', () => {
  const entry = resolve('out/renderer/index.html'), url = pathToFileURL(entry).href
  expect(trustedRendererUrl(url, undefined, entry)).toBe(true)
  expect(trustedRendererUrl(url + '#section', undefined, entry)).toBe(true)
  expect(trustedRendererUrl(pathToFileURL(resolve('untrusted.html')).href, undefined, entry)).toBe(false)
  expect(trustedRendererUrl('https://evil.test', undefined, entry)).toBe(false)
  expect(trustedRendererUrl('http://localhost:5173/', 'http://localhost:5173/', entry)).toBe(true)
  expect(trustedRendererUrl('http://localhost:5173/other.html', 'http://localhost:5173/', entry)).toBe(false)
  expect(trustedRendererUrl('http://localhost:5174/', 'http://localhost:5173/', entry)).toBe(false)
  expect(trustedRendererUrl('http://user:pass@localhost:5173/', 'http://localhost:5173/', entry)).toBe(false)
})
it('rejects subframes before consulting sender URL', () => {
  expect(() => assertTrustedSender({ senderFrame: {}, sender: { mainFrame: {}, getURL: () => 'file:///x' } } as unknown as IpcMainInvokeEvent)).toThrow('main app frame')
})
