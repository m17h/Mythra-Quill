/** File-type detection by extension. Dependency-free, so callers can use it without loading the importers. */
export type ImportFormat = 'docx' | 'txt' | 'md' | 'html'
export const formatForPath = (path: string): ImportFormat | null => {
  const ext = /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase()
  return ext === 'docx' ? 'docx' : ext === 'txt' ? 'txt' : ext === 'md' || ext === 'markdown' ? 'md' : ext === 'html' || ext === 'htm' ? 'html' : null
}
