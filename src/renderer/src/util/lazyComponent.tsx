/**
 * Code-split components without Suspense. React.lazy + <Suspense> holds freshly loaded content back
 * for React's ~300 ms Suspense reveal throttle, so every dialog/panel would open noticeably late on
 * first use (even when its chunk is already cached). A lazyComponent renders its fallback while the
 * chunk loads and the real component the moment it arrives; once loaded it renders synchronously.
 */
import { useEffect, useState, type ComponentType, type JSX } from 'react'

export interface LazyComponent<P extends object> {
  (props: P): JSX.Element | null
  /** Start loading now (idempotent). Resolves with the component. */
  preload(): Promise<ComponentType<P>>
  /** The component if its chunk has loaded, else null. */
  loaded(): ComponentType<P> | null
}

export function lazyComponent<M, P extends object>(
  load: () => Promise<M>,
  pick: (module: M) => ComponentType<P>,
  options: { fallback?: (props: P) => JSX.Element | null; onError?: (error: unknown) => void } = {}
): LazyComponent<P> {
  let component: ComponentType<P> | null = null
  let pending: Promise<ComponentType<P>> | null = null
  const preload = (): Promise<ComponentType<P>> => {
    pending ??= load().then(m => (component = pick(m)), error => { pending = null; throw error })
    return pending
  }
  function Lazy(props: P): JSX.Element | null {
    const [Loaded, setLoaded] = useState<ComponentType<P> | null>(() => component)
    useEffect(() => {
      if (Loaded) return
      let live = true
      preload().then(c => { if (live) setLoaded(() => c) }, error => {
        if (!live) return
        console.error('Could not load a part of Mythra Quill:', error)
        options.onError?.(error)
      })
      return () => { live = false }
    }, [Loaded])
    if (Loaded) return <Loaded {...props} />
    return options.fallback ? options.fallback(props) : null
  }
  return Object.assign(Lazy, { preload, loaded: () => component })
}
