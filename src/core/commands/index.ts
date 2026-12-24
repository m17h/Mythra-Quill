/**
 * Document commands. UI (ribbon, keyboard, dialogs) and Claude tools BOTH go through these so
 * behaviour is identical. Most are ProseMirror `Command`s: `(state, dispatch?) => boolean`;
 * calling without dispatch answers "is this enabled?".
 */
export * from './query'
export * from './format'
export * from './insert'
export * from './tables'
export * from './comments'
export * from './trackChanges'
export * from './notes'
export * from './fields'
export * from './toc'
export * from './find'
export * from './styles'
export * from './text'
export * from './headerFooter'
export * from './objects'
export * from './document'
export * from './sections'
export * from './sort'
export * from './crossReferences'
export * from './proofing'
export * from './inspect'
export * from './replaceDocument'
export * from './contentControls'
