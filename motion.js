// Movement helpers. Each one leaves the final state in place, so a skipped animation loses nothing.
const quiet = matchMedia('(prefers-reduced-motion: reduce)')
export const reduced = () => quiet.matches

const OUT = 'cubic-bezier(.16, 1, .3, 1)'

/** Fades nodes in one after another from an offset. */
export function enter(nodes, { x = 0, y = 0 } = {}) {
  if (reduced()) return
  nodes.slice(0, 10).forEach((el, i) => el.animate(
    [{ transform: `translate(${x}px, ${y}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 380, delay: i * 35, easing: OUT, fill: 'backwards' }))
}

const rolling = new WeakMap()
/** Counts an amount in paise up or down to `to`. */
export function roll(el, to, format) {
  const was = rolling.get(el)
  if (was?.to === to && el.textContent) return
  cancelAnimationFrame(was?.frame)
  const from = was?.now ?? 0
  const state = { to, now: to, frame: 0 }
  rolling.set(el, state)
  if (reduced() || document.hidden) { el.textContent = format(to); return }
  const start = performance.now()
  const step = (time) => {
    const t = Math.min(1, Math.max(0, (time - start) / 650))
    state.now = t === 1 ? to : Math.round((from + (to - from) * (1 - (1 - t) ** 4)) / 100) * 100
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

/** Where the keyed rows near the top of the page are now, to pass to `shift` after a redraw. */
export const places = (root) =>
  new Map([...root.querySelectorAll('[data-key]')].slice(0, 40).map((el) => [el.dataset.key, el.getBoundingClientRect().top]))

const born = new Map()
/** Slides rows from their old places to their new ones, and brings new rows in. */
export function shift(root, before) {
  if (reduced()) return
  const now = performance.now()
  for (const [key, time] of born) if (now - time > 500) born.delete(key)
  const rows = [...root.querySelectorAll('[data-key]')].slice(0, 40)
  const tops = rows.map((el) => el.getBoundingClientRect().top)
  rows.forEach((el, i) => {
    const { key } = el.dataset
    if (!before.has(key) && !born.has(key)) born.set(key, now)
    if (born.has(key)) {
      // One save can redraw twice, so a new row carries on from where it was.
      el.animate([{ transform: 'translateY(-14px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: OUT })
        .currentTime = now - born.get(key)
    } else if (Math.abs(before.get(key) - tops[i]) > 1) {
      el.animate([{ transform: `translateY(${before.get(key) - tops[i]}px)` }, { transform: 'none' }], { duration: 340, easing: OUT })
    }
  })
}

/** Throws a copy of `el` to the top of the screen, where it falls into the pile as a coin. */
export function toss(el) {
  if (reduced() || !el) return
  const box = el.getBoundingClientRect()
  const copy = el.cloneNode(true)
  copy.classList.add('tossed')
  copy.style.left = `${box.left}px`
  copy.style.top = `${box.top}px`
  document.body.append(copy)
  copy.animate([
    { transform: 'none', opacity: 1, easing: 'cubic-bezier(.3, 0, .6, 1)' },
    { transform: `translate(${(innerWidth / 2 - box.left - box.width / 2) * .7}px, ${-box.top * .8}px) rotate(300deg) scale(1.25)`, opacity: 1, offset: .8 },
    { transform: `translate(${innerWidth / 2 - box.left - box.width / 2}px, ${-box.top - 60}px) rotate(400deg) scale(1.1)`, opacity: 0 },
  ], { duration: 420 }).finished.catch(() => {}).then(() => copy.remove())
}
