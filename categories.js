// The icon and colour of each category, shared by the lists, the charts and the coins.
// Paths are drawn as 24 x 24 outlines. Glyphs on a colour are always --token-ink.
export const TOKEN_INK = '#1b1a22'

const LOOK = {
  Food: ['#ff8f54', 'M4 11h16a8 8 0 0 1-16 0zM8.500 20h7M9 7.500c-1-1.500 1-2 0-3.500M14 7.500c-1-1.500 1-2 0-3.500'],
  Groceries: ['#86cf5b', 'M4 10h16l-2 10H6zM8 10l3-6M16 10l-3-6M10 13.500v3M14 13.500v3'],
  Travel: ['#5cb8ff', 'M5 5h14v12H5zM5 11.500h14M8 17v2.500M16 17v2.500M8.500 14.300h.01M15.500 14.300h.01'],
  Bills: ['#ffc94a', 'M13 3L6 13.500h5L10.500 21 18 10.500h-5.500z'],
  Shopping: ['#ff8abd', 'M5.500 8h13l1 12h-15zM9 10.500V7a3 3 0 0 1 6 0v3.500'],
  Health: ['#ff7d7d', 'M12 20C6 15.500 4 12.500 4 9a4.200 4.200 0 0 1 8-1.800A4.200 4.200 0 0 1 20 9c0 3.500-2 6.500-8 11z'],
  Fun: ['#bda3ff', 'M4 7h16v3.500a1.500 1.500 0 0 0 0 3V17H4v-3.500a1.500 1.500 0 0 0 0-3zM14 7.500v2M14 11v2M14 14.500v2'],
  Home: ['#4bd2c4', 'M4 11.500L12 5l8 6.500M6.500 10v9.500h11V10M10.500 19.500V14h3v5.500'],
  Education: ['#97aeff', 'M12 7c-2-1.500-5-2-8-1.500V18c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5.500C17 5 14 5.500 12 7zM12 7v12'],
  Other: ['#bfc4d1', 'M4 5h7l9 9-6.500 6.500-9-9zM8 9h.01'],
  Income: ['#5fd896', 'M12 4v14M6 12.500l6 6 6-6'],
  People: ['#f4c793', 'M12 11.500a3.700 3.700 0 1 0 0-7.400 3.700 3.700 0 0 0 0 7.400M5 20c.3-4 3-6 7-6s6.700 2 7 6'],
}

/** { color, path } for a category; loans use "People", and learned names fall back to "Other". */
export function look(category) {
  const [color, path] = Object.hasOwn(LOOK, category) ? LOOK[category] : LOOK.Other
  return { color, path }
}
