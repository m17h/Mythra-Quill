/** File-type detection by extension. Dependency-free, so callers can use it without loading the importers. */
export type ImportFormat = 'docx' | 'txt' | 'md' | 'html' | 'rtf' | 'odt'
const FORMATS: Record<string, ImportFormat> = { docx: 'docx', docm: 'docx', dotx: 'docx', dotm: 'docx', rtf: 'rtf', odt: 'odt', ott: 'odt', txt: 'txt', text: 'txt', md: 'md', markdown: 'md', html: 'html', htm: 'html' }
export const extensionOf = (path: string): string => /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
export const formatForPath = (path: string): ImportFormat | null => FORMATS[extensionOf(path)] ?? null
/** Files that open as a new document based on them. */
export const isTemplatePath = (path: string): boolean => ['dotx', 'dotm', 'ott'].includes(extensionOf(path))
/** Known document types the app can only explain, not read. */
export const isForeignPath = (path: string): boolean => ['doc', 'dot', 'pages', 'wps', 'wpd', 'gdoc'].includes(extensionOf(path))
