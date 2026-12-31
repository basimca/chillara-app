// Money is whole paise. Dates are "YYYY-MM-DD" in local time.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const two = (n) => String(n).padStart(2, '0')

/** ₹1,23,456 with paise only when not zero. */
export function rupees(paise) {
  const n = Math.abs(Math.trunc(paise))
  const p = n % 100
  let whole = String((n - p) / 100)
  if (whole.length > 3) {
    whole = whole.slice(0, -3).replace(/\B(?=(\d\d)+$)/g, ',') + ',' + whole.slice(-3)
  }
  return `${paise < 0 && n ? '−' : ''}₹${whole}${p ? '.' + two(p) : ''}`
}

/** A typed amount as paise, using integers only; null when it is not an amount. */
export function parseRupees(text) {
  const m = /^(?:₹|rs\.?)?\s*(\d*)(?:\.(\d{0,2}))?$/i.exec(String(text).trim().replace(/,/g, ''))
  if (!m || (!m[1] && !m[2]) || m[1].length > 12) return null
  return Number(m[1] || 0) * 100 + Number((m[2] || '').padEnd(2, '0'))
}

/** Paise as the text of an amount box. */
export const amountText = (paise) =>
  paise % 100 ? `${Math.trunc(paise / 100)}.${two(paise % 100)}` : String(paise / 100)

export const toDay = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
export const localToday = (now = new Date()) => toDay(now)

const fromDay = (day) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function addDays(day, n) {
  const d = fromDay(day)
  d.setDate(d.getDate() + n)
  return toDay(d)
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number)
  return toDay(new Date(y, m - 1 + n, 1, 12)).slice(0, 7)
}

/** "December", with the year only when it differs from today's. */
export function monthLabel(month, today) {
  const [y, m] = month.split('-').map(Number)
  return MONTHS[m - 1] + (month.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`)
}

/** "Today", "Yesterday" or "Mon, 28 Dec". */
export function dayLabel(day, today) {
  if (day === today) return 'Today'
  if (day === addDays(today, -1)) return 'Yesterday'
  const d = fromDay(day)
  const year = day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${d.getFullYear()}`
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}${year}`
}
