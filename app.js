// Screens: boot, the month cover, the list of entries and the typing box.
import { loadCore, parseEntry, summarize } from './core.js'
import { mountCoins } from './coins.js'
import { h, $, group, icon, tile } from './dom.js'
import { rupees, localToday, toDay, addDays, addMonths, monthLabel, dayLabel } from './format.js'
import * as habits from './habits.js'
import * as kit from './kit.js'
import { fadeIn, reduced, roll, stopRoll } from './motion.js'
import * as sheets from './sheets.js'
import * as views from './views.js'

const { toast } = kit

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
let billMatch = null // unpaid bill that the typed expense pays
let saving = false
let fresh = '' // the entry just added, marked once in the list
let digits = false // totals in Malayalam numbers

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

const undo = (work) => () => attempt(work, 'Could not undo that.')

/** Marks a secret as found and returns what to say about it, once. */
function discover(id) {
  if (!habits.find(id)) return ''
  kit.burst()
  renderStreak()
  return ` Secret found, ${habits.found().length} of ${Object.keys(habits.SECRETS).length}.`
}

let askedToPersist = false
async function addTxn(txn, message) {
  const saved = await store.saveTxn(txn)
  fresh = saved.id
  setTimeout(() => { if (fresh === saved.id) fresh = '' }, 1200)
  let note = ''
  // Decoration must never make a save that worked look like it failed.
  try {
    const extra = habits.surprise(saved, store.state.txns, new Date().getHours())
    if (extra) note = ` ${extra.text}${discover(extra.id)}`
  } catch (e) { console.error(e) }
  toast((message || `Saved ${rupees(saved.amount + saved.owed)}${saved.title ? ` for ${saved.title}` : ''}.`) + note,
    undo(() => store.deleteTxn(saved.id)))
  if (!reduced() && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12)
  if (!askedToPersist) {
    askedToPersist = true
    Promise.resolve(store.askToPersist()).catch(() => {})
  }
  return saved
}

const blank = { kind: 'expense', category: 'Other', person: '', owed: 0, pay: '', bill_id: '', bill_month: '' }

// ---- coin jar ----

/** The month's expenses as a pile of coins. Hidden behind the total. */
function openJar() {
  const canvas = h('canvas', { role: 'img', 'aria-label': `${monthLabel(month, today)}, one coin for each expense` })
  let coins = null
  const onTilt = (e) => {
    const upright = !screen.orientation || screen.orientation.type.startsWith('portrait')
    if (!upright || e.gamma === null) return
    // Sideways pull of gravity. The raw angle jumps about when the phone is held upright.
    const turn = Math.PI / 180
    coins?.tilt(Math.sin(e.gamma * turn) * Math.cos(e.beta * turn) / .6)
  }
  const spent = store.state.txns.filter((t) => t.date.startsWith(month) && spending(t) > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created)
  const jar = h('div', { class: 'popup jar', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Coin jar' },
    h('div', { class: 'jar-top' }, h('p', {}, h('strong', {}, monthLabel(month, today)), h('small', {}, spent.length ? 'Tap or tilt to move the coins' : 'No coins yet')),
      h('button', { type: 'button', class: 'round', 'aria-label': 'Close', onclick: () => box.close() }, icon('close'))),
    canvas)
  const box = kit.popup(jar, () => { removeEventListener('deviceorientation', onTilt); coins?.destroy() })
  coins = mountCoins(canvas, { corner: 4, zone: 340 })
  coins.set(spent.map((t) => ({ id: t.id, amount: t.amount, category: t.category })), { drop: true })
  canvas.addEventListener('click', () => coins.nudge())
  addEventListener('deviceorientation', onTilt)
}

/** Calls `then` after five quick taps on an element. */
function fiveTaps(then) {
  let taps = 0, last = 0
  return () => {
    const now = performance.now()
    taps = now - last < 600 ? taps + 1 : 1
    last = now
    if (taps === 5) { taps = 0; then() }
  }
}

// ---- cover ----

function renderCover() {
  const monthly = view === 'entries' || view === 'insights'
  $('view-title').textContent = monthly ? monthLabel(month, today) : TITLES[view]
  $('prev').hidden = $('next').hidden = !monthly
  const latest = store?.state.txns.reduce((m, t) => t.date > m ? t.date : m, today).slice(0, 7)
  $('next').disabled = !latest || month >= latest
  $('figures').hidden = !monthly
  if (!monthly) return

  const current = month === today.slice(0, 7)
  if (summary) roll($('spent'), summary.spent, digits ? inMalayalam : rupees)
  const label = $('spent-label')
  const budget = store?.state.budget || 0
  $('meter').hidden = !summary?.has_safe
  if (!summary) {
    stopRoll($('spent'))
    $('spent').textContent = store && !coreOk ? '' : '₹…'
    label.textContent = store && !coreOk ? 'Totals are not available.' : 'Loading'
    return
  }
  const hello = current && habits.greeting(today)
  if (summary.has_safe) {
    const { safe } = summary
    const used = budget ? Math.max(0, Math.min(1, 1 - safe / budget)) : 1
    $('meter-fill').style.transform = `translateX(${(used - 1) * 100}%)`
    $('meter').classList.toggle('low', used > .85)
    const daily = current && safe >= 0 && summary.days_left > 1 ? `, about ${rupees(summary.safe_per_day - summary.safe_per_day % 100)} a day` : ''
    label.textContent = safe < 0 ? `${rupees(-safe)} over budget` : `${rupees(safe)} safe to spend${daily}`
  } else if (current && !budget) {
    label.replaceChildren('spent this month. ', h('button', { type: 'button', class: 'plain', onclick: () => go('more') }, 'Set a budget'))
  } else label.textContent = current ? 'spent this month' : 'spent'
  if (hello) label.prepend(`${hello}! `)
}
const inMalayalam = (paise) => habits.malayalam(rupees(paise))

function renderStreak() {
  const pill = $('streak')
  const { count } = store ? habits.streak(store.state.txns, habits.quietDays(), today) : { count: 0 }
  pill.hidden = !store || view !== 'entries' || !store.state.txns.length
  pill.replaceChildren(icon('flame'), String(count))
  pill.setAttribute('aria-label', `${count} ${count === 1 ? 'day' : 'days'} in a row. Open your progress`)
}

function showProgress() {
  const quiet = habits.quietDays()
  sheets.progressSheet({
    streak: habits.streak(store.state.txns, quiet, today),
    milestones: habits.milestones(store.state, quiet, today),
    secrets: habits.SECRETS, found: habits.found(),
    onQuiet() {
      if (!habits.markQuiet(today)) return
      renderStreak()
      showProgress()
    },
    onJar() { sheets.closeSheet(); openJar() },
  })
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
  const again = () => addAgain(t)
  const open = () => {
    if (!li.classList.contains('swipeout-opened')) edit(t)
    else if (!li.classList.contains('swipeout-transitioning')) kit.closeSwipe(li) // a mouse drag ends in a click of its own
  }
  const li = h('li', { class: `swipeout ${t.id === fresh ? 'fresh' : ''}` },
    h('div', { class: 'swipeout-content' }, h('button', { type: 'button', class: 'item-link item-content', 'data-id': t.id, onclick: open },
      h('div', { class: 'item-media' }, tile(isMoney(t) ? 'People' : t.category)),
      h('div', { class: 'item-inner' },
        h('div', { class: 'item-title' }, title, notes.length > 0 && h('div', { class: 'item-footer' }, notes.join(' · '))),
        h('div', { class: `item-after amount ${t.kind === 'income' ? 'income' : ''}` }, (t.kind === 'income' ? '+' : '') + rupees(t.amount))))),
    // Swiping is a shortcut: the edit sheet has the same two actions.
    !isMoney(t) && !t.owed && h('div', { class: 'swipeout-actions-left', 'aria-hidden': 'true' }, h('a', { class: 'again', onclick() { if (kit.closeSwipe(li)) again() } }, 'Again')),
    h('div', { class: 'swipeout-actions-right', 'aria-hidden': 'true' }, h('a', { class: 'gone', onclick() { if (kit.closeSwipe(li)) kit.slideAway(li, () => remove(t)) } }, 'Delete')))
  return li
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
      h('h2', { class: 'block-title ends' }, h('span', {}, dayLabel(day, today)), total > 0 && h('span', {}, rupees(total))),
      group(items.map(row)),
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
    h('h2', { class: 'block-title' }, 'Bills to pay'),
    group(due.map((b) => views.line(b.category, `${b.title}, ${rupees(b.amount)}`,
      h('span', { class: b.due < today ? 'over' : '' },
        b.due === today ? 'Due today' : b.due < today ? `Overdue, was due ${dayLabel(b.due, today)}` : `Due ${dayLabel(b.due, today)}`),
      h('button', { type: 'button', class: 'button button-tonal', 'aria-label': `Mark ${b.title} paid`, onclick: () => payBill(b) }, 'Paid'), { class: 'bill' }))),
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
      h('p', { class: 'note', role: 'status' }, found.length
        ? `${found.length} found, ${rupees(spent)} spent.` : `Nothing matches “${query.trim()}”.`),
      ...byDay(found),
    ]
  }
  if (!txns.length) {
    return [...billList(), h('div', { class: 'empty' },
      h('h2', {}, 'Type what you spent'),
      h('p', {}, 'A few words and a number are enough. Tap one to try it.'),
      h('div', { class: 'examples' }, ['lunch 180', 'auto 60 yesterday', 'gave Ravi 300'].map((text) =>
        h('button', { type: 'button', class: 'button button-tonal', onclick: () => { openAdd(); fill(text) } }, text))))]
  }
  const inMonth = txns.filter((t) => t.date.startsWith(month))
  return [...billList(), ...(inMonth.length ? [...byDay(inMonth), h('p', { class: 'note' }, 'Swipe an entry to delete it or add it again.')]
    : [h('p', { class: 'note' }, `No entries in ${monthLabel(month, today)}.`)])]
}

// ---- drawing ----

/** `arrive` fades the page in, for a new tab or month. */
function renderPage(arrive) {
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
    onPasteHelp: () => sheets.pasteHelp(() => { go('entries'); openAdd() }),
    onWordmark: fiveTaps(() => {
      digits = !digits
      const news = discover('digits')
      toast((digits ? 'Your totals now count in Malayalam.' : 'Back to the usual numbers.') + news)
    }),
    onErase: () => sheets.eraseSheet(async () => { await store.eraseAll(); habits.forget(); render(); toast('Everything was erased.') }),
  }
  const focused = document.activeElement?.closest?.('#page [data-id]')?.dataset.id
  page.replaceChildren(...(view === 'entries' ? entries() : views[view](ctx)).filter(Boolean))
  if (focused) page.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus()
  if (arrive) fadeIn(page)
}

let repeating = false
function renderRepeats() {
  const repeats = view === 'entries' ? (summaryFor(today.slice(0, 7))?.repeats || []).slice(0, 6) : []
  $('repeats').hidden = !repeats.length
  $('repeats').replaceChildren(...repeats.map((r) => h('button', {
    type: 'button', class: 'button button-tonal',
    async onclick() {
      // Saving redraws these buttons, so the guard against double taps cannot live on the button.
      if (repeating) return
      repeating = true
      if (await attempt(() => addTxn({ ...blank, amount: r.amount, title: r.title, category: r.category, pay: r.pay, date: today }))) kit.closeSheet('adder')
      setTimeout(() => { repeating = false }, 600)
    },
  }, `${r.title || r.category} ${rupees(r.amount)}`)))
}

function render(arrive = false) {
  summary = summaryFor(month)
  renderCover()
  renderPage(arrive)
  if (store) renderRepeats()
  renderStreak()
}

function go(next) {
  view = next
  document.body.dataset.view = view
  markTab()
  $('scroll').scrollTop = 0
  render(true)
}

function markTab() {
  for (const b of $('tabs').children) {
    b.classList.toggle('tab-link-active', b.dataset.view === view)
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
}

function turn(by) {
  month = addMonths(month, by)
  render(true)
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
  if (habits.isMagicWord(text)) {
    kit.burst()
    return void box.replaceChildren(`ചില്ലറ! That is us.${discover('word')}`)
  }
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
        picked = e.target.value
        pickedFor = p.title
        box.firstChild.replaceWith(tile(picked))
      },
    })
  }
  if (p.date !== today) parts.push(`, ${dayLabel(p.date, today)}`)
  if (p.owed) parts.push(`, ${who} owes ${rupees(p.owed)}`)
  else if (p.person && !isMoney(p)) parts.push(`, with ${p.person}`)
  if (PAY[p.pay]) parts.push(`, ${PAY[p.pay]}`)
  if (billMatch) parts.push(`, pays your ${billMatch.title} bill`)
  box.replaceChildren(tile(isMoney(p) ? 'People' : picked || p.category), h('span', { class: 'grow' }, ...parts), ...(choice ? [h('span', { class: 'input-dropdown-wrap' }, choice)] : []))
}

/** Keeps unsaved text through a reload, such as an update. */
function keepDraft(text) {
  try { sessionStorage.setItem('draft', text) } catch { /* only a convenience */ }
}
function draft() {
  try { return sessionStorage.getItem('draft') || '' } catch { return '' }
}

function openAdd() {
  kit.openSheet('adder', input)
  grow()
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
  try {
    await addTxn({ ...entry, category, ...paid })
    // Keep anything typed while the save was running.
    if (input.value === typed) input.value = ''
    month = entry.date.slice(0, 7)
    query = $('search').value = ''
    render()
    if (!input.value) kit.closeSheet('adder')
    if (learn) await remember(entry.title, category)
  } catch (e) {
    console.error(e)
    toast(`Not saved. Your text is still in the box. ${e.message || 'Try again.'}`)
  }
  saving = false
  grow()
  preview()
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

async function remove(t) {
  if (await attempt(async () => {
    await store.deleteTxn(t.id)
    toast('Entry deleted.', undo(() => store.saveTxn(t)))
  }, 'Could not delete that.')) return
  render() // the row had slid away, so bring it back
}

const addAgain = (t) => attempt(() => addTxn({ ...blank, kind: t.kind, amount: t.amount, title: t.title, category: t.category, pay: t.pay, date: today }))

function edit(txn) {
  sheets.editSheet(txn, {
    categories: categories(),
    async onSave(next) {
      await store.saveTxn(next)
      if (next.category !== txn.category && next.title && !isMoney(next)) await remember(next.title, next.category)
      render()
      toast('Changes saved.')
    },
    onDelete: remove,
    onAgain: isMoney(txn) || txn.owed ? null : addAgain,
  })
}

function editBill(bill) {
  sheets.billSheet(bill, {
    categories: categories(),
    async onSave(next) { await store.saveBill(next); render(); toast('Bill saved.') },
    onDelete: (b) => attempt(async () => {
      await store.deleteBill(b.id)
      toast('Bill deleted.', undo(() => store.saveBill(b)))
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
    h('button', { type: 'button', class: 'button button-tonal', onclick: () => location.reload() }, 'Reload'))
}

function fromUrl() {
  const params = new URLSearchParams(location.search)
  if (!['add', 'paste', 'text', 'title'].some((k) => params.has(k))) return
  const typed = input.value.trim()
  const shared = [params.get('title'), params.get('text')].filter(Boolean)
  history.replaceState(null, '', location.pathname)
  if (shared.length) input.value = [...new Set(shared)].join('\n')
  openAdd()
  preview()
  if (shared.length && typed && typed !== input.value) toast('The shared text replaced what you had typed.', async () => { openAdd(); fill(typed) })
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
$('prev').append(icon('prev'))
$('next').append(icon('next'))
$('close-add').append(icon('close'))
$('close-add').addEventListener('click', () => kit.closeSheet('adder'))
$('open-add').prepend(icon('plus'))
$('open-add').addEventListener('click', openAdd)
$('streak').addEventListener('click', showProgress)
$('spent').addEventListener('click', fiveTaps(() => {
  if (!store || !coreOk) return
  openJar()
  const news = discover('jar')
  if (news) toast(`You found the coin jar.${news}`)
}))
$('tabs').append(...VIEWS.map((v) => h('button', { type: 'button', class: 'tab-link', 'data-view': v, onclick: () => go(v) },
  icon(v), h('span', { class: 'tabbar-label' }, TITLES[v] || 'Entries'))))
markTab()
document.addEventListener('visibilitychange', () => { if (!document.hidden) newDay() })
setInterval(newDay, 60000)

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
  if (!coreOk) fail('The calculator did not load', 'Your entries are safe, but totals and adding are off. Connect once and reload.')
  input.disabled = false
  input.value = draft()
  grow()
  render(true)
  preview()
  fromUrl()
  if (habits.greeting(today) && !$('say').textContent) {
    const news = discover('day')
    if (news) toast(`${habits.greeting(today)}!${news}`)
  }
}

boot()
