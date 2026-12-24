/** Commands whose enabled/checked state lives outside the document, UI and view stores announce changes here. */
import { create } from 'zustand'
export const useCommandSignal = create<{ n: number }>(() => ({ n: 0 }))
export const commandStateChanged = (): void => useCommandSignal.setState(s => ({ n: s.n + 1 }))
