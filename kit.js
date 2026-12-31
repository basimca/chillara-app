// The one place that talks to Framework7: sheets, popups, toasts and swipes.
import Framework7, { confetti } from './vendor/ui.js'
import { h, $ } from './dom.js'
import { reduced } from './motion.js'

const app = new Framework7({ el: '#app', theme: 'ios', name: 'Chillara', darkMode: 'auto', touch: { touchClicksDistanceThreshold: 12 } })

/** Opens a sheet or popup over the page: the page cannot be reached, and Back closes it. */
function present(modal, focus) {
  const from = document.activeElement
  current?.close() // a message left over from the page would cover the sheet
  let back = null
  $('main').inert = true
  try {
    back = new CloseWatcher()
    back.onclose = () => modal.close()
  } catch { /* older browsers close with the buttons, the backdrop or Escape */ }
  modal.once('close', () => {
    back?.destroy()
    // Without an animation the sheet is gone at once, so wait out the second tap of a double tap.
    if (reduced()) setTimeout(release, 300)
    else release()
  })
  function release() {
    if (document.querySelector('.sheet-modal.modal-in, .popup.modal-in')) return
    $('main').inert = false
    // Saving draws the list again, so look for the same entry in the new one.
    const id = from?.dataset?.id
    const to = from?.isConnected ? from : id && document.querySelector(`[data-id="${CSS.escape(id)}"]`)
    to?.focus({ preventScroll: true })
  }
  modal.params.animate = !reduced()
  modal.open()
  focus?.focus({ preventScroll: true })
}

const sheets = new Map()
/** The sheet made from the element with this id. Drag its top bar down to close it. */
export function openSheet(id, focus) {
  if (!sheets.has(id)) {
    sheets.set(id, app.sheet.create({ el: `#${id}`, backdrop: true, swipeToClose: true, swipeHandler: '.sheet-top', closeOnEscape: true }))
  }
  const sheet = sheets.get(id)
  if (!sheet.opened) present(sheet, focus)
}
export const closeSheet = (id) => sheets.get(id)?.close()
export const sheetOpen = (id) => Boolean(sheets.get(id)?.opened)

export function popup(el, onclosed) {
  const it = app.popup.create({ el, closeOnEscape: true })
  // Framework7 still uses the popup after this event, so let it finish first.
  it.once('closed', () => setTimeout(() => { onclosed(); it.destroy() }))
  present(it, el.querySelector('button'))
  return it
}

let current = null
/** A message with an optional action. Text is set as text, never as HTML. */
export function toast(text, action, label = 'Undo') {
  current?.close()
  const el = h('div', { class: 'toast toast-bottom toast-horizontal-center' }, h('div', { class: 'toast-content' },
    h('div', { class: 'toast-text' }, text),
    action && h('button', { type: 'button', class: 'toast-button', onclick: () => { it.close(); action() } }, label)))
  const it = app.toast.create({ el, closeTimeout: 6000, destroyOnClose: true, animate: !reduced() })
  current = it
  it.once('close', () => {
    if (current === it) current = null
    setTimeout(() => el.remove(), 500) // closed before it was ever drawn, it would never leave by itself
  })
  it.open()
  $('say').textContent = text
}

/** Closes a swiped row. False if it was closed already, as on the second tap of a double tap. */
export function closeSwipe(li) {
  if (!li.classList.contains('swipeout-opened')) return false
  app.swipeout.close(li)
  return true
}
/** Slides a row away, then calls `after`, which must run even if the animation is cut short. */
export function slideAway(li, after) {
  if (reduced()) return after()
  li.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(-60%)', opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' })
    .finished.catch(() => {}).then(after)
}

let paper = null
/** A short burst of confetti in the app's own colours. */
export function burst() {
  if (reduced()) return
  // Drawn on the page: a worker would need a looser security policy.
  paper ||= confetti.create($('confetti'), { resize: true, useWorker: false })
  paper({ particleCount: 70, spread: 75, startVelocity: 38, ticks: 140, origin: { y: 0.75 }, colors: ['#f2b21b', '#18181b', '#a1a1aa', '#ffffff'] })
}
