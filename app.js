const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const money = (value) => new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(Number(value) || 0);
const today = new Date();
const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const monthName = (date) => new Intl.DateTimeFormat('sk-SK', { month: 'long', year: 'numeric' }).format(date);
const uid = () => crypto.randomUUID();
const localDateISO = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const demo = {
  categories: [
    { id: 'c1', name: 'Vydaje', budget: 900 },
    { id: 'c2', name: 'Extra', budget: 300 },
    { id: 'c3', name: 'Rezerva', budget: 300 },
    { id: 'c4', name: 'Výlety', budget: 300 }
  ],
  expenses: [
    { id: 'e1', date: monthKey(today) + '-03', description: 'Nákup', amount: 54.27, categoryId: 'c1', creditCard: false },
    { id: 'e2', date: monthKey(today) + '-05', description: 'Tankovanie (OMV)', amount: 40, categoryId: 'c1', creditCard: false },
    { id: 'e3', date: monthKey(today) + '-07', description: 'Darček', amount: 32, categoryId: 'c2', creditCard: false },
    { id: 'e4', date: monthKey(today) + '-09', description: 'Parkovanie', amount: 2.70, categoryId: 'c1', creditCard: true }
  ],
  regular: [
    { id: 'r1', name: 'Hypotéka', amount: 766.67, frequency: 'Mesačne', date: '2027-12-28', kind: 'payment', include: true, note: 'Mesačná splátka' },
    { id: 'r2', name: 'VSE', amount: 140, frequency: 'Mesačne', date: '', kind: 'payment', include: true, note: '' },
    { id: 'r3', name: 'Poistka domu', amount: 202.46, frequency: 'Ročne', date: '2027-11-10', kind: 'payment', include: true, note: 'Ročná platba – skontrolovať výšku pri výročí.' },
    { id: 'r4', name: 'Koniec fixácie – hypotéka', amount: 0, frequency: 'Jednorazovo', date: '2027-12-28', kind: 'reminder', include: false, note: 'Overiť novú úrokovú sadzbu a výšku splátky.' }
  ],
  savings: [
    { id: 's1', name: 'Extra rezerva', balance: 7039.78, monthly: 100 },
    { id: 's2', name: 'Výlety', balance: 569.47, monthly: 150 },
    { id: 's3', name: 'Rent', balance: 770, monthly: 100 }
  ],
  incomes: [
    { id: 'i1', name: 'Môj príjem', amount: 2500 },
    { id: 'i2', name: 'Príjem manželky', amount: 500.1 },
    { id: 'i3', name: 'Prenájom', amount: 0 },
    { id: 'i4', name: 'Stravné', amount: 0 }
  ],
  allocations: { everyday: 900, extra: 300, home: 984.58, reserve: 300, investment: 100, savings: 80 },
  creditCardLimit: 250
};

const stored = JSON.parse(localStorage.getItem('expenses-prototype-v1') || 'null');
let state = stored ? {
  ...demo,
  ...stored,
  categories: (stored.categories || demo.categories).map(({ type, ...category }) => category),
  expenses: (stored.expenses || demo.expenses).map(expense => ({ creditCard: false, ...expense })),
  regular: (stored.regular || demo.regular).map(item => ({ note: '', ...item })),
  incomes: stored.incomes || demo.incomes,
  allocations: { ...demo.allocations, ...(stored.allocations || {}) },
  creditCardLimit: Number.isFinite(Number(stored.creditCardLimit)) ? Number(stored.creditCardLimit) : 250
} : structuredClone(demo);

let currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let scope = 'life';
let editingCategoryId = null;

function save() {
  localStorage.setItem('expenses-prototype-v1', JSON.stringify(state));
  render();
}
function categoryById(id) { return state.categories.find(category => category.id === id); }
function expensesThisMonth() { return state.expenses.filter(expense => expense.date?.slice(0, 7) === monthKey(currentMonth)); }
function amountForCategory(category) {
  return expensesThisMonth().filter(expense => expense.categoryId === category.id).reduce((sum, expense) => sum + Number(expense.amount), 0);
}
function regularMonthlyTotal() {
  return state.regular.filter(item => item.kind === 'payment' && item.include)
    .reduce((sum, item) => {
      if (item.frequency === 'Jednorazovo') return sum + (item.date?.slice(0, 7) === monthKey(currentMonth) ? Number(item.amount) : 0);
      const divisor = item.frequency === 'Ročne' ? 12 : item.frequency === 'Štvrťročne' ? 3 : 1;
      return sum + Number(item.amount) / divisor;
    }, 0);
}
function incomeTotal() { return state.incomes.reduce((sum, income) => sum + Number(income.amount || 0), 0); }
function savingsMonthlyTotal() { return state.savings.reduce((sum, saving) => sum + Number(saving.monthly || 0), 0); }
function allocatedTotal() { return Object.values(state.allocations).reduce((sum, value) => sum + Number(value || 0), 0); }
function travelAvailable() { return incomeTotal() - allocatedTotal(); }
function formatDate(date) {
  return date ? new Date(date + 'T12:00:00').toLocaleDateString('sk-SK') : 'Bez dátumu';
}
function render() {
  $('#monthLabel').textContent = monthName(currentMonth).replace(/^./, letter => letter.toLocaleUpperCase('sk-SK'));
  const categories = state.categories;
  const transactions = expensesThisMonth();
  const lifeSpent = transactions.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const regular = scope === 'total' ? regularMonthlyTotal() : 0;
  const savings = scope === 'total' ? savingsMonthlyTotal() : 0;
  const budget = scope === 'life' ? categories.reduce((sum, category) => sum + Number(category.budget || 0), 0) : incomeTotal();
  const spent = scope === 'life' ? lifeSpent : lifeSpent + regular + savings;
  const remaining = budget - spent;
  const percent = budget > 0 ? Math.min(100, spent / budget * 100) : 0;

  $('#budgetMetricLabel').textContent = scope === 'life' ? 'Budget kategórií' : 'Celkový príjem';
  $('#spentMetricLabel').textContent = scope === 'life' ? 'Minuté' : 'Výdavky + odložené';
  $('#budgetTotal').textContent = money(budget);
  $('#spentTotal').textContent = money(spent);
  $('#remainingTotal').textContent = money(remaining);
  $('#remainingTotal').classList.toggle('negative', remaining < 0);
  $('#overallProgress').style.width = percent + '%';
  $('#spentPercent').textContent = `${Math.round(percent)} % ${scope === 'life' ? 'minuté' : 'príjmu použitých'}`;
  $('#budgetCaption').textContent = scope === 'life' ? 'z nastavených budgetov' : 'z celkového príjmu';
  $('#scopeNote').textContent = scope === 'life'
    ? 'Život = tvoje vlastné kategórie a ich mesačné budgety.'
    : 'Celkom = príjmy mínus výdavky, pravidelné platby a plánované vklady do sporenia.';

  const cardTotal = transactions.filter(expense => expense.creditCard).reduce((sum, expense) => sum + Number(expense.amount), 0);
  $('#incomeTotalInline').textContent = money(incomeTotal());
  $('#travelAvailable').textContent = money(travelAvailable());
  $('#plannedEveryday').textContent = money(state.allocations.everyday);
  $('#plannedExtra').textContent = money(state.allocations.extra);
  $('#plannedHome').textContent = money(state.allocations.home);
  $('#plannedReserve').textContent = money(state.allocations.reserve);
  $('#plannedInvestment').textContent = money(state.allocations.investment);
  $('#plannedSavings').textContent = money(state.allocations.savings);
  $('#creditCardLimit').textContent = money(state.creditCardLimit);
  $('#creditCardTotal').textContent = money(cardTotal);
  $('#regularMonthlyInline').textContent = money(regularMonthlyTotal());
  $('#savingsMonthlyInline').textContent = money(savingsMonthlyTotal());
  $('#lifeSpentInline').textContent = money(lifeSpent);
  $('#creditCardCount').textContent = transactions.filter(expense => expense.creditCard).length + ' platieb KK';

  const lifeBudget = categories.reduce((sum, category) => sum + Number(category.budget || 0), 0);
  const usage = lifeBudget > 0 ? Math.min(100, lifeSpent / lifeBudget * 100) : 0;
  $('#usageRing').style.background = `conic-gradient(var(--green2) ${usage}%, #e8eeea ${usage}% 100%)`;
  $('#usageRingValue').textContent = `${Math.round(usage)} %`;
  renderCategories();
  renderTransactions();
  renderRegular();
  renderReminders();
  renderSavings();
  renderIncomes();
  $('#toggleRegular').checked = localStorage.getItem('expenses-show-regular') !== 'false';
  $('#toggleSavings').checked = localStorage.getItem('expenses-show-savings') !== 'false';
  $('.nav-btn[data-page="regular"]').classList.toggle('hidden', !$('#toggleRegular').checked);
  $('.nav-btn[data-page="savings"]').classList.toggle('hidden', !$('#toggleSavings').checked);
}
function renderChart(spent, transactions) {
  const day = monthKey(currentMonth) === monthKey(today) ? today.getDate() : new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0).getDate();
  let running = 0;
  const points = [];
  for (let d = 1; d <= day; d++) {
    running += transactions.filter(expense => Number(expense.date.slice(8, 10)) === d).reduce((sum, expense) => sum + Number(expense.amount), 0);
    if (d === 1 || d % 3 === 0 || d === day) points.push([d, running]);
  }
  const max = Math.max(600, Math.ceil(Math.max(spent, 1) / 600) * 600);
  const coords = points.map(([d, value]) => [((d - 1) / 30) * 520, 160 - (value / max) * 150]);
  $('#chartLine').setAttribute('points', coords.map(point => point.join(',')).join(' '));
  $('#chartArea').setAttribute('d', coords.length ? `M ${coords[0][0]} 160 L ${coords.map(point => point.join(' ')).join(' L ')} L ${coords.at(-1)[0]} 160 Z` : '');
  $('#chartDot').setAttribute('cx', coords.at(-1)?.[0] || 0);
  $('#chartDot').setAttribute('cy', coords.at(-1)?.[1] || 160);
  $('.chart-y').innerHTML = `<span>${money(max)}</span><span>${money(max * 2 / 3)}</span><span>${money(max / 3)}</span><span>0 €</span>`;
}
function renderCategories() {
  $('#categoryGrid').innerHTML = state.categories.map(category => {
    const spent = amountForCategory(category);
    const budget = Number(category.budget) || 0;
    const percent = budget ? Math.min(100, spent / budget * 100) : 0;
    return `<article class="category-card">
      <div class="category-top"><div class="category-icon">▣</div><div class="category-name">${esc(category.name)}</div><button class="more-btn" data-edit-category="${category.id}" aria-label="Upraviť kategóriu">···</button></div>
      <div class="category-values"><div><span>Budget</span><strong>${money(budget)}</strong></div><div><span>Minuté</span><strong>${money(spent)}</strong></div><div><span>Zostáva</span><strong>${money(budget - spent)}</strong></div></div>
      <div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div>
      <div class="category-foot"><span>${Math.round(percent)} % minuté</span><span>${budget ? money(budget - spent) : 'Bez budgetu'}</span></div>
    </article>`;
  }).join('') || '<p class="hint">Zatiaľ nemáš vytvorené kategórie.</p>';
  $('#categoryGrid').querySelectorAll('[data-edit-category]').forEach(button => button.onclick = () => openCategory(button.dataset.editCategory));
  $('#expenseCategory').innerHTML = state.categories.map(category => `<option value="${category.id}">${esc(category.name)}</option>`).join('');
}
function renderTransactions() {
  const transactions = expensesThisMonth().sort((a, b) => b.date.localeCompare(a.date));
  $('#transactionCount').textContent = `${transactions.length} záznamov`;
  $('#transactionList').innerHTML = transactions.map(expense => {
    const category = categoryById(expense.categoryId);
    return `<div class="transaction-row">
      <span>${new Intl.DateTimeFormat('sk-SK', { day: 'numeric', month: 'numeric' }).format(new Date(expense.date + 'T12:00:00'))}</span>
      <span class="transaction-description">${esc(expense.description)} ${expense.creditCard ? '<span class="cc-tag">KK</span>' : ''}</span>
      <span><span class="transaction-category">${esc(category?.name || 'Bez kategórie')}</span></span>
      <span class="amount">${money(expense.amount)}</span>
    </div>`;
  }).join('');
  $('#emptyState').classList.toggle('hidden', transactions.length > 0);
  $('.table-head').classList.toggle('hidden', transactions.length === 0);
}
function renderRegular() {
  const items = state.regular.filter(item => item.kind === 'payment');
  const monthly = regularMonthlyTotal();
  $('#regularTotal').textContent = money(monthly);
  $('#regularCount').textContent = items.length;
  const upcoming = items.filter(item => item.date && item.date >= localDateISO()).sort((a, b) => a.date.localeCompare(b.date))[0];
  $('#nextReminder').textContent = upcoming ? formatDate(upcoming.date) : '—';
  $('#regularList').innerHTML = items.map(item => `<div class="simple-item">
    <div><strong>${esc(item.name)}</strong><small>${item.kind === 'reminder' ? 'Pripomienka' : item.frequency}${item.date ? ' · ' + formatDate(item.date) : ''}${item.note ? ' · ' + esc(item.note) : ''}</small></div>
    <div class="right-side"><strong>${item.amount ? money(item.amount) : '—'}</strong><small>${item.kind === 'reminder' ? 'Upozornenie – nezapočítava sa' : (item.include ? money(Number(item.amount) / (item.frequency === 'Ročne' ? 12 : item.frequency === 'Štvrťročne' ? 3 : 1)) + ' / mesiac v Celkom' : 'Len evidencia')}</small></div>
  </div>`).join('') || '<p class="hint">Zatiaľ nemáš pridané pravidelné platby ani pripomienky.</p>';
}
function renderReminders() {
  const items = state.regular.filter(item => item.kind === 'reminder').sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  $('#reminderCount').textContent = items.length;
  $('#reminderList').innerHTML = items.map(item => `<div class="simple-item"><div><strong>${esc(item.name)}</strong><small>${item.date ? formatDate(item.date) : 'Bez dátumu'}${item.note ? ' · ' + esc(item.note) : ''}</small></div><div class="right-side"><strong>${item.amount ? money(item.amount) : '—'}</strong><small>Pripomienka – nezapočítava sa do rozpočtu</small></div></div>`).join('') || '<p class="hint">Zatiaľ nemáš žiadne pripomienky ani dôležité termíny.</p>';
}
function renderSavings() {
  $('#savingsList').innerHTML = state.savings.map(saving => `<article class="saving-card"><span>FOND / CIEĽ</span><h3>${esc(saving.name)}</h3><strong>${money(saving.balance)}</strong><span>Plánovaný mesačný vklad: ${money(saving.monthly)}</span></article>`).join('') || '<p class="hint">Zatiaľ nemáš vytvorené fondy.</p>';
}
function renderIncomes() {
  $('#incomeTotalSettings').textContent = money(incomeTotal());
  $('[data-allocation]').forEach(input => { input.value = Number(state.allocations[input.dataset.allocation]) || 0; });
  $('#incomeList').innerHTML = state.incomes.map(income => `<div class="income-row">
    <label>${esc(income.name)}<input type="number" min="0" step="0.01" value="${Number(income.amount) || 0}" data-income-id="${income.id}" aria-label="Mesačný príjem – ${esc(income.name)}"></label>
    <button class="icon-action" type="button" data-delete-income="${income.id}" aria-label="Odstrániť zdroj príjmu">×</button>
  </div>`).join('') || '<p class="hint">Pridaj si zdroje príjmov, aby sa vypočítal celkový mesačný príjem.</p>';
  $('#incomeList').querySelectorAll('[data-income-id]').forEach(input => input.onchange = () => {
    const income = state.incomes.find(item => item.id === input.dataset.incomeId);
    if (income) { income.amount = Number(input.value) || 0; save(); }
  });
  $('#incomeList').querySelectorAll('[data-delete-income]').forEach(button => button.onclick = () => {
    state.incomes = state.incomes.filter(item => item.id !== button.dataset.deleteIncome);
    save();
  });
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}
function showDialog(selector) { $(selector).showModal(); }
function closeDialogs() { $$('dialog').forEach(dialog => dialog.close()); }
function openCategory(id) {
  editingCategoryId = id || null;
  const category = id ? categoryById(id) : null;
  $('#categoryDialogTitle').textContent = category ? 'Upraviť kategóriu' : 'Pridať kategóriu';
  $('#categoryName').value = category?.name || '';
  $('#categoryBudget').value = category?.budget ?? '';
  showDialog('#categoryDialog');
}

$('#addExpenseBtn').onclick = () => {
  $('#expenseDate').value = localDateISO();
  $('#expenseCreditCard').checked = false;
  showDialog('#expenseDialog');
};
$('#emptyAddBtn').onclick = $('#addExpenseBtn').onclick;
$('#addCategoryBtn').onclick = () => openCategory();
$('#addRegularBtn').onclick = () => {
  $('#regularDate').value = '';
  $('#regularKind').value = 'payment';
  $('#regularFrequency').value = 'Mesačne';
  showDialog('#regularDialog');
};
$('#addReminderBtn').onclick = () => showDialog('#reminderDialog');
$('#reminderForm').onsubmit = event => {
  event.preventDefault();
  state.regular.push({ id: uid(), name: $('#reminderName').value.trim(), amount: Number($('#reminderAmount').value) || 0, frequency: 'Jednorazovo', date: $('#reminderDate').value, kind: 'reminder', include: false, note: $('#reminderNote').value.trim() });
  event.target.reset(); closeDialogs(); save();
};
$('#addSavingBtn').onclick = () => showDialog('#savingDialog');
$('#creditCardLimitBtn').onclick = () => {
  const value = prompt('Nastav mesačný limit obratu kreditnej karty (€):', String(state.creditCardLimit));
  if (value === null) return;
  const amount = Number(value.replace(',', '.'));
  if (!Number.isFinite(amount) || amount < 0) { alert('Zadaj platnú nezápornú sumu.'); return; }
  state.creditCardLimit = amount; save();
};
$('[data-allocation]').forEach(input => input.onchange = () => {
  state.allocations[input.dataset.allocation] = Number(input.value) || 0; save();
});
$('#addIncomeBtn').onclick = () => {
  $('#incomeName').value = '';
  $('#incomeAmount').value = '';
  showDialog('#incomeDialog');
};
$$('[data-close]').forEach(button => button.onclick = closeDialogs);

$('#expenseForm').onsubmit = event => {
  event.preventDefault();
  state.expenses.push({
    id: uid(), date: $('#expenseDate').value, description: $('#expenseDescription').value.trim(),
    amount: Number($('#expenseAmount').value), categoryId: $('#expenseCategory').value,
    creditCard: $('#expenseCreditCard').checked
  });
  event.target.reset(); closeDialogs(); save();
};
$('#categoryForm').onsubmit = event => {
  event.preventDefault();
  const category = { name: $('#categoryName').value.trim(), budget: Number($('#categoryBudget').value) || 0 };
  if (editingCategoryId) Object.assign(categoryById(editingCategoryId), category);
  else state.categories.push({ id: uid(), ...category });
  closeDialogs(); save();
};
$('#regularForm').onsubmit = event => {
  event.preventDefault();
  state.regular.push({
    id: uid(), name: $('#regularName').value.trim(), amount: Number($('#regularAmount').value) || 0,
    frequency: $('#regularFrequency').value, date: $('#regularDate').value, kind: $('#regularKind').value,
    include: $('#regularInclude').checked && $('#regularKind').value === 'payment', note: $('#regularNote').value.trim()
  });
  event.target.reset(); closeDialogs(); save();
};
$('#savingForm').onsubmit = event => {
  event.preventDefault();
  state.savings.push({ id: uid(), name: $('#savingName').value.trim(), balance: Number($('#savingBalance').value) || 0, monthly: Number($('#savingMonthly').value) || 0 });
  event.target.reset(); closeDialogs(); save();
};
$('#incomeForm').onsubmit = event => {
  event.preventDefault();
  state.incomes.push({ id: uid(), name: $('#incomeName').value.trim(), amount: Number($('#incomeAmount').value) || 0 });
  event.target.reset(); closeDialogs(); save();
};

$$('[data-scope]').forEach(button => button.onclick = () => {
  $$('[data-scope]').forEach(item => item.classList.toggle('selected', item === button));
  scope = button.dataset.scope; render();
});
function changeMonth(delta) { currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + delta, 1); render(); }
$('#prevMonth').onclick = () => changeMonth(-1);
$('#nextMonth').onclick = () => changeMonth(1);
$('[data-open-page]').forEach(button => button.onclick = () => {
  const page = button.dataset.openPage;
  $('.nav-btn').forEach(item => item.classList.toggle('active', item.dataset.page === page));
  $('.page').forEach(item => item.classList.toggle('active', item.id === page + 'Page'));
});
$('.nav-btn').forEach(button => button.onclick = () => {
  const page = button.dataset.page;
  $$('.nav-btn').forEach(item => item.classList.toggle('active', item === button));
  $$('.page').forEach(item => item.classList.remove('active'));
  $('#' + page + 'Page').classList.add('active');
  $('.main-nav').classList.remove('open');
});
$('#mobileMenu').onclick = () => $('.main-nav').classList.toggle('open');
$('#toggleRegular').onchange = event => {
  localStorage.setItem('expenses-show-regular', event.target.checked);
  $('.nav-btn[data-page="regular"]').classList.toggle('hidden', !event.target.checked);
};
$('#toggleSavings').onchange = event => {
  localStorage.setItem('expenses-show-savings', event.target.checked);
  $('.nav-btn[data-page="savings"]').classList.toggle('hidden', !event.target.checked);
};
$('#resetDemo').onclick = () => {
  if (confirm('Naozaj obnoviť ukážkové dáta? Tvoje zmeny v tomto prototype sa vymažú.')) {
    state = structuredClone(demo); save();
  }
};
render();
