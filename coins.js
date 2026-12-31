// The coin pile: a small position-based 2D physics world and its canvas renderer.
import { look, TOKEN_INK } from './categories.js'

const GRAVITY = 1800
const H = 1 / 240 // fixed substep
const ITER = 8
const MU = 0.45
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/** Radius per coin. Amounts in paise; cube root keeps big spends from swallowing the pile. */
export function radii(amounts, width, zone) {
  const rs = amounts.map(a => clamp(8 + 2.2 * Math.cbrt(Math.max(0, a) / 100 || 0), 11, 30))
  const cap = 0.6 * Math.max(0, width * zone)
  // Coins that hit the floor of 7 no longer shrink, so the rest must shrink a bit more.
  for (let pass = 0; pass < 6; pass++) {
    let fixed = 0, free = 0
    for (const r of rs) r <= 7 ? (fixed += Math.PI * r * r) : (free += Math.PI * r * r)
    if (fixed + free <= cap + 1e-6 || !free) break
    const s = Math.sqrt(Math.max(0, cap - fixed) / free)
    rs.forEach((r, i) => { if (r > 7) rs[i] = Math.max(7, r * s) })
  }
  return rs
}

export class World {
  coins = []
  w = 0
  h = 0
  asleep = true
  #g = { x: 0, y: GRAVITY }
  #acc = 0
  #awake = 0
  #mark = 0

  constructor({ corner = 0 } = {}) { this.corner = corner }

  get gravity() { return this.#g }
  set gravity(g) { this.#g = { x: g.x, y: g.y }; this.wake() }

  wake() {
    this.asleep = !this.coins.length
    this.#awake = this.#mark = this.#acc = 0
    for (const c of this.coins) this.#snapshot(c)
  }

  resize(w, h) {
    this.w = w; this.h = h
    if (w > 0 && h > 0) for (const c of this.coins) this.#contain(c)
    this.wake()
  }

  add(coin) {
    for (const k of ['x', 'y', 'vx', 'vy', 'angle', 'spin']) coin[k] ??= 0
    this.coins.push(coin)
    this.wake()
    return coin
  }

  remove(id) {
    const i = this.coins.findIndex(c => c.id === id)
    if (i < 0) return
    const [coin] = this.coins.splice(i, 1)
    this.wake()
    return coin
  }

  step(dt) {
    if (this.asleep || !(this.w > 0 && this.h > 0) || !(dt > 0)) return
    this.#acc += Math.min(dt, 0.1) // a long stall must not become a long catch-up
    while (this.#acc >= H - 1e-9 && !this.asleep) { this.#acc -= H; this.#substep() }
  }

  #snapshot(c) { c.sx = c.x; c.sy = c.y; c.sa = c.angle }

  // Deepest wall, floor or rounded-corner penetration, as [depth, nx, ny] with n pointing inwards.
  #walls(c, visit) {
    const { w, h } = this, k = this.corner, r = c.r
    if (w < 2 * r) c.x = w / 2
    else { visit(r - c.x, 1, 0); visit(c.x - (w - r), -1, 0) }
    visit(c.y - (h - r), 0, -1)
    if (r < k && c.y > h - k && (c.x < k || c.x > w - k)) {
      const dx = c.x - (c.x < k ? k : w - k), dy = c.y - (h - k), d = Math.hypot(dx, dy)
      if (d > 0) visit(d - (k - r), -dx / d, -dy / d)
    }
  }

  #contain(c) {
    this.#walls(c, (depth, nx, ny) => { if (depth > 0) { c.x += nx * depth; c.y += ny * depth } })
  }

  #substep() {
    const { coins } = this, g = this.#g
    this.#awake += H
    // Extra damping once a disturbance is old, so the pile always comes to rest.
    const damp = 0.999 - 0.08 * clamp(this.#awake - 1.5, 0, 2)
    for (const c of coins) {
      c.vx = (c.vx + g.x * H) * damp
      c.vy = (c.vy + g.y * H) * damp
      const v = Math.hypot(c.vx, c.vy)
      if (v > 1600) { c.vx *= 1600 / v; c.vy *= 1600 / v }
      c.px = c.x; c.py = c.y
      c.x += c.vx * H; c.y += c.vy * H
    }

    // Contacts: n points from a to b; a is null for walls. vn is the approach speed before solving.
    const contacts = []
    for (let i = 0; i < coins.length; i++) {
      const a = coins[i]
      this.#walls(a, (depth, nx, ny) => {
        if (depth > -1) contacts.push({ a: null, b: a, nx, ny, vn: a.vx * nx + a.vy * ny, push: 0 })
      })
      for (let j = i + 1; j < coins.length; j++) {
        const b = coins[j], dx = b.x - a.x, dy = b.y - a.y, reach = a.r + b.r + 1
        if (dx * dx + dy * dy >= reach * reach) continue
        const d = Math.hypot(dx, dy), nx = d ? dx / d : 0, ny = d ? dy / d : -1
        contacts.push({ a, b, nx, ny, vn: (b.vx - a.vx) * nx + (b.vy - a.vy) * ny, push: 0 })
      }
    }

    for (let it = 0; it < ITER; it++) {
      for (const k of contacts) {
        const { a, b } = k
        if (!a) continue
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, min = a.r + b.r
        if (d2 >= min * min) continue
        const d = Math.sqrt(d2)
        if (d) { k.nx = dx / d; k.ny = dy / d }
        const depth = min - d, ma = a.r * a.r, mb = b.r * b.r, fa = mb / (ma + mb)
        a.x -= k.nx * depth * fa; a.y -= k.ny * depth * fa
        b.x += k.nx * depth * (1 - fa); b.y += k.ny * depth * (1 - fa)
        k.push += depth
      }
      for (const k of contacts) {
        if (k.a) continue
        this.#walls(k.b, (depth, nx, ny) => {
          // match the wall this contact was made for
          if (depth > 0 && nx * k.nx + ny * k.ny > 0.9) {
            k.b.x += nx * depth; k.b.y += ny * depth
            k.push += depth; k.nx = nx; k.ny = ny
          }
        })
      }
    }
    for (const c of coins) {
      this.#contain(c)
      c.vx = (c.x - c.px) / H; c.vy = (c.y - c.py) / H
    }

    // Velocity pass: restitution (fading out at low speed) and friction with rolling.
    for (const { a, b, nx, ny, vn, push } of contacts) {
      if (!push) continue
      const ia = a ? 1 / (a.r * a.r) : 0, ib = 1 / (b.r * b.r), sum = ia + ib
      const e = 0.35 * clamp((-vn - 60) / 200, 0, 1)
      const rel = (b.vx - (a?.vx ?? 0)) * nx + (b.vy - (a?.vy ?? 0)) * ny
      const jn = (Math.max(0, -e * vn) - rel) / sum
      const tx = -ny, ty = nx
      const vt = (b.vx - (a?.vx ?? 0)) * tx + (b.vy - (a?.vy ?? 0)) * ty - b.spin * b.r - (a ? a.spin * a.r : 0)
      const limit = MU * (push / H) / sum
      const jt = clamp(-vt / (3 * sum), -limit, limit)
      b.vx += (jn * nx + jt * tx) * ib; b.vy += (jn * ny + jt * ty) * ib
      b.spin -= 2 * jt * ib / b.r
      if (a) {
        a.vx -= (jn * nx + jt * tx) * ia; a.vy -= (jn * ny + jt * ty) * ia
        a.spin -= 2 * jt * ia / a.r
      }
    }
    for (const c of coins) {
      // Rolling resistance: slow coins lose speed much faster, so nothing trundles on for seconds.
      if (Math.hypot(c.vx, c.vy) < 45) { c.vx *= 0.98; c.vy *= 0.98; c.spin *= 0.98 }
      c.spin = clamp(c.spin * (damp - 0.003), -40, 40)
      c.angle += c.spin * H
    }

    if ((this.#mark += H) < 0.25) return
    this.#mark = 0
    const still = coins.every(c => Math.hypot(c.x - c.sx, c.y - c.sy) < 1.3 &&
      Math.abs(c.angle - c.sa) * c.r < 1.3 && Math.hypot(c.vx, c.vy) < 25)
    for (const c of coins) this.#snapshot(c)
    if (still || this.#awake > 3.9) {
      this.sleep()
    }
  }

  sleep() {
    this.asleep = true
    for (const c of this.coins) c.vx = c.vy = c.spin = 0
  }
}

const shade = (hex, f) => `rgb(${[1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * f)).join(',')})`

export function mountCoins(canvas, { corner = 28, zone = 96, reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches } = {}) {
  const ctx = canvas.getContext('2d')
  const world = new World({ corner })
  const coins = new Map() // id -> coin, including ones still waiting to enter
  const sprites = new Map()
  let pending = [], dying = [], items = [], frame = 0, last = 0, onScreen = true, dpr = 1, tilted = 0, dead = false

  function sprite(key, r, paint) {
    let s = sprites.get(key)
    if (s) return s
    s = document.createElement('canvas')
    s.width = s.height = Math.ceil((r + 4) * 2 * dpr)
    const g = s.getContext('2d')
    g.scale(dpr, dpr)
    g.translate(s.width / dpr / 2, s.height / dpr / 2)
    paint(g, r)
    if (sprites.size >= 120) sprites.delete(sprites.keys().next().value)
    sprites.set(key, s)
    return s
  }

  const ring = (g, r, fill, stroke, width) => {
    g.beginPath(); g.arc(0, 0, r, 0, 2 * Math.PI)
    if (fill) { g.fillStyle = fill; g.fill() }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke() }
  }

  const face = (category, r) => sprite(`f ${category} ${r} ${dpr}`, r, g => {
    const { color, path } = look(category)
    ring(g, r, shade(color, 0.74))
    ring(g, r * 0.84, color)
    g.strokeStyle = shade(color, 0.52); g.lineWidth = 0.8
    g.beginPath()
    for (let i = 0, n = Math.round(r * 2.4); i < n; i++) {
      const a = i / n * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a)
      g.moveTo(c * r * 0.88, s * r * 0.88); g.lineTo(c * r * 0.98, s * r * 0.98)
    }
    g.stroke()
    ring(g, r * 0.7, null, shade(color, 0.76), 1)
    const k = r / 12 * 0.7, glyph = new Path2D(path)
    g.lineCap = g.lineJoin = 'round'
    for (const [dy, stroke, alpha] of [[0.8, '#fff', 0.4], [0, TOKEN_INK, 0.95]]) {
      g.save()
      g.translate(0, dy); g.scale(k, k); g.translate(-12, -12)
      g.globalAlpha = alpha; g.strokeStyle = stroke; g.lineWidth = 2.1
      g.stroke(glyph)
      g.restore()
    }
  })

  const shine = r => sprite(`h ${r} ${dpr}`, r, g => {
    const light = g.createRadialGradient(-r * 0.4, -r * 0.45, 0, -r * 0.4, -r * 0.45, r * 1.5)
    light.addColorStop(0, 'rgba(255,255,255,.36)')
    light.addColorStop(0.45, 'rgba(255,255,255,.05)')
    light.addColorStop(1, 'rgba(0,0,0,.14)')
    ring(g, r, light)
  })

  const shadow = r => sprite(`s ${r} ${dpr}`, r, g => {
    g.translate(0, 2)
    const soft = g.createRadialGradient(0, 0, r * 0.7, 0, 0, r + 2)
    soft.addColorStop(0, 'rgba(0,0,0,.32)')
    soft.addColorStop(1, 'rgba(0,0,0,0)')
    ring(g, r + 2, soft)
  })

  function paint(coin, scale) {
    const r = Math.round(coin.r * 2) / 2, k = coin.r / r * scale / dpr
    const put = (img, angle) => {
      const c = Math.cos(angle) * k * dpr, s = Math.sin(angle) * k * dpr
      ctx.setTransform(c, s, -s, c, coin.x * dpr, coin.y * dpr)
      ctx.drawImage(img, -img.width / 2, -img.height / 2)
    }
    put(shadow(r), 0)
    put(face(coin.category, r), coin.angle)
    put(shine(r), 0)
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const d of dying) paint(d.coin, Math.max(0, 1 - d.t / 0.18))
    for (const c of world.coins) paint(c, 1)
  }

  const visible = () => !dead && onScreen && !document.hidden && world.w > 0 && world.h > 0
  const busy = () => !world.asleep || dying.length || pending.length

  function kick() {
    if (!frame && visible() && busy()) { last = 0; frame = requestAnimationFrame(tick) }
  }

  function tick(now) {
    frame = 0
    if (!visible()) return
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60
    last = now
    pending = pending.filter(p => {
      if ((p.wait -= dt) > 0) return true
      enter(p)
      return false
    })
    for (const d of dying) d.t += dt
    dying = dying.filter(d => d.t < 0.18)
    world.step(dt)
    draw()
    if (busy()) frame = requestAnimationFrame(tick)
  }

  function enter({ coin, alone }) {
    const { r } = coin, span = Math.max(0, world.w - 2 * r)
    coin.x = r + span * (alone ? 0.5 : Math.random())
    coin.y = -r - 2
    coin.vx = alone ? 0 : (Math.random() - 0.5) * 60
    coin.vy = 60
    coin.spin = (Math.random() - 0.5) * (alone ? 8 : 4)
    world.add(coin)
  }

  // Put a coin in the lowest of a few random gaps, so the offline solve has little left to do.
  function rest(coin) {
    const { r } = coin, span = Math.max(0, world.w - 2 * r)
    let best = -Infinity
    for (let i = 0; i < 12; i++) {
      const x = r + span * Math.random()
      let y = world.h - r - (x < corner || x > world.w - corner ? corner / 3 : 0)
      for (const o of world.coins) {
        const dx = o.x - x, reach = o.r + r
        if (Math.abs(dx) < reach) y = Math.min(y, o.y - Math.sqrt(reach * reach - dx * dx))
      }
      if (y > best) { best = y; coin.x = x; coin.y = y }
    }
    coin.vx = coin.vy = coin.spin = 0
    coin.angle = (Math.random() - 0.5) * 0.8
    world.add(coin)
  }

  // Place everything waiting and solve to rest without animating, within a time budget.
  function settle() {
    if (!(world.w > 0 && world.h > 0)) return
    for (const p of pending) rest(p.coin)
    pending = []
    const until = performance.now() + 25
    while (!world.asleep && performance.now() < until) world.step(1 / 60)
    world.sleep() // out of budget on a slow phone: the gap placement is already close enough
  }

  function size() {
    const rs = radii(items.map(i => i.amount), world.w, zone)
    let changed = false
    items.forEach((item, i) => {
      const coin = coins.get(item.id)
      coin.category = item.category
      if (Math.abs((coin.r ?? 0) - rs[i]) > 0.1) { coin.r = rs[i]; changed = true }
    })
    return changed
  }

  function set(list, { drop = false } = {}) {
    if (dead) return
    items = list.slice(0, 40)
    const still = reduced()
    const keep = new Set(items.map(i => i.id))
    for (const [id, coin] of coins) {
      if (keep.has(id)) continue
      coins.delete(id)
      pending = pending.filter(p => p.coin !== coin)
      if (world.remove(id) && !still) dying.push({ coin, t: 0 })
    }
    const fresh = items.filter(i => !coins.has(i.id)).reverse() // oldest first, newest lands on top
    for (const { id } of fresh) coins.set(id, { id })
    if (size()) world.wake()
    const falling = drop && !still
    fresh.forEach(({ id }, i) => pending.push({ coin: coins.get(id), wait: falling ? i * 0.035 : 0, alone: fresh.length === 1, drop: falling }))
    if (still) dying = []
    if (still || !falling && fresh.length) settle()
    draw()
    kick()
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2)
    if (w === world.w && h === world.h && ratio === dpr) return
    const first = !(world.w > 0 && world.h > 0)
    dpr = ratio
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    world.resize(w, h)
    size()
    if (reduced() || pending.some(p => !p.drop) || (first && !pending.length)) settle()
    draw()
    kick()
  }

  const sizes = new ResizeObserver(resize)
  sizes.observe(canvas)
  const seen = new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting; kick() })
  seen.observe(canvas)
  document.addEventListener('visibilitychange', kick)
  resize()

  return {
    set,
    nudge() {
      if (reduced() || !world.coins.length) return
      for (const c of world.coins) {
        c.vy -= 220 + Math.random() * 120
        c.vx += (Math.random() - 0.5) * 120
        c.spin += (Math.random() - 0.5) * 6
      }
      world.wake()
      kick()
    },
    tilt(x) {
      x = clamp(Number(x) || 0, -1, 1)
      if (reduced() || Math.abs(x - tilted) < 0.04) return
      tilted = x
      const a = x * 35 * Math.PI / 180
      world.gravity = { x: GRAVITY * Math.sin(a), y: GRAVITY * Math.cos(a) }
      kick()
    },
    destroy() {
      dead = true
      cancelAnimationFrame(frame)
      sizes.disconnect()
      seen.disconnect()
      document.removeEventListener('visibilitychange', kick)
      sprites.clear()
    },
  }
}
