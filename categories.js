// The icon and colour of each category. Lists use the icon alone; the charts and the coin jar add the colour.
import { ICONS } from './vendor/icons.js'

export const TOKEN_INK = '#1b1a22'

const COLOR = {
  Food: '#f08a4b', Groceries: '#7dbb57', Travel: '#4fa8e8', Bills: '#efb72e', Shopping: '#e97bab', Health: '#ec6b6b',
  Fun: '#a78bea', Home: '#3fbfb0', Education: '#7f97ee', Other: '#a9aebb', Income: '#4fc383', People: '#d9ab74',
}

/** { color, path } for a category; loans use "People", and learned names fall back to "Other". */
export function look(category) {
  const name = Object.hasOwn(COLOR, category) ? category : 'Other'
  return { color: COLOR[name], path: ICONS[name] }
}
