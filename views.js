// The Insights, People and More pages. Each takes the app context and returns nodes.
import { h, field, token } from './dom.js'
import { look } from './categories.js'
import { rupees, parseRupees, amountText, addMonths, monthLabel, dayLabel, localToday } from './format.js'
import { categorySelect } from './sheets.js'

const share = (part, whole) => Math.round(part / whole * 100)

/** Spending on each day of the month, as growing columns. */
function dayChart(txns, month, today) {
  const [y, m] = month.split('-').map(Number)
  const days = Array(new Date(y, m, 0).getDate()).fill(0)
  for (const t of txns) if (t.kind === 'expense' && t.date.startsWith(month)) days[Number(t.date.slice(8)) - 1] += t.amount
  const most = Math.max(...days)
  if (most <= 0) return []
  // One rent day would flatten every other day, so a bar far above the rest is cut short, and says so.
  const second = days.toSorted((a, b) => b - a)[1]
  const top = second > 0 ? Math.min(most, second * 2) : most
  const day = (i) => `${month}-${String(i + 1).padStart(2, '0')}`
  return [
    h('h2', {}, 'Day by day'),
    h('section', { class: 'sheetlist pad' },
      h('div', { class: 'days', 'aria-hidden': 'true' }, days.map((spent, i) => {
        const bar = h('span', { class: `${day(i) === today ? 'today' : ''} ${spent > top ? 'cut' : ''}` })
        bar.style.height = spent > 0 ? `${Math.max(4, Math.min(1, spent / top) * 100)}%` : '3px'
        bar.style.animationDelay = `${i * 12}ms`
        return bar
      })),
      h('div', { class: 'days-scale', 'aria-hidden': 'true' }, h('span', {}, '1'), h('span', {}, '15'), h('span', {}, String(days.length))),
      h('p', { class: 'muted' }, `Most in one day: ${rupees(most)}, ${dayLabel(day(days.indexOf(most)), today)}.${top < most ? ' Its bar is cut short to fit.' : ''}`)),
  ]
}

/** One bar split by category, so the biggest slices show at a glance. */
function splitBar(shown, spent) {
  return h('div', { class: 'split', 'aria-hidden': 'true' }, shown.filter((c) => c.spent > 0).map((c) => {
    const part = h('span')
    part.style.flexGrow = c.spent / spent
    part.style.background = look(c.category).color
    return part
  }))
}

export function insights({ state, summary, month, today }) {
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
    bar.style.background = look(c.category).color
    const left = c.budget - c.spent
    return h('li', { class: 'cat' }, token(c.category), h('div', { class: 'grow' },
      h('div', { class: 'bar-head' }, h('span', { class: 'title' }, c.category),
        h('span', {}, spent > 0 && c.spent > 0 && h('span', { class: 'muted' }, `${share(c.spent, spent)}%  `), h('strong', {}, rupees(c.spent)))),
      h('div', { class: 'bar', 'aria-hidden': 'true' }, bar),
      c.budget > 0 && h('p', { class: left < 0 ? 'over' : 'muted' },
        left < 0 ? `${rupees(-left)} over the ${rupees(c.budget)} budget` : `${rupees(left)} left of ${rupees(c.budget)}`)))
  })
  return [
    h('section', { class: 'sheetlist pad' },
      h('p', { class: 'lead' }, compare),
      h('p', { class: 'muted' }, income ? `Money in this month: ${rupees(income)}.` : 'No income recorded this month.')),
    ...dayChart(state.txns, month, today),
    h('h2', {}, 'By category'),
    spent > 0 && splitBar(shown, spent),
    bars.length ? h('ul', { class: 'sheetlist bars' }, bars)
      : h('p', { class: 'note' }, 'Add an expense and its category shows up here.'),
  ]
}

export function people({ summary, onSettle }) {
  if (!summary) return [h('p', { class: 'note' }, 'Balances are not available because the calculator did not load.')]
  const open = summary.people.filter((p) => p.balance)
  if (!open.length) {
    return [h('div', { class: 'empty' }, h('div', { class: 'loose', 'aria-hidden': 'true' }, token('People', 'big')),
      h('p', {}, 'Nobody owes anything. To track a loan, type “gave Ravi 300” on Entries.'))]
  }
  return [h('ul', { class: 'sheetlist' }, open.map((p) => h('li', { class: 'line' },
    h('span', { class: `initial ${p.balance > 0 ? '' : 'owe'}`, 'aria-hidden': 'true' }, [...p.person][0]?.toUpperCase()),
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
        token(b.category),
        h('span', { class: 'grow' }, `${b.category}: ${rupees(b.amount)} a month`),
        h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${b.category} budget`, onclick: () => ctx.onCategoryBudget(b.category, 0) }, 'Remove')))),
      field('Category', pick),
      moneyForm('Budget for it (₹)', 0, 'Set', async (v) => { if (v) await ctx.onCategoryBudget(pick.value, v) })),

    h('h2', {}, 'Monthly bills'),
    h('section', { class: 'sheetlist pad' },
      state.bills.length ? h('ul', {}, state.bills.map((b) => h('li', { class: 'line' },
        token(b.category),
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

    ctx.tilt && h('h2', {}, 'Motion'),
    ctx.tilt && h('section', { class: 'sheetlist pad' },
      h('label', { class: 'switch' }, h('span', { class: 'grow' }, 'Roll the coins when I tilt the phone'),
        h('input', { type: 'checkbox', role: 'switch', checked: ctx.tilt.on, onchange: (e) => ctx.tilt.onChange(e.target.checked) }))),

    h('h2', {}, 'Help and data'),
    h('section', { class: 'sheetlist pad' },
      h('div', { class: 'actions' },
        action('How to paste a bank message', ctx.onPasteHelp),
        action('Erase everything', ctx.onErase, 'danger'))),

    h('p', { class: 'wordmark' }, h('span', { lang: 'ml', class: 'notranslate' }, 'ചില്ലറ'), h('small', {}, 'Chillara: the small change, counted')),
  ]
}
