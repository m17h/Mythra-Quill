import type { JSX } from 'react'
import { lazyComponent } from '@renderer/util/lazyComponent'
import { toast } from '@renderer/state/ui'
import { MiniToolbar } from './MiniToolbar'
import { closeQuick, useQuick } from './session'

const QuickCard = lazyComponent(() => import('./QuickCard'), m => m.QuickCard, { onError: () => { closeQuick(); toast('Write with Claude could not be loaded. Please try again.', 6000) } })
/** Selection toolbar and the "Write with Claude" card. The card is its own chunk, loaded when first opened. */
export function QuickHost(): JSX.Element {
  const open = useQuick(s => s.card !== null)
  return <><MiniToolbar />{open && <QuickCard />}</>
}
