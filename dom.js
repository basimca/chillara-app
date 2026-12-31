// Small DOM helpers. Text always goes in as text nodes, never as HTML.
import { look } from './categories.js'
import { ICONS } from './vendor/icons.js'

const SVG = 'http://www.w3.org/2000/svg'
export const $ = (id) => document.getElementById(id)

export function h(tag, props, ...kids) {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value)
    else if (key === 'class') el.className = value
    else if (key in el && key !== 'list' && key !== 'form') el[key] = value
    else el.setAttribute(key, value)
  }
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false))
  return el
}

const draw = (path) => {
  const svg = document.createElementNS(SVG, 'svg')
  const line = document.createElementNS(SVG, 'path')
  svg.setAttribute('class', 'glyph')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  line.setAttribute('d', path)
  svg.append(line)
  return svg
}
export const icon = (name) => draw(ICONS[name])

/** The icon tile of a category. Decorative: the name is always written beside it. */
export const tile = (category) => h('span', { class: 'tile', 'aria-hidden': 'true' }, draw(look(category).path))

/** A labelled row of a Framework7 form list. */
export function field(label, control, hint) {
  if (control.tagName === 'INPUT' && !control.hasAttribute('type')) control.type = 'text' // Framework7 styles by type
  return h('li', {}, h('label', { class: 'item-content item-input' }, h('div', { class: 'item-inner' },
  h('div', { class: 'item-title item-label' }, label),
  h('div', { class: `item-input-wrap ${control.tagName === 'SELECT' ? 'input-dropdown-wrap' : ''}` }, control),
  hint && h('div', { class: 'item-input-info' }, hint))))
}

/** A Framework7 card list. */
export const group = (rows, kind = '') => h('div', { class: `list list-strong inset ${kind || 'list-dividers'}` }, h('ul', {}, rows))
