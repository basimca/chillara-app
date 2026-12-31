// The few movements that are not Framework7's own. Each leaves the final state in place.
const quiet = matchMedia('(prefers-reduced-motion: reduce)')
export const reduced = () => quiet.matches

export function fadeIn(el) {
  if (!reduced()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
}

const rolling = new WeakMap()
/** Counts an amount in paise up or down to `to`. */
export function roll(el, to, format) {
  const was = rolling.get(el)
  if (was?.to === to && was.format === format && el.textContent) return
  cancelAnimationFrame(was?.frame)
  const from = was?.now ?? to
  const state = { to, format, now: to, frame: 0 }
  rolling.set(el, state)
  if (from === to || reduced() || document.hidden) { el.textContent = format(to); return }
  const start = performance.now()
  const step = (time) => {
    const t = Math.min(1, Math.max(0, (time - start) / 350))
    state.now = t === 1 ? to : Math.round((from + (to - from) * (1 - (1 - t) ** 3)) / 100) * 100
    el.textContent = format(state.now)
    if (t < 1) state.frame = requestAnimationFrame(step)
  }
  step(start)
}

/** Forgets the count, so the next `roll` writes its total again. */
export function stopRoll(el) {
  cancelAnimationFrame(rolling.get(el)?.frame)
  rolling.delete(el)
}
