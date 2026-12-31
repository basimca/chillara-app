// Small DOM helpers. Text always goes in as text nodes, never as HTML.
import { look } from './categories.js'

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

export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(SVG, 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.append(use)
  return svg
}

/** The coloured coin that stands for a category. Decorative: the name is always written beside it. */
export function token(category, extra = '') {
  const { color, path } = look(category)
  const el = h('span', { class: `token ${extra}`, 'aria-hidden': 'true' })
  const svg = document.createElementNS(SVG, 'svg')
  const line = document.createElementNS(SVG, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  line.setAttribute('d', path)
  svg.append(line)
  el.append(svg)
  el.style.setProperty('--token', color)
  return el
}

export const field = (label, control, hint) =>
  h('label', { class: 'field' }, h('span', {}, label), control, hint && h('small', {}, hint))
