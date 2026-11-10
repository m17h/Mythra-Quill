/** Minimal Vite client typings used by the chrome (import.meta.glob). */
interface ImportMeta {
  glob<T = unknown>(pattern: string, options: { eager: true; import?: string }): Record<string, T>
  glob<T = unknown>(pattern: string): Record<string, () => Promise<T>>
}
