// The Insights, People and More pages. Each takes the app context and returns nodes.
import { h, field } from './dom.js'
import { rupees, parseRupees, amountText, addMonths, monthLabel, dayLabel, localToday } from './format.js'
import { categorySelect } from './sheets.js'

export function insights({ summary, month, today }) {
  if (!summary) return [h('p', { class: 'note' }, 'Totals are not available because the calculator did not load.')]
  const { spent, previous_spent: before, income, categories } = summary
  const last = monthLabel(addMonths(month, -1), today)
  const compare = !before ? `You have no expenses recorded for ${last} to compare with.`
    : spent === before ? `You have spent the same as in ${last}.`
      : `You have spent ${rupees(Math.abs(spent - before))} ${spent > before ? 'more' : 'less'} than in ${last}.`
  const shown = categories.filter((c) => c.spent || c.budget).sort((a, b) => b.spent - a.spent)
  const most = Math.max(1, ...shown.map((c) => Math.max(c.spent, c.budget)))
  const bars = shown.map((c) => {
    const bar = h('span', { class: 'bar-fill' })
    bar.style.width = `${Math.max(0, c.spent) / most * 100}%`
    const left = c.budget - c.spent
    return h('li', {},
      h('div', { class: 'bar-head' }, h('span', {}, c.category), h('strong', {}, rupees(c.spent))),
      h('div', { class: 'bar', 'aria-hidden': 'true' }, bar),
      c.budget > 0 && h('p', { class: left < 0 ? 'over' : 'muted' },
        left < 0 ? `${rupees(-left)} over the ${rupees(c.budget)} budget` : `${rupees(left)} left of ${rupees(c.budget)}`))
  })
  return [
    h('p', { class: 'lead' }, compare),
    h('p', { class: 'lead' }, income ? `Money in this month: ${rupees(income)}.` : 'No income recorded this month.'),
    h('h2', {}, 'By category'),
    bars.length ? h('ul', { class: 'sheetlist bars' }, bars)
      : h('p', { class: 'note' }, 'Add an expense and its category shows up here.'),
  ]
}

export function people({ summary, onSettle }) {
  if (!summary) return [h('p', { class: 'note' }, 'Balances are not available because the calculator did not load.')]
  const open = summary.people.filter((p) => p.balance)
  if (!open.length) {
    return [h('p', { class: 'note' }, 'Nobody owes anything. To track a loan, type “gave Ravi 300” on Entries.')]
  }
  return [h('ul', { class: 'sheetlist' }, open.map((p) => h('li', { class: 'line' },
    h('span', { class: 'grow' }, p.balance > 0 ? `${p.person} owes you ${rupees(p.balance)}` : `You owe ${p.person} ${rupees(-p.balance)}`),
    h('button', { type: 'button', class: 'button', 'aria-label': `Settle with ${p.person}`, onclick: () => onSettle(p) }, 'Settle'))))]
}

function moneyForm(label, paise, button, submit) {
  const input = h('input', { inputMode: 'decimal', autocomplete: 'off', value: paise ? amountText(paise) : '' })
  const error = h('p', { class: 'error', role: 'alert' })
  let busy = false
  return h('form', {
    noValidate: true,
    async onsubmit(e) {
      e.preventDefault()
      if (busy) return
      const value = input.value.trim() ? parseRupees(input.value) : 0
      if (value === null) { error.textContent = 'Write a number, like 15000.'; return }
      busy = true
      await submit(value)
      busy = false
    },
  }, h('div', { class: 'inline' }, field(label, input), h('button', { class: 'button' }, button)), error)
}

export function more(ctx) {
  const { state, categories, budgets } = ctx
  const pick = categorySelect('Food', categories)
  const old = state.lastBackup ? new Date(state.lastBackup) : null
  const stale = state.txns.length >= 20 && (!old || Date.now() - old > 30 * 864e5)
  const file = h('input', {
    type: 'file', accept: '.json,application/json', class: 'visually-hidden', tabIndex: -1,
    onchange() { const [f] = file.files; file.value = ''; if (f) ctx.onRestoreFile(f) },
  })
  const action = (label, onclick, kind = '') => h('button', { type: 'button', class: `button ${kind}`, onclick }, label)

  return [
    h('h2', {}, 'Monthly budget'),
    h('section', { class: 'sheetlist pad' },
      moneyForm('Budget (₹)', state.budget, 'Save budget', ctx.onBudget),
      h('p', { class: 'muted' }, 'Leave it empty and save to remove the budget.')),

    h('h2', {}, 'Category budgets'),
    h('section', { class: 'sheetlist pad' },
      budgets.length > 0 && h('ul', {}, budgets.map((b) => h('li', { class: 'line' },
        h('span', { class: 'grow' }, `${b.category}: ${rupees(b.amount)} a month`),
        h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${b.category} budget`, onclick: () => ctx.onCategoryBudget(b.category, 0) }, 'Remove')))),
      field('Category', pick),
      moneyForm('Budget for it (₹)', 0, 'Set', async (v) => { if (v) await ctx.onCategoryBudget(pick.value, v) })),

    h('h2', {}, 'Monthly bills'),
    h('section', { class: 'sheetlist pad' },
      state.bills.length ? h('ul', {}, state.bills.map((b) => h('li', { class: 'line' },
        h('span', { class: 'grow' }, `${b.title}, ${rupees(b.amount)}`, h('small', {}, `Due on day ${b.day}`)),
        h('button', { type: 'button', class: 'link', 'aria-label': `Edit ${b.title}`, onclick: () => ctx.onBill(b) }, 'Edit'))))
        : h('p', { class: 'muted' }, 'Add rent, phone or power once and pay it in one tap each month.'),
      action('Add a bill', () => ctx.onBill(null))),

    h('h2', {}, 'Backup'),
    h('section', { class: 'sheetlist pad' },
      h('p', {}, old ? `Last backup: ${dayLabel(localToday(old), ctx.today)}.` : 'No backup yet.'),
      stale && h('p', { class: 'nudge' }, 'Your entries are only on this device. Download a backup so you do not lose them.'),
      h('div', { class: 'actions' },
        action('Download backup', ctx.onBackup, 'primary'),
        action('Restore from a file', () => file.click()),
        action('Export CSV', ctx.onCsv)),
      file),

    h('h2', {}, 'Help and data'),
    h('section', { class: 'sheetlist pad' },
      h('div', { class: 'actions' },
        action('How to paste a bank message', ctx.onPasteHelp),
        action('Erase everything', ctx.onErase, 'danger'))),
  ]
}
