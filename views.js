// The Insights, People and More pages. Each takes the app context and returns nodes.
import { h, field, group, icon, tile } from './dom.js'
import { look } from './categories.js'
import { lastWeeks } from './habits.js'
import { rupees, parseRupees, amountText, addMonths, monthLabel, dayLabel, localToday } from './format.js'
import { categorySelect } from './sheets.js'

const title = (text) => h('h2', { class: 'block-title' }, text)
const card = (...kids) => h('div', { class: 'block block-strong inset' }, ...kids)
const share = (part, whole) => Math.round(part / whole * 100)

/** One row of a card list: icon, text with a note under it, and something at the end. */
export const line = (category, text, note, end, props = {}) => h('li', props, h('div', { class: 'item-content' },
  h('div', { class: 'item-media' }, tile(category)),
  h('div', { class: 'item-inner' }, h('div', { class: 'item-title' }, text, note && h('div', { class: 'item-footer' }, note)),
    end && h('div', { class: 'item-after' }, end))))

/** Spending on each day of the month. */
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
  return [title('Day by day'), card(
    h('div', { class: 'days', 'aria-hidden': 'true' }, days.map((spent, i) => {
      const bar = h('span', { class: `${day(i) === today ? 'today' : ''} ${spent > top ? 'cut' : ''}` })
      bar.style.height = spent > 0 ? `${Math.max(4, Math.min(1, spent / top) * 100)}%` : '3px'
      return bar
    })),
    h('div', { class: 'days-scale', 'aria-hidden': 'true' }, h('span', {}, '1'), h('span', {}, '15'), h('span', {}, String(days.length))),
    h('p', { class: 'muted' }, `Most in one day: ${rupees(most)}, ${dayLabel(day(days.indexOf(most)), today)}.${top < most ? ' Its bar is cut short to fit.' : ''}`))]
}

const versus = (now, before, then) => now === before ? `The same as ${then}.`
  : `${rupees(Math.abs(now - before))} ${now > before ? 'more' : 'less'} than ${then}.`

export function insights({ state, summary, month, today }) {
  if (!summary) return [h('p', { class: 'note' }, 'Totals are not available because the calculator did not load.')]
  const { spent, previous_spent: before, income, categories } = summary
  const last = monthLabel(addMonths(month, -1), today)
  const week = lastWeeks(state.txns, today)
  const facts = [
    month === today.slice(0, 7) && ['Last 7 days', rupees(week.now), week.before ? versus(week.now, week.before, 'the 7 days before') : ''],
    before > 0 && [last, rupees(before), `${monthLabel(month, today)} so far is ${versus(spent, before, 'that').toLowerCase()}`],
    income > 0 && ['Money in', rupees(income), ''],
  ].filter(Boolean)
  const shown = categories.filter((c) => c.spent || c.budget).sort((a, b) => b.spent - a.spent)
  const most = Math.max(1, ...shown.map((c) => Math.max(c.spent, c.budget)))
  const bars = shown.map((c) => {
    const fill = h('span')
    fill.style.transform = `translateX(${Math.max(0, c.spent) / most * 100 - 100}%)`
    fill.style.background = look(c.category).color
    const left = c.budget - c.spent
    return h('li', {}, h('div', { class: 'item-content' }, h('div', { class: 'item-media' }, tile(c.category)),
      h('div', { class: 'item-inner cat' },
        h('div', { class: 'ends' }, h('span', {}, c.category),
          h('span', {}, spent > 0 && c.spent > 0 && h('span', { class: 'muted' }, `${share(c.spent, spent)}%  `), h('strong', {}, rupees(c.spent)))),
        h('div', { class: 'progressbar', 'aria-hidden': 'true' }, fill),
        c.budget > 0 && h('div', { class: `item-footer ${left < 0 ? 'over' : ''}` },
          left < 0 ? `${rupees(-left)} over the ${rupees(c.budget)} budget` : `${rupees(left)} left of ${rupees(c.budget)}`))))
  })
  return [
    facts.length > 0 && group(facts.map(([name, sum, note]) => h('li', {}, h('div', { class: 'item-content' }, h('div', { class: 'item-inner' },
      h('div', { class: 'item-title' }, name, note && h('div', { class: 'item-footer' }, note)), h('div', { class: 'item-after amount' }, sum)))))),
    ...dayChart(state.txns, month, today),
    title('By category'),
    bars.length ? group(bars) : h('p', { class: 'note' }, 'Add an expense and its category shows up here.'),
  ]
}

export function people({ summary, onSettle }) {
  if (!summary) return [h('p', { class: 'note' }, 'Balances are not available because the calculator did not load.')]
  const open = summary.people.filter((p) => p.balance)
  if (!open.length) {
    return [h('div', { class: 'empty' }, tile('People'), h('h2', {}, 'Nobody owes anything'),
      h('p', {}, 'To track a loan, add “gave Ravi 300”.'))]
  }
  return [group(open.map((p) => line('People', p.person, p.balance > 0 ? `Owes you ${rupees(p.balance)}` : `You owe ${rupees(-p.balance)}`,
    h('button', { type: 'button', class: 'button button-tonal', 'aria-label': `Settle with ${p.person}`, onclick: () => onSettle(p) }, 'Settle'))))]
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
  }, group([field(label, input)], 'flat'), error, h('button', { class: 'button button-tonal button-large' }, button))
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
  const action = (glyph, label, onclick, kind = '') => h('li', {}, h('button', { type: 'button', class: `item-link item-content ${kind}`, onclick },
    h('div', { class: 'item-media' }, icon(glyph)), h('div', { class: 'item-inner' }, h('div', { class: 'item-title' }, label))))
  const small = (label, name, onclick) => h('button', { type: 'button', class: 'plain', 'aria-label': name, onclick }, label)

  return [
    title('Monthly budget'),
    card(moneyForm('Budget (₹)', state.budget, 'Save budget', ctx.onBudget),
      h('p', { class: 'muted' }, 'Leave it empty and save to remove the budget.')),

    title('Category budgets'),
    budgets.length > 0 && group(budgets.map((b) => line(b.category, b.category, `${rupees(b.amount)} a month`,
      small('Remove', `Remove ${b.category} budget`, () => ctx.onCategoryBudget(b.category, 0))))),
    card(group([field('Category', pick)], 'flat'),
      moneyForm('Budget for it (₹)', 0, 'Set category budget', async (v) => { if (v) await ctx.onCategoryBudget(pick.value, v) })),

    title('Monthly bills'),
    group([...state.bills.map((b) => line(b.category, b.title, `${rupees(b.amount)}, due on day ${b.day}`,
      small('Edit', `Edit ${b.title}`, () => ctx.onBill(b)))),
    action('plus', 'Add a bill', () => ctx.onBill(null))]),
    !state.bills.length && h('p', { class: 'note' }, 'Add rent, phone or power once and pay it in one tap each month.'),

    title('Backup'),
    stale && card(h('p', {}, 'Your entries are only on this device. Download a backup so you do not lose them.')),
    group([
      action('shield', 'Download backup', ctx.onBackup),
      action('entries', 'Restore from a file', () => file.click()),
      action('insights', 'Export CSV', ctx.onCsv),
    ]),
    h('p', { class: 'note' }, old ? `Last backup: ${dayLabel(localToday(old), ctx.today)}.` : 'No backup yet.'),
    file,

    title('Help and data'),
    group([
      action('wand', 'How to paste a bank message', ctx.onPasteHelp),
      action('alert', 'Erase everything', ctx.onErase, 'danger'),
    ]),

    h('div', { class: 'wordmark', onclick: ctx.onWordmark }, h('span', { lang: 'ml', class: 'notranslate' }, 'ചില്ലറ'), h('small', {}, 'Chillara: small change, counted')),
  ]
}
