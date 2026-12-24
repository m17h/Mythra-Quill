/** Dialogs as questions: await the answer inside a file operation. */
import { useUi, type DialogState } from '@renderer/state/ui'

/** Opens the dialog `build` makes and resolves with its answer, or with `cancelled` if it closes any other way. */
export function ask<T>(build: (answer: (value: T) => void) => DialogState, cancelled: T): Promise<T> {
  return new Promise(resolve => {
    const dialog = build(value => finish(value)), ui = useUi.getState()
    const stop = useUi.subscribe(s => { if (s.dialog !== dialog) setTimeout(() => finish(cancelled), 0) })
    const finish = (value: T) => { stop(); resolve(value) }
    ui.openDialog(dialog)
  })
}
/** The last button is the way out (Esc and the close box choose it too). */
export function askMessage(title: string, message: string, buttons: string[]): Promise<string> {
  return ask(answer => ({ type: 'message', title, message, buttons, onResult: answer }), buttons.at(-1)!)
}
export const tell = (title: string, message: string): void => useUi.getState().openDialog({ type: 'message', title, message })
