// Everything that opens in the shared sheet.
import { h, $, field, group, icon } from './dom.js'
import * as kit from './kit.js'
import { rupees, parseRupees, amountText } from './format.js'

export const closeSheet = () => kit.closeSheet('sheet')

function open(title, ...body) {
  const head = h('h2', { id: 'sheet-title', tabIndex: -1 }, title)
  $('sheet').replaceChildren(
    h('div', { class: 'sheet-top' }, head,
      h('button', { type: 'button', class: 'round', 'aria-label': 'Close', onclick: closeSheet }, icon('close'))),
    h('div', { class: 'sheet-body' }, ...body.filter(Boolean)))
  if (kit.sheetOpen('sheet')) head.focus()
  else kit.openSheet('sheet', head)
}

/** A form that runs `submit` once at a time and shows what went wrong. A returned string is an error. */
function form(submit, ...kids) {
  let busy = false
  const error = h('p', { class: 'error', role: 'alert' })
  return h('form', {
    noValidate: true,
    async onsubmit(event) {
      event.preventDefault()
      if (busy) return
      busy = true
      error.textContent = ''
      try {
        const problem = await submit(event.submitter)
        // Stay busy once saved: the sheet is still sliding away and must not save a second tap.
        if (!problem) return closeSheet()
        error.textContent = problem
      } catch (e) {
        error.textContent = `That did not save. ${e.message || 'Try again.'}`
      }
      busy = false
    },
  }, ...kids.slice(0, -1).filter(Boolean), error, kids.at(-1))
}

const select = (value, options, props = {}) => {
  const el = h('select', props, options.map(([v, label]) => h('option', { value: v }, label)))
  el.value = value
  return el
}

export const categorySelect = (value, categories, props) =>
  select(value || 'Other', [...new Set([...categories, value || 'Other'])].map((c) => [c, c]), props)

const amountInput = (paise) =>
  h('input', { inputMode: 'decimal', autocomplete: 'off', value: paise ? amountText(paise) : '' })

export function editSheet(txn, { categories, onSave, onDelete, onAgain }) {
  const kind = select(txn.kind, [['expense', 'Expense'], ['income', 'Income'], ['gave', 'You gave money'], ['got', 'You got money']])
  const title = h('input', { value: txn.title, autocomplete: 'off' })
  const amount = amountInput(txn.amount)
  const category = categorySelect(txn.category, categories)
  const date = h('input', { type: 'date', value: txn.date })
  const person = h('input', { value: txn.person, autocomplete: 'off' })
  const owed = amountInput(txn.owed)
  const pay = select(txn.pay, [['', 'Not set'], ['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card']])
  const categoryField = field('Category', category)
  const personField = field('Person', person)
  const owedField = field('They owe you', owed, 'Leave empty if nobody owes a share.')
  const show = () => {
    const money = kind.value === 'gave' || kind.value === 'got'
    categoryField.hidden = money
    owedField.hidden = kind.value !== 'expense'
    personField.hidden = kind.value === 'income'
  }
  kind.addEventListener('change', show)
  show()

  open('Edit entry', form(async () => {
    const money = kind.value === 'gave' || kind.value === 'got'
    const paise = parseRupees(amount.value)
    const share = kind.value === 'expense' && owed.value.trim() ? parseRupees(owed.value) : 0
    const who = kind.value === 'income' ? '' : person.value.trim()
    // A split where the others owe the whole bill leaves my share at zero.
    if (paise === null || (!paise && !share)) return 'Add an amount, like 180.'
    if (share === null) return 'Write what they owe as a number, like 300.'
    if ((money || share) && !who) return 'Add the person’s name.'
    if (!date.value) return 'Pick a date.'
    await onSave({
      ...txn, kind: kind.value, amount: paise, title: title.value.trim(),
      category: money ? txn.category : category.value, date: date.value,
      person: who, owed: share, pay: pay.value,
    })
  },
  group([field('Title', title), field('Amount (₹)', amount), field('Type', kind), categoryField,
    field('Date', date), personField, owedField, field('Paid by', pay)]),
  onAgain && h('button', { type: 'button', class: 'button button-large', onclick() { closeSheet(); onAgain(txn) } }, 'Add again today'),
  h('div', { class: 'actions' },
    h('button', { class: 'button button-fill button-large' }, 'Save'),
    h('button', {
      type: 'button', class: 'button button-large danger',
      async onclick(e) {
        e.currentTarget.disabled = true
        closeSheet()
        await onDelete(txn)
      },
    }, 'Delete'))))
}

export function billSheet(bill, { categories, onSave, onDelete }) {
  const title = h('input', { value: bill?.title || '', autocomplete: 'off', placeholder: 'Rent' })
  const amount = amountInput(bill?.amount)
  const category = categorySelect(bill?.category || 'Bills', categories)
  const day = h('input', { inputMode: 'numeric', value: bill ? String(bill.day) : '', autocomplete: 'off' })
  open(bill ? 'Edit bill' : 'Add a bill', form(async () => {
    const paise = parseRupees(amount.value)
    const due = Number(day.value.trim())
    if (!title.value.trim()) return 'Give the bill a name.'
    if (!paise) return 'Add an amount, like 180.'
    if (!Number.isInteger(due) || due < 1 || due > 31) return 'Write a day from 1 to 31.'
    await onSave({ ...(bill && { id: bill.id }), title: title.value.trim(), amount: paise, category: category.value, day: due })
  },
  group([field('Name', title), field('Amount (₹)', amount), field('Category', category),
    field('Due day of the month', day, 'Short months use their last day. If this month’s date has passed, it starts next month.')]),
  h('div', { class: 'actions' },
    h('button', { class: 'button button-fill button-large' }, 'Save bill'),
    bill && h('button', {
      type: 'button', class: 'button button-large danger',
      async onclick(e) {
        e.currentTarget.disabled = true
        closeSheet()
        await onDelete(bill)
      },
    }, 'Delete bill'))))
}

export function settleSheet(person, balance, onConfirm) {
  const sum = rupees(Math.abs(balance))
  const line = balance > 0 ? `${person} gave you ${sum}` : `You gave ${person} ${sum}`
  open(`Settle with ${person}`,
    h('p', {}, `This records “${line}”, dated today.`),
    form(() => onConfirm(), h('div', { class: 'actions' }, h('button', { class: 'button button-fill button-large' }, `Record ${sum}`))))
}

export function backupSheet(onSaved) {
  open('Did the backup save?',
    h('p', {}, 'Check your downloads for a file starting with “chillara”. Then copy it somewhere off this device, such as Drive or email.'),
    form(() => onSaved(), h('div', { class: 'actions' },
      h('button', { class: 'button button-fill button-large' }, 'Yes, it saved'),
      h('button', { type: 'button', class: 'button button-large', onclick: closeSheet }, 'No'))))
}

export function restoreSheet(counts, onRestore) {
  const found = `This file has ${counts.txns} ${counts.txns === 1 ? 'entry' : 'entries'} and ${counts.bills} ${counts.bills === 1 ? 'bill' : 'bills'}.`
  const choose = () => open('Restore backup',
    h('p', {}, found),
    h('p', {}, 'Merge adds what is missing and keeps your newer changes, but entries you deleted since this backup come back. Replace removes what is here first.'),
    form(() => onRestore('merge'), h('div', { class: 'actions' },
      h('button', { class: 'button button-fill button-large' }, 'Merge'),
      h('button', { type: 'button', class: 'button button-large danger', onclick: confirm }, 'Replace'))))
  const confirm = () => open('Replace everything?',
    h('p', {}, `${found} Everything now on this device will be removed. You cannot undo this.`),
    form(() => onRestore('replace'), h('div', { class: 'actions' },
      h('button', { class: 'button button-large danger' }, 'Yes, replace'),
      h('button', { type: 'button', class: 'button button-large', onclick: choose }, 'Go back'))))
  choose()
}

export function eraseSheet(onErase) {
  const word = h('input', { autocomplete: 'off', autocapitalize: 'characters', spellcheck: false })
  open('Erase everything',
    h('p', {}, 'This removes every entry, bill and budget from this device. You cannot undo it. Download a backup first if you may want them.'),
    form(async () => {
      if (word.value.trim() !== 'ERASE') return 'Type ERASE in capitals to confirm.'
      await onErase()
    }, group([field('Type ERASE to confirm', word)]),
    h('div', { class: 'actions' }, h('button', { class: 'button button-large danger' }, 'Erase everything'))))
}

export function pasteHelp(onTry) {
  open('Paste a bank message',
    h('ol', {},
      h('li', {}, 'Open your messages and copy the bank or UPI message.'),
      h('li', {}, 'Come back here, tap Add expense and paste it in the box.'),
      h('li', {}, 'Check the preview, then press Add. Nothing is saved before that.')),
    h('p', {}, 'On Android you can also share a message to Chillara, if you have installed it.'),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'button button-fill button-large', onclick() { closeSheet(); onTry() } }, 'Go to the box')))
}

/** The streak, the milestones and what is still hidden. */
export function progressSheet({ streak, milestones, secrets, found, onQuiet, onJar }) {
  const { count, best, today, week } = streak
  const day = new Intl.DateTimeFormat('en-IN', { weekday: 'narrow' })
  const name = new Intl.DateTimeFormat('en-IN', { weekday: 'long' })
  const at = (date) => new Date(`${date}T12:00`)
  const row = (glyph, title, note, on, action) => h('li', { class: on ? '' : 'locked' }, h(action ? 'button' : 'div', { class: `item-content ${action ? 'item-link' : ''}`, ...(action && { type: 'button', onclick: action }) },
    h('div', { class: 'item-media' }, h('span', { class: 'tile', 'aria-hidden': 'true' }, icon(on ? glyph : 'lock'))),
    h('div', { class: 'item-inner' }, h('div', { class: 'item-title' }, title, note && h('div', { class: 'item-footer' }, note)))))
  open(count === 1 ? '1 day in a row' : `${count} days in a row`,
    h('ul', { class: 'week' }, week.map((d) => h('li', { class: d.done ? 'done' : '' },
      h('span', { 'aria-hidden': 'true' }, d.done ? icon('check') : ''),
      h('small', { 'aria-hidden': 'true' }, day.format(at(d.date))),
      h('span', { class: 'visually-hidden' }, `${name.format(at(d.date))}: ${d.done ? 'done' : 'nothing noted'}`)))),
    h('p', { class: 'muted' }, today ? `Today is noted. Your longest run is ${best} ${best === 1 ? 'day' : 'days'}.`
      : 'Add an entry today, or mark it as a day without spending.'),
    !today && h('button', { type: 'button', class: 'button button-large', onclick: onQuiet }, 'I spent nothing today'),
    h('h3', {}, 'Milestones'),
    h('ul', { class: 'medals' }, milestones.map((m) => h('li', { class: m.done ? 'done' : '' },
      h('span', { 'aria-hidden': 'true' }, icon(m.icon)), h('small', {}, m.name),
      h('span', { class: 'visually-hidden' }, m.done ? 'reached' : 'not yet')))),
    h('h3', {}, `Secrets, ${found.length} of ${Object.keys(secrets).length} found`),
    group(Object.entries(secrets).map(([id, [glyph, title, hint]]) => {
      const on = found.includes(id)
      return row(glyph, on ? title : 'Hidden', on ? '' : hint, on, on && id === 'jar' ? onJar : null)
    })))
}
