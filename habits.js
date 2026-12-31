// Streaks, milestones and secrets. All worked out from the entries, so nothing here can change money.
import { addDays, addMonths } from './format.js'

const dated = (txns, quiet, today) => new Set([...txns.map((t) => t.date), ...quiet].filter((d) => d <= today))

/** Days in a row with an entry or a no-spend mark. Today still counts as open until midnight. */
export function streak(txns, quiet, today) {
  const days = dated(txns, quiet, today)
  let day = days.has(today) ? today : addDays(today, -1)
  let count = 0
  while (days.has(day)) { count++; day = addDays(day, -1) }
  let best = 0
  for (const start of days) {
    if (days.has(addDays(start, -1))) continue
    let n = 1
    for (let d = addDays(start, 1); days.has(d); d = addDays(d, 1)) n++
    best = Math.max(best, n)
  }
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((date) => ({ date, done: days.has(date) }))
  return { count, best, today: days.has(today), week }
}

const spentBetween = (txns, from, to) =>
  txns.reduce((n, t) => n + (t.kind === 'expense' && t.date >= from && t.date <= to ? t.amount : 0), 0)

/** Spending in the last 7 days and the 7 before them. */
export const lastWeeks = (txns, today) => ({
  now: spentBetween(txns, addDays(today, -6), today),
  before: spentBetween(txns, addDays(today, -13), addDays(today, -7)),
})

export function milestones(state, quiet, today) {
  const { best } = streak(state.txns, quiet, today)
  const past = [...new Set(state.txns.map((t) => t.date.slice(0, 7)))].filter((m) => m < today.slice(0, 7))
  const within = past.some((m) => {
    const spent = spentBetween(state.txns, `${m}-01`, addDays(`${addMonths(m, 1)}-01`, -1))
    return spent > 0 && spent <= state.budget
  })
  return [
    ['check', 'First entry', state.txns.length > 0],
    ['flame', '7 days in a row', best >= 7],
    ['calendar', '30 days in a row', best >= 30],
    ['hundred', '100 entries', state.txns.length >= 100],
    ['piggy', 'A no-spend day', quiet.length > 0],
    ['trophy', 'A month in budget', within],
    ['handshake', 'Settled up', state.txns.some((t) => t.title === 'Settle up')],
    ['shield', 'Backup saved', Boolean(state.lastBackup)],
  ].map(([icon, name, done]) => ({ icon, name, done }))
}

/** Hidden extras. The hint shows until the secret is found. */
export const SECRETS = {
  jar: ['coins', 'Coin jar', 'The number that matters most does not mind being tapped. A lot.'],
  digits: ['languages', 'Malayalam numbers', 'Our name at the bottom of More likes attention.'],
  word: ['wand', 'Said our name', 'Write our name where you write expenses.'],
  chai: ['coffee', 'Chai counter', 'Kerala runs on it. Write one down.'],
  bees: ['laugh', 'Char sau bees', 'A famous number for tricksters.'],
  lucky: ['clover', 'Lucky sevens', 'The same lucky digit, three times.'],
  owl: ['moon', 'Night owl', 'Some spending happens after midnight.'],
  day: ['party', 'Right day', 'Open the app on New Year’s Day or on Kerala’s birthday.'],
}

const CHAI = /\b(chai|chaya|chaaya|tea)\b|ചായ/i
export const isMagicWord = (text) => /^(chillara|ചില്ലറ)[!.]*$/i.test(text.trim())

/** What a saved entry sets off, as { id, text }, or null. `hour` is the hour it was typed. */
export function surprise(txn, txns, hour) {
  const total = txn.amount + txn.owed
  if (txn.kind === 'expense' && total === 42000) return { id: 'bees', text: 'Char sau bees! Check that receipt.' }
  if (txn.kind === 'expense' && total === 77700) return { id: 'lucky', text: 'Lucky sevens.' }
  if (txn.kind === 'expense' && CHAI.test(txn.title)) {
    const cups = txns.filter((t) => t.kind === 'expense' && t.date.slice(0, 7) === txn.date.slice(0, 7) && CHAI.test(t.title)).length
    return { id: 'chai', text: cups === 1 ? 'First chai of the month.' : `Chai number ${cups} this month.` }
  }
  if (txn.kind === 'expense' && hour < 4) return { id: 'owl', text: 'Up late?' }
  return null
}

export function greeting(today) {
  if (today.endsWith('-01-01')) return 'Happy New Year'
  if (today.endsWith('-11-01')) return 'Happy Kerala Piravi'
  return ''
}

export const malayalam = (text) => text.replace(/\d/g, (d) => '൦൧൨൩൪൫൬൭൮൯'[d])

// ---- what is remembered on this device ----

function read(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []
  } catch { return [] }
}
function add(key, value) {
  const all = read(key)
  if (all.includes(value)) return false
  try { localStorage.setItem(key, JSON.stringify([...all, value])) } catch { return false }
  return true
}
export const quietDays = () => read('quiet')
export const markQuiet = (day) => add('quiet', day)
export const found = () => read('found').filter((id) => Object.hasOwn(SECRETS, id))
/** True the first time a secret is found. */
export const find = (id) => add('found', id)
export function forget() {
  try { for (const key of ['quiet', 'found', 'swiped', 'greeted']) localStorage.removeItem(key) } catch { /* nothing kept */ }
}
