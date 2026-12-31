// Screens: boot, the month cover, the list of entries and the typing box.
import { loadCore, parseEntry, summarize } from './core.js'
import { mountCoins } from './coins.js'
import { h, $, icon, token } from './dom.js'
import { rupees, localToday, toDay, addDays, addMonths, monthLabel, dayLabel } from './format.js'
import { enter, places, reduced, roll, shift, stopRoll, toss } from './motion.js'
import * as sheets from './sheets.js'
import * as views from './views.js'

// The same names as parse.blood uses.
const CATEGORIES = ['Food', 'Groceries', 'Travel', 'Bills', 'Shopping', 'Health', 'Fun', 'Home', 'Education', 'Other']
const PAY = { cash: 'Cash', upi: 'UPI', card: 'Card' }
const VIEWS = ['entries', 'insights', 'people', 'more']
const TITLES = { insights: 'Insights', people: 'People', more: 'More' }

let store = null
let checkBackup // exported by store.js beside openStore
let coreOk = false
let today = localToday()
let month = today.slice(0, 7)
let view = 'entries'
let summary = null
let query = ''
let parsed = null
let picked = null // category chosen in the preview
let pickedFor = '' // the title it was chosen for
let shownToken = '' // so the preview coin pops only when it changes
let billMatch = null // unpaid bill that the typed expense pays
let saving = false
let toastTimer

const input = $('entry')

// ---- data ----

const list = (value) => Array.isArray(value) ? value
  : Object.entries(value || {}).map(([category, amount]) => ({ category, amount }))
const budgets = () => list(store.state.categoryBudgets).filter((b) => b.amount > 0)
const categories = () => [...new Set([...CATEGORIES,
  ...store.state.txns.map((t) => t.category), ...list(store.state.rules).map((r) => r.category)])].filter(Boolean)

function summaryFor(which) {
  if (!coreOk || !store) return null
  const s = store.state
  try {
    return summarize({ today, month: which, txns: s.txns, bills: s.bills.map((b) => ({ ...b, starts: b.created ? toDay(new Date(b.created)) : '' })), budget: s.budget || 0, category_budgets: budgets() })
  } catch (e) {
    console.error(e)
    return null
  }
}

// ---- messages ----

function toast(text, undo) {
  clearTimeout(toastTimer)
  const box = $('toast')
  box.replaceChildren(h('span', {}, text), ...(undo ? [h('button', {
    type: 'button', class: 'link',
    async onclick() {
      box.replaceChildren()
      await attempt(undo, 'Could not undo that.')
    },
  }, 'Undo')] : []))
  toastTimer = setTimeout(() => box.replaceChildren(), 6000)
}

/** Runs a change to the store, redraws, and says so if it failed. */
async function attempt(work, failure = 'That did not save.') {
  try {
    await work()
    render()
    return true
  } catch (e) {
    console.error(e)
    toast(`${failure} ${e.message || 'Try again.'}`)
    return false
  }
}

let askedToPersist = false
async function addTxn(txn, message) {
  const saved = await store.saveTxn(txn)
  toast(message || `Saved ${rupees(saved.amount + saved.owed)}${saved.title ? ` for ${saved.title}` : ''}.`,
    () => store.deleteTxn(saved.id))
  if (!reduced() && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12)
  if (!askedToPersist) {
    askedToPersist = true
    Promise.resolve(store.askToPersist()).catch(() => {})
  }
  return saved
}

const blank = { kind: 'expense', category: 'Other', person: '', owed: 0, pay: '', bill_id: '', bill_month: '' }

// ---- coins ----

let coins = null
let coinsDue = 0 // when a tossed coin has left the screen and may fall into the pile
let coinTimer
const roomy = matchMedia('(min-height: 700px)')
roomy.addEventListener('change', () => renderCoins())
function renderCoins() {
  clearTimeout(coinTimer)
  // While the keyboard or another page hides the pile, new coins wait and fall when it shows again.
  if (!coins || !summary || view !== 'entries' || !roomy.matches) return
  const wait = coinsDue - performance.now()
  if (wait > 0) { coinTimer = setTimeout(renderCoins, wait); return }
  coins.set(store.state.txns.filter((t) => t.date.startsWith(month) && spending(t) > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created)
    .map((t) => ({ id: t.id, amount: t.amount, category: t.category })), { drop: true })
}

const tilts = 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches
function tiltOn() {
  try { return localStorage.getItem('tilt') !== 'off' } catch { return true }
}
function onTilt(e) {
  const upright = !screen.orientation || screen.orientation.type.startsWith('portrait')
  if (view !== 'entries' || !roomy.matches || !upright || e.gamma === null) return
  // Sideways pull of gravity. The raw angle jumps about when the phone is held upright.
  const turn = Math.PI / 180
  coins?.tilt(Math.sin(e.gamma * turn) * Math.cos(e.beta * turn) / .6)
}
function listenToTilt() {
  removeEventListener('deviceorientation', onTilt)
  if (tilts && tiltOn()) addEventListener('deviceorientation', onTilt)
  else coins?.tilt(0)
}

// ---- cover ----

function renderCover() {
  const cover = $('cover')
  const monthly = view === 'entries' || view === 'insights'
  cover.classList.toggle('plain', !monthly)
  $('view-title').textContent = monthly ? monthLabel(month, today) : TITLES[view]
  $('prev').hidden = $('next').hidden = !monthly
  const latest = store?.state.txns.reduce((m, t) => t.date > m ? t.date : m, today).slice(0, 7)
  $('next').disabled = !latest || month >= latest
  $('figures').hidden = !monthly
  if (!monthly) return

  const current = month === today.slice(0, 7)
  if (summary) roll($('spent'), summary.spent, rupees)
  $('spent-label').textContent = current ? 'spent this month' : 'spent'
  const safe = $('safe')
  const budget = store?.state.budget || 0
  $('meter').hidden = !summary?.has_safe
  if (summary?.has_safe) {
    const left = Math.max(0, Math.min(1, summary.safe / budget))
    $('meter-fill').style.transform = `translateX(${(left - 1) * 100}%)`
    $('meter').classList.toggle('low', left < .15)
  }
  if (!summary) {
    stopRoll($('spent'))
    $('spent').textContent = store && !coreOk ? '' : '₹…'
    $('spent-label').textContent = store && !coreOk ? 'Totals are not available.' : 'Loading'
    safe.replaceChildren()
  } else if (summary.has_safe) {
    const daily = current && summary.safe >= 0 && summary.days_left > 1 ? `, about ${rupees(summary.safe_per_day - summary.safe_per_day % 100)} a day` : ''
    safe.replaceChildren(h('p', {}, summary.safe < 0 ? `${rupees(-summary.safe)} over` : `${rupees(summary.safe)} safe to spend${daily}`))
  } else if (current && !store.state.budget) {
    safe.replaceChildren(h('button', { type: 'button', class: 'quiet', onclick: () => go('more') }, 'Set a budget'))
  } else safe.replaceChildren()
}

// ---- entries ----

const isMoney = (t) => t.kind === 'gave' || t.kind === 'got'

function row(t) {
  const who = t.person || 'someone'
  const title = t.kind === 'gave' ? `You gave ${who}` : t.kind === 'got' ? `${who} gave you` : t.title || t.category
  const notes = [
    isMoney(t) ? t.title : t.category,
    PAY[t.pay],
    t.owed > 0 && `${who} owes ${rupees(t.owed)}`,
  ].filter(Boolean)
  return h('li', { 'data-key': t.id }, h('button', { type: 'button', class: 'row', 'data-id': t.id, onclick: () => edit(t) },
    token(isMoney(t) ? 'People' : t.category),
    h('span', { class: 'grow' }, h('span', { class: 'title' }, title), notes.length > 0 && h('small', {}, notes.join(' · '))),
    h('span', { class: `amount ${t.kind === 'income' ? 'income' : ''}` }, (t.kind === 'income' ? '+' : '') + rupees(t.amount))))
}

/** What one entry adds to a total of spending; income and loans are not spending. */
const spending = (t) => t.kind === 'expense' ? t.amount : 0

function byDay(txns) {
  const days = new Map()
  for (const t of [...txns].sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created)) {
    if (!days.has(t.date)) days.set(t.date, [])
    days.get(t.date).push(t)
  }
  return [...days].flatMap(([day, items]) => {
    const total = items.reduce((n, t) => n + spending(t), 0)
    return [
      h('h2', { class: 'day', 'data-key': day }, h('span', {}, dayLabel(day, today)), total > 0 && h('span', {}, rupees(total))),
      h('ul', { class: 'sheetlist' }, items.map(row)),
    ]
  })
}

/** The unpaid bill with the same name as a typed expense, so rent is not counted twice. */
function billFor(entry) {
  const name = entry.title.trim().toLowerCase()
  if (entry.kind !== 'expense' || entry.owed || !store.state.bills.some((b) => b.title.trim().toLowerCase() === name)) return null
  return summaryFor(entry.date.slice(0, 7))?.bills.find((b) => !b.paid && b.title.trim().toLowerCase() === name) || null
}

/** Unpaid bills that are overdue or due within 7 days, including early next month. */
function dueBills() {
  if (!summary || month !== today.slice(0, 7)) return []
  const soon = addDays(today, 7)
  const next = soon.slice(0, 7) === month ? [] : summaryFor(soon.slice(0, 7))?.bills || []
  return [...summary.bills, ...next].filter((b) => !b.paid && b.due <= soon)
}

let paying = false
async function payBill(bill) {
  // The list closes up after a payment, so a second tap would land on the next bill.
  if (paying) return
  paying = true
  await attempt(() => addTxn(
    { ...blank, amount: bill.amount, title: bill.title, category: bill.category, date: today, bill_id: bill.id, bill_month: bill.due.slice(0, 7) },
    `Paid ${bill.title}, ${rupees(bill.amount)}.`))
  setTimeout(() => { paying = false }, 600)
}

function billList() {
  const due = dueBills()
  if (!due.length) return []
  return [
    h('h2', {}, 'Bills to pay'),
    h('ul', { class: 'sheetlist' }, due.map((b) => h('li', { class: 'line bill', 'data-key': `${b.id} ${b.due}` },
      token(b.category),
      h('span', { class: 'grow' }, h('span', { class: 'title' }, `${b.title}, ${rupees(b.amount)}`),
        h('small', { class: b.due < today ? 'over' : '' },
          b.due === today ? 'Due today' : b.due < today ? `Overdue, was due ${dayLabel(b.due, today)}` : `Due ${dayLabel(b.due, today)}`)),
      h('button', { type: 'button', class: 'button', 'aria-label': `Mark ${b.title} paid`, onclick: () => payBill(b) }, 'Paid')))),
  ]
}

function entries() {
  const txns = store.state.txns
  const q = query.trim().toLowerCase()
  if (q) {
    const plain = q.replace(/[₹,]/g, '')
    const found = txns.filter((t) =>
      [t.title, t.category, t.person].some((v) => v.toLowerCase().includes(q)) ||
      (/^\d+(\.\d*)?$/.test(plain) && rupees(t.amount).replace(/[₹,]/g, '').startsWith(plain)))
    const spent = found.reduce((n, t) => n + spending(t), 0)
    return [
      h('p', { class: 'lead', role: 'status' }, found.length
        ? `${found.length} found, ${rupees(spent)} spent.` : `Nothing matches “${query.trim()}”.`),
      ...byDay(found),
    ]
  }
  if (!txns.length) {
    return [...billList(), h('div', { class: 'empty' },
      h('div', { class: 'loose', 'aria-hidden': 'true' }, ['Food', 'Travel', 'Fun'].map((c) => token(c, 'big'))),
      h('h2', {}, 'Type what you spent'),
      h('p', {}, 'A few words and a number are enough. Tap an example to try it, then press Add.'),
      h('div', { class: 'examples' }, ['lunch 180', 'auto 60 yesterday', 'gave Ravi 300'].map((text) =>
        h('button', { type: 'button', class: 'button', onclick: () => fill(text) }, text))))]
  }
  const inMonth = txns.filter((t) => t.date.startsWith(month))
  return [...billList(), ...(inMonth.length ? byDay(inMonth)
    : [h('p', { class: 'note' }, `No entries in ${monthLabel(month, today)}.`)])]
}

// ---- drawing ----

/** `motion`: 'move' slides rows to their new places, a number is the side the page comes in from. */
function renderPage(motion) {
  const page = $('page')
  $('search-box').hidden = !(view === 'entries' && store?.state.txns.length)
  if (!store) return
  const ctx = {
    state: store.state, summary, month, today, categories: categories(), budgets: budgets(),
    onSettle: settle,
    onBudget: (v) => attempt(async () => { await store.setBudget(v); toast(v ? 'Budget saved.' : 'Budget removed.') }),
    onCategoryBudget: (c, v) => attempt(async () => { await store.setCategoryBudget(c, v); toast(v ? `${c} budget saved.` : `${c} budget removed.`) }),
    onBill: editBill,
    onBackup: () => attempt(async () => {
      download(`chillara-${today}.json`, await store.exportBackup(), 'application/json')
      // The browser does not say whether a download finished, so ask before trusting it.
      sheets.backupSheet(async () => { await store.markBackedUp(); render(); toast('Backup noted. Keep the file somewhere safe.') })
    }, 'The backup did not download.'),
    onCsv: () => attempt(async () => download(`chillara-${today}.csv`, await store.exportCsv(), 'text/csv'), 'The export did not download.'),
    onRestoreFile: restoreFile,
    onPasteHelp: () => sheets.pasteHelp(() => { go('entries'); input.focus() }),
    tilt: tilts ? { on: tiltOn(), onChange: setTilt } : null,
    onErase: () => sheets.eraseSheet(async () => { await store.eraseAll(); render(); toast('Everything was erased.') }),
  }
  const focused = document.activeElement?.closest?.('#page [data-id]')?.dataset.id
  const before = motion === 'move' && view === 'entries' && !reduced() ? places(page) : null
  page.replaceChildren(...(view === 'entries' ? entries() : views[view](ctx)).filter(Boolean))
  if (focused) page.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus()
  if (before?.size) shift(page, before)
  else if (typeof motion === 'number') enter([...page.children], { x: motion * 28, y: motion ? 0 : 16 })
}

function setTilt(on) {
  try { localStorage.setItem('tilt', on ? 'on' : 'off') } catch { /* cannot be remembered */ }
  listenToTilt()
}

let repeating = false
function renderRepeats() {
  const repeats = view === 'entries' ? (summaryFor(today.slice(0, 7))?.repeats || []).slice(0, 6) : []
  $('repeats').hidden = !repeats.length
  $('repeats').replaceChildren(...repeats.map((r) => h('button', {
    type: 'button', class: 'chip',
    async onclick() {
      // Saving redraws these buttons, so the guard against double taps cannot live on the button.
      if (repeating) return
      repeating = true
      await attempt(() => addTxn({ ...blank, amount: r.amount, title: r.title, category: r.category, pay: r.pay, date: today }))
      setTimeout(() => { repeating = false }, 600)
    },
  }, token(r.category, 'small'), `${r.title || r.category} ${rupees(r.amount)}`)))
}

function render(motion = 'move') {
  summary = summaryFor(month)
  renderCover()
  renderPage(motion)
  if (store) renderRepeats()
  // Decoration must never make a save that worked look like it failed.
  try { renderCoins() } catch (e) { console.error(e) }
}

function go(next) {
  const side = Math.sign(VIEWS.indexOf(next) - VIEWS.indexOf(view))
  view = next
  document.body.dataset.view = view
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
  scrollTo(0, 0)
  render(side)
}

function turn(by) {
  month = addMonths(month, by)
  render(by)
}

// ---- typing box ----

function grow() {
  input.style.height = 'auto'
  input.style.height = `${input.scrollHeight + 2}px`
}

function preview() {
  const box = $('preview')
  const text = input.value.trim()
  parsed = null
  billMatch = null
  keepDraft(input.value)
  if (!text) picked = null
  if (text && coreOk && store) {
    try {
      parsed = parseEntry(text, today, list(store.state.rules))
    } catch (e) {
      console.error(e)
    }
  }
  if (parsed?.ok) {
    if (parsed.title !== pickedFor) picked = null
    billMatch = billFor(parsed)
  }
  $('add').disabled = !parsed?.ok || saving
  if (!coreOk && store) return void box.replaceChildren('Adding is off because the calculator did not load. Reload the page.')
  if (!store) return void box.replaceChildren()
  if (!text) return void box.replaceChildren()
  if (!parsed?.ok) return void box.replaceChildren(parsed ? text.length > 40 ? 'No payment found in this. Reminders, failed payments and cash withdrawals are not added.' : 'Add an amount, like 180' : 'That could not be read. Try “lunch 180”.')

  const p = parsed
  const who = p.person || 'someone'
  const sum = h('strong', {}, rupees(p.amount))
  const parts = []
  let choice = null
  if (p.kind === 'gave') parts.push('You gave ', who, ' ', sum)
  else if (p.kind === 'got') parts.push(who, ' gave you ', sum)
  else {
    parts.push(sum, p.kind === 'income' ? ' income' : p.owed ? ' is your share' : '')
    if (p.title) parts.push(`, ${p.title}`)
    choice = sheets.categorySelect(picked || p.category, categories(), {
      'aria-label': 'Category', class: 'category',
      onchange: (e) => {
        picked = shownToken = e.target.value
        pickedFor = p.title
        box.firstChild.replaceWith(token(picked, 'pop'))
      },
    })
  }
  if (p.date !== today) parts.push(`, ${dayLabel(p.date, today)}`)
  if (p.owed) parts.push(`, ${who} owes ${rupees(p.owed)}`)
  else if (p.person && !isMoney(p)) parts.push(`, with ${p.person}`)
  if (PAY[p.pay]) parts.push(`, ${PAY[p.pay]}`)
  if (billMatch) parts.push(`, pays your ${billMatch.title} bill`)
  const kind = isMoney(p) ? 'People' : picked || p.category
  box.replaceChildren(token(kind, kind === shownToken ? '' : 'pop'), h('span', { class: 'grow' }, ...parts), ...(choice ? [choice] : []))
  shownToken = kind
}

/** Keeps unsaved text through a reload, such as an update. */
function keepDraft(text) {
  try { sessionStorage.setItem('draft', text) } catch { /* only a convenience */ }
}
function draft() {
  try { return sessionStorage.getItem('draft') || '' } catch { return '' }
}

function fill(text) {
  input.value = text
  picked = null
  grow()
  preview()
  input.focus()
}

async function submit(event) {
  event.preventDefault()
  if (saving) return
  preview()
  if (!parsed?.ok) return
  const { ok, ...entry } = parsed
  const category = picked && !isMoney(entry) ? picked : entry.category
  const learn = category !== entry.category && entry.title
  const typed = input.value
  const paid = billMatch ? { bill_id: billMatch.id, bill_month: billMatch.due.slice(0, 7) } : { bill_id: '', bill_month: '' }
  saving = true
  $('add').disabled = true
  // Set before saving: the store redraws as soon as the entry is written.
  if (!reduced() && entry.kind === 'expense') coinsDue = performance.now() + 380
  try {
    await addTxn({ ...entry, category, ...paid })
    if (entry.kind === 'expense') toss($('preview').querySelector('.token'))
    // Keep anything typed while the save was running.
    if (input.value === typed) input.value = ''
    month = entry.date.slice(0, 7)
    query = $('search').value = ''
    render()
    if (learn) await remember(entry.title, category)
  } catch (e) {
    console.error(e)
    toast(`Not saved. Your text is still in the box. ${e.message || 'Try again.'}`)
  }
  saving = false
  grow()
  preview()
  input.focus()
}

// ---- edits ----

/** Learning is a convenience: the entry is already saved, so a failure here only gets logged. */
async function remember(title, category) {
  try {
    await store.learn(title.toLowerCase(), category)
  } catch (e) {
    console.error(e)
  }
}

function edit(txn) {
  sheets.editSheet(txn, {
    categories: categories(),
    async onSave(next) {
      await store.saveTxn(next)
      if (next.category !== txn.category && next.title && !isMoney(next)) await remember(next.title, next.category)
      render()
      toast('Changes saved.')
    },
    onDelete: (t) => attempt(async () => {
      await store.deleteTxn(t.id)
      toast('Entry deleted.', () => store.saveTxn(t))
    }, 'Could not delete that.'),
  })
}

function editBill(bill) {
  sheets.billSheet(bill, {
    categories: categories(),
    async onSave(next) { await store.saveBill(next); render(); toast('Bill saved.') },
    onDelete: (b) => attempt(async () => {
      await store.deleteBill(b.id)
      toast('Bill deleted.', () => store.saveBill(b))
    }, 'Could not delete that.'),
  })
}

function settle({ person, balance }) {
  sheets.settleSheet(person, balance, async () => {
    await addTxn({ ...blank, kind: balance > 0 ? 'got' : 'gave', amount: Math.abs(balance), title: 'Settle up', date: today, person },
      `Settled with ${person}.`)
    render()
  })
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  h('a', { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

async function restoreFile(file) {
  try {
    const found = checkBackup(await file.text())
    if (!found.ok) return toast(`That file cannot be restored. ${found.reason}`)
    sheets.restoreSheet(found.counts, async (mode) => {
      await store.restore(found.data, mode)
      render()
      toast('Backup restored.')
    })
  } catch (e) {
    console.error(e)
    toast('That file could not be read. Choose a Chillara backup file.')
  }
}

// ---- start ----

function fail(title, text) {
  $('problem').hidden = false
  $('problem').replaceChildren(icon('alert'), h('div', {}, h('strong', {}, title), h('p', {}, text)),
    h('button', { type: 'button', class: 'button', onclick: () => location.reload() }, 'Reload'))
}

function fromUrl() {
  const params = new URLSearchParams(location.search)
  if (!['add', 'paste', 'text', 'title'].some((k) => params.has(k))) return
  const typed = input.value.trim()
  const shared = [params.get('title'), params.get('text')].filter(Boolean)
  history.replaceState(null, '', location.pathname)
  if (shared.length) input.value = [...new Set(shared)].join('\n')
  grow()
  preview()
  input.focus()
  if (shared.length && typed && typed !== input.value) toast('The shared text replaced what you had typed.', async () => fill(typed))
  if (params.has('paste') && coreOk) $('preview').replaceChildren('Paste your bank message here. Nothing is saved until you press Add.')
}

function newDay() {
  const now = localToday()
  if (now === today) return
  if (month === today.slice(0, 7)) month = now.slice(0, 7)
  today = now
  render()
  preview()
}

async function serviceWorker() {
  if (!('serviceWorker' in navigator)) return
  try {
    const reg = await navigator.serviceWorker.register('./sw.js')
    let asked = false
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload() })
    const offer = () => {
      if (!reg.waiting || !navigator.serviceWorker.controller) return
      $('update').hidden = false
      $('update-now').onclick = () => { asked = true; reg.waiting?.postMessage({ type: 'update' }) }
    }
    offer()
    // An installed app can stay open for days, so look for updates when it comes back.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}) })
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer))
  } catch (e) {
    console.warn('Offline support is off:', e)
  }
}

input.addEventListener('input', () => { grow(); preview() })
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) submit(e)
})
$('composer').addEventListener('submit', submit)
$('search').addEventListener('input', (e) => { query = e.target.value; renderPage() })
$('prev').addEventListener('click', () => turn(-1))
$('next').addEventListener('click', () => turn(1))
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => go(b.dataset.view))
$('sheet').addEventListener('click', (e) => { if (e.target === e.currentTarget) sheets.closeSheet() })
// Tapping the cover, not its buttons, makes the coins jump.
$('cover').addEventListener('click', (e) => { if (!e.target.closest('button')) coins?.nudge() })
document.addEventListener('visibilitychange', () => { if (!document.hidden) newDay() })
setInterval(newDay, 60000)

// The dock is fixed, so the page needs to know how tall it is and where the keyboard ends.
new ResizeObserver(() => document.documentElement.style.setProperty('--dock', `${$('dock').offsetHeight}px`)).observe($('dock'))
const port = window.visualViewport
port?.addEventListener('resize', () => {
  const hidden = port.scale > 1.01 ? 0 : Math.max(0, innerHeight - port.height - port.offsetTop)
  document.documentElement.style.setProperty('--keyboard', `${hidden}px`)
})

async function boot() {
  renderCover()
  serviceWorker()
  const [opened, core] = await Promise.allSettled([
    import('./store.js').then((m) => { checkBackup = m.checkBackup; return m.openStore() }),
    loadCore(),
  ])
  coreOk = core.status === 'fulfilled'
  if (!coreOk) console.error(core.reason)
  if (opened.status === 'rejected') {
    console.error(opened.reason)
    $('page').replaceChildren()
    $('spent').textContent = ''
    $('spent-label').textContent = ''
    fail('Your entries cannot be opened', 'This browser is not letting Chillara store data. Leave private browsing, free some space, then reload.')
    return
  }
  store = opened.value
  store.onchange = () => render()
  try {
    coins = mountCoins($('coins'))
    listenToTilt()
  } catch (e) {
    console.warn('Coins are off:', e)
  }
  if (!coreOk) fail('The calculator did not load', 'Your entries are safe, but totals and adding are off. Connect once and reload.')
  input.disabled = false
  input.value = draft()
  grow()
  render(0)
  preview()
  fromUrl()
}

boot()
