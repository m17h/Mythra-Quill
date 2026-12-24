/**
 * Before every commit, React saves the selection of a focused `contentEditable` element, which means walking
 * every node of the document to count characters. On a long document that took longer than the edit itself,
 * and any status bar or ribbon update triggers it. ProseMirror keeps its own selection, so hide the property
 * from React (it checks `element.contentEditable === 'true'`). The attribute and `isContentEditable` still
 * say what the browser and other code need.
 */
export function skipReactSelectionTracking(dom: HTMLElement): void {
  Object.defineProperty(dom, 'contentEditable', {
    configurable: true,
    get: () => dom.getAttribute('contenteditable') === 'false' ? 'false' : 'inherit',
    set: (v: string) => dom.setAttribute('contenteditable', String(v))
  })
}
