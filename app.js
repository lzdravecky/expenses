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
    { id: 'c2', name: 'Extra', budget: 300 }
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
  allocations: { reserve: 300, investment: 100, savings: 80 },
  creditCardLimit: 250
};

const stored = JSON.parse(localStorage.getItem('expenses-prototype-v1') || 'null');
let state = stored ? {
  ...demo,
  ...stored,
  categories: (stored.categories?.length ? stored.categories : demo.categories).map(({ type, ...category }) => category),
  expenses: (stored.expenses?.length ? stored.expenses : demo.expenses).map(expense => ({ creditCard: false, ...expense })),
  regular: (stored.regular?.length ? stored.regular : demo.regular).map(item => ({ note: '', ...item })),
  savings: (stored.savings?.length ? stored.savings : demo.savings),
  incomes: (stored.incomes?.some(income => Number(income.amount) > 0) ? stored.incomes : demo.incomes),
  allocations: { ...demo.allocations, reserve: 300, investment: 100, savings: 80, ...(stored.allocations || {}) },
  creditCardLimit: Number.isFinite(Number(stored.creditCardLimit)) ? Number(stored.creditCardLimit) : 250,
  creditCardSettled: stored.creditCardSettled || {}
} : { ...structuredClone(demo), creditCardSettled: {} };

let currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let scope = 'life';
let editingCategoryId = null;
let editingRegularId = null;
let editingSavingId = null;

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
function plannedSavingsTotal() { return ['reserve', 'investment', 'savings'].reduce((sum, key) => sum + Number(state.allocations[key] || 0), 0); }
function lifeBudgetTotal() { return state.categories.reduce((sum, category) => sum + Number(category.budget || 0), 0); }
function allocatedTotal() { return lifeBudgetTotal() + regularMonthlyTotal() + plannedSavingsTotal(); }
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
  const planned = scope === 'total' ? plannedSavingsTotal() : 0;
  const budget = scope === 'life' ? lifeBudgetTotal() : incomeTotal();
  const spent = scope === 'life' ? lifeSpent : lifeBudgetTotal() + regular + planned;
  const remaining = budget - spent;
  const percent = budget > 0 ? Math.min(100, spent / budget * 100) : 0;

  $('#budgetMetricLabel').textContent = scope === 'life' ? 'Budget kategórií' : 'Celkový príjem';
  $('#spentMetricLabel').textContent = scope === 'life' ? 'Minuté' : 'Rozdelené';
  $('#budgetTotal').textContent = money(budget);
  $('#spentTotal').textContent = money(spent);
  $('#remainingTotal').textContent = money(remaining);
  $('#remainingTotal').classList.toggle('negative', remaining < 0);
  $('#overallProgress').style.width = percent + '%';
  $('#spentPercent').textContent = `${Math.round(percent)} % ${scope === 'life' ? 'minuté' : 'príjmu použitých'}`;
  $('#budgetCaption').textContent = scope === 'life' ? 'z nastavených budgetov' : 'z celkového príjmu';
  $('#scopeNote').textContent = scope === 'life'
    ? 'Život = tvoje vlastné kategórie a ich mesačné budgety.'
    : 'Celkom = rozdelenie príjmu medzi Život, pravidelné platby, rezervu, investície a sporenie. Zvyšok zostáva na výlety.';

  $('#allocationPanel').classList.toggle('hidden', scope !== 'total');
  $('#categoriesPanel').classList.toggle('hidden', scope === 'total');
  $('#lifeOnlySections').classList.toggle('hidden', scope === 'total');
  const cardTotal = transactions.filter(expense => expense.creditCard).reduce((sum, expense) => sum + Number(expense.amount), 0);
  $('#creditCardLimit').textContent = money(state.creditCardLimit);
  $('#creditCardTotal').textContent = money(cardTotal);
  $('#creditCardCount').textContent = transactions.filter(expense => expense.creditCard).length + ' platieb KK';
  $('#creditCardSettled').checked = Boolean(state.creditCardSettled[monthKey(currentMonth)]);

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
  renderTotalBreakdown();
  $('#toggleRegular').checked = localStorage.getItem('expenses-show-regular') !== 'false';
  $('#toggleSavings').checked = localStorage.getItem('expenses-show-savings') !== 'false';
  $('.nav-btn[data-page="regular"]').classList.toggle('hidden', !$('#toggleRegular').checked);
  $('.nav-btn[data-page="savings"]').classList.toggle('hidden', !$('#toggleSavings').checked);
}
function renderCategories() {
  $('#categoryGrid').innerHTML = state.categories.map(category => {
    const spent = amountForCategory(category);
    const budget = Number(category.budget) || 0;
    const percent = budget ? Math.min(100, spent / budget * 100) : 0;
    return `<article class="category-card category-card-clickable" data-edit-category="${category.id}" tabindex="0" role="button" aria-label="Upraviť kategóriu ${esc(category.name)}">
      <div class="category-top"><div class="category-icon">▣</div><div class="category-name">${esc(category.name)}</div></div>
      <div class="category-values"><div><span>Budget</span><strong>${money(budget)}</strong></div><div><span>Minuté</span><strong>${money(spent)}</strong></div><div><span>Zostáva</span><strong>${money(budget - spent)}</strong></div></div>
      <div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div>
      <div class="category-foot"><span>${Math.round(percent)} % minuté</span><span>${budget ? money(budget - spent) : 'Bez budgetu'}</span></div>
    </article>`;
  }).join('') || '<p class="hint">Zatiaľ nemáš vytvorené kategórie.</p>';
  $$('#categoryGrid [data-edit-category]').forEach(card => {
    card.onclick = () => openCategory(card.dataset.editCategory);
    card.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCategory(card.dataset.editCategory); } };
  });
  const previousCategory = $('#expenseCategory').value;
  $('#expenseCategory').innerHTML = state.categories.map(category => `<option value="${category.id}">${esc(category.name)}</option>`).join('');
  if (state.categories.some(category => category.id === previousCategory)) $('#expenseCategory').value = previousCategory;
  $('#expenseCategory').disabled = state.categories.length === 0;
}
function renderTransactions() {
  const transactions = expensesThisMonth().reverse();
  const showAll = $('#showAllTransactions').dataset.expanded === 'true';
  const visibleTransactions = showAll ? transactions : transactions.slice(0, 7);
  $('#transactionCount').textContent = `${transactions.length} záznamov`;
  $('#showAllTransactions').classList.toggle('hidden', transactions.length <= 7);
  $('#showAllTransactions').textContent = showAll ? 'Menej' : 'Viac';
  $('#transactionList').innerHTML = visibleTransactions.map(expense => {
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
  $('#regularList').innerHTML = items.map(item => `<button type="button" class="simple-item simple-item-button" data-edit-regular="${item.id}"><div><strong>${esc(item.name)}</strong><small>${item.frequency}${item.date ? ' · ' + formatDate(item.date) : ''}${item.note ? ' · ' + esc(item.note) : ''}</small></div><div class="right-side"><strong>${item.amount ? money(item.amount) : '—'}</strong><small>${item.include ? money(Number(item.amount) / (item.frequency === 'Ročne' ? 12 : item.frequency === 'Štvrťročne' ? 3 : 1)) + ' / mesiac v Celkom' : 'Len evidencia'}</small></div></button>`).join('') || '<p class="hint">Zatiaľ nemáš pridané pravidelné platby.</p>';
  $$('#regularList [data-edit-regular]').forEach(button => button.onclick = () => openRegular(button.dataset.editRegular));
}
function renderReminders() {
  const items = state.regular.filter(item => item.kind === 'reminder').sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  $('#reminderCount').textContent = items.length;
  $('#reminderList').innerHTML = items.map(item => `<button type="button" class="simple-item simple-item-button" data-edit-reminder="${item.id}"><div><strong>${esc(item.name)}</strong><small>${item.date ? formatDate(item.date) : 'Bez dátumu'}${item.note ? ' · ' + esc(item.note) : ''}</small></div><div class="right-side"><strong>${item.amount ? money(item.amount) : '—'}</strong><small>Pripomienka – nezapočítava sa do rozpočtu</small></div></button>`).join('') || '<p class="hint">Zatiaľ nemáš žiadne pripomienky ani dôležité termíny.</p>';
  $$('#reminderList [data-edit-reminder]').forEach(button => button.onclick = () => openReminder(button.dataset.editReminder));
}
function savingTotal(saving) { return Number(saving.balance || 0) + (saving.contributions || []).reduce((sum, item) => sum + Number(item.amount || 0), 0); }
function renderSavings() {
  $('#savingsList').className = 'simple-list';
  $('#savingsList').innerHTML = state.savings.map(saving => `<button type="button" class="simple-item simple-item-button" data-edit-saving="${saving.id}"><div><strong>${esc(saving.name)}</strong><small>Počiatočná suma: ${money(saving.balance)} · Referenčný vklad: ${money(saving.monthly)}</small></div><div class="right-side"><strong>${money(savingTotal(saving))}</strong><small>Aktuálny stav · upraviť / pridať vklad</small></div></button>`).join('') || '<p class="hint">Zatiaľ nemáš vytvorené fondy.</p>';
  $$('#savingsList [data-edit-saving]').forEach(button => button.onclick = () => openSaving(button.dataset.editSaving));
}
function renderTotalBreakdown() {
  const groups = [
    { label: 'Život', amount: lifeBudgetTotal(), detail: state.categories.length + ' kategórií', page: 'expenses', icon: '▣' },
    { label: 'Pravidelné platby', amount: regularMonthlyTotal(), detail: state.regular.filter(item => item.kind === 'payment' && item.include).length + ' platieb', page: 'regular', icon: '◷' },
    { label: 'Rezerva', amount: Number(state.allocations.reserve || 0), detail: 'Rozpis v Príjmy a budgety', page: 'income', icon: '◈' },
    { label: 'Investície', amount: Number(state.allocations.investment || 0), detail: 'Rozpis v Príjmy a budgety', page: 'income', icon: '↗' },
    { label: 'Sporenie', amount: Number(state.allocations.savings || 0), detail: state.savings.length + ' fondov', page: 'income', icon: '◇' },
    { label: 'Zostatok na výlety', amount: travelAvailable(), detail: 'Voľné peniaze po rozdelení príjmu', page: 'income', icon: '✈' }
  ];
  $('#totalBreakdown').innerHTML = groups.map(group => `<button type="button" class="total-breakdown-item" data-total-page="${group.page}"><span class="total-breakdown-icon">${group.icon}</span><span class="total-breakdown-copy"><strong>${group.label}</strong><small>${group.detail}</small></span><strong class="total-breakdown-amount">${money(group.amount)}</strong><span class="total-breakdown-arrow">›</span></button>`).join('');
  $$('#totalBreakdown [data-total-page]').forEach(button => button.onclick = () => openPage(button.dataset.totalPage));
}
function openPage(page) {
  $$('.nav-btn').forEach(item => item.classList.toggle('active', item.dataset.page === page));
  $$('.page').forEach(item => item.classList.toggle('active', item.id === page + 'Page'));
  $('.main-nav').classList.remove('open');
  if (page === 'expenses') {
    scope = 'life';
    $$('[data-scope]').forEach(item => item.classList.toggle('selected', item.dataset.scope === 'life'));
    render();
  }
}
function renderIncomes() {
  $('#incomeTotalSettings').textContent = money(incomeTotal());
  $('#budgetTravelPreview').textContent = money(travelAvailable());
  $('#budgetLifePreview').textContent = money(lifeBudgetTotal());
  $('#budgetRegularPreview').textContent = money(regularMonthlyTotal());
  $$('[data-allocation]').forEach(input => { input.value = Number(state.allocations[input.dataset.allocation]) || 0; });
  $('#incomeList').innerHTML = state.incomes.map(income => `<div class="income-row">
    <label>${esc(income.name)}<input type="number" min="0" step="0.01" value="${Number(income.amount) || 0}" data-income-id="${income.id}" aria-label="Mesačný príjem – ${esc(income.name)}"></label>
    <button class="icon-action" type="button" data-delete-income="${income.id}" aria-label="Odstrániť zdroj príjmu">×</button>
  </div>`).join('') || '<p class="hint">Pridaj si zdroje príjmov, aby sa vypočítal celkový mesačný príjem.</p>';
  $$('#incomeList').querySelectorAll('[data-income-id]').forEach(input => input.onchange = () => {
    const income = state.incomes.find(item => item.id === input.dataset.incomeId);
    if (income) { income.amount = Number(input.value) || 0; save(); }
  });
  $$('#incomeList').querySelectorAll('[data-delete-income]').forEach(button => button.onclick = () => {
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
  $('#deleteCategoryBtn').classList.toggle('hidden', !category);
  showDialog('#categoryDialog');
}

$('#addExpenseBtn').onclick = () => {
  renderCategories();
  $('#expenseDate').value = localDateISO();
  $('#expenseCreditCard').checked = false;
  if (!state.categories.length) { alert('Najprv vytvor kategóriu v časti Kategórie a budgety.'); return; }
  showDialog('#expenseDialog');
};
$('#emptyAddBtn').onclick = $('#addExpenseBtn').onclick;
$('#addCategoryBtn').onclick = () => openCategory();
function openRegular(id) {
  editingRegularId = id || null; const item = id ? state.regular.find(row => row.id === id && row.kind === 'payment') : null;
  $('#regularDialogTitle').textContent = item ? 'Upraviť platbu' : 'Pridať platbu';
  $('#regularName').value = item?.name || ''; $('#regularAmount').value = item?.amount ?? ''; $('#regularFrequency').value = item?.frequency || 'Mesačne'; $('#regularDate').value = item?.date || ''; $('#regularNote').value = item?.note || ''; $('#regularInclude').checked = item ? Boolean(item.include) : true;
  $('#deleteRegularBtn').classList.toggle('hidden', !item); showDialog('#regularDialog');
}
function openReminder(id) {
  editingRegularId = id || null; const item = id ? state.regular.find(row => row.id === id && row.kind === 'reminder') : null;
  $('#reminderDialogTitle').textContent = item ? 'Upraviť termín' : 'Pridať pripomienku';
  $('#reminderName').value = item?.name || ''; $('#reminderAmount').value = item?.amount ?? ''; $('#reminderDate').value = item?.date || ''; $('#reminderNote').value = item?.note || '';
  $('#deleteReminderBtn').classList.toggle('hidden', !item); showDialog('#reminderDialog');
}
function openSaving(id) {
  editingSavingId = id || null; const item = id ? state.savings.find(row => row.id === id) : null;
  $('#savingDialogTitle').textContent = item ? 'Upraviť sporenie' : 'Pridať sporenie alebo investíciu';
  $('#savingName').value = item?.name || ''; $('#savingBalance').value = item?.balance ?? 0; $('#savingMonthly').value = item?.monthly ?? 0;
  $('#savingCurrentTotal').textContent = item ? money(savingTotal(item)) : money(0); $('#savingContributionMonth').value = monthKey(currentMonth);
  $('#savingContributionAmount').value = item ? ((item.contributions || []).find(entry => entry.month === monthKey(currentMonth))?.amount ?? '') : '';
  $('#savingContributionFields').classList.toggle('hidden', !item); $('#deleteSavingBtn').classList.toggle('hidden', !item); showDialog('#savingDialog');
}
$('#addRegularBtn').onclick = () => openRegular();
$('#addReminderBtn').onclick = () => openReminder();
$('#reminderForm').onsubmit = event => {
  event.preventDefault(); const item = { name: $('#reminderName').value.trim(), amount: Number($('#reminderAmount').value) || 0, frequency: 'Jednorazovo', date: $('#reminderDate').value, kind: 'reminder', include: false, note: $('#reminderNote').value.trim() };
  if (editingRegularId) Object.assign(state.regular.find(row => row.id === editingRegularId), item); else state.regular.push({ id: uid(), ...item });
  editingRegularId = null; event.target.reset(); closeDialogs(); save();
};
$('#addSavingBtn').onclick = () => openSaving();
$('#creditCardSettled').onchange = event => { state.creditCardSettled[monthKey(currentMonth)] = event.target.checked; save(); };
$('#creditCardLimitBtn').onclick = () => {
  $('#creditCardLimitInput').value = state.creditCardLimit;
  showDialog('#creditCardLimitDialog');
};
$('#creditCardSettled').onchange = event => { state.creditCardSettled[monthKey(currentMonth)] = event.target.checked; save(); };
$('#creditCardLimitForm').onsubmit = event => {
  event.preventDefault();
  const amount = Number($('#creditCardLimitInput').value);
  if (!Number.isFinite(amount) || amount < 0) return;
  state.creditCardLimit = amount; closeDialogs(); save();
};
$$('[data-allocation]').forEach(input => input.onchange = () => {
  state.allocations[input.dataset.allocation] = Number(input.value) || 0; save();
});
$$('.nav-btn').forEach(button => button.onclick = () => openPage(button.dataset.page));
$$('[data-open-page]').forEach(button => button.onclick = () => openPage(button.dataset.openPage));
$('#deleteRegularBtn').onclick = () => { if (!editingRegularId || !confirm('Naozaj odstrániť túto platbu?')) return; state.regular = state.regular.filter(row => row.id !== editingRegularId); editingRegularId = null; closeDialogs(); save(); };
$('#deleteReminderBtn').onclick = () => { if (!editingRegularId || !confirm('Naozaj odstrániť tento termín?')) return; state.regular = state.regular.filter(row => row.id !== editingRegularId); editingRegularId = null; closeDialogs(); save(); };
$('#deleteSavingBtn').onclick = () => { if (!editingSavingId || !confirm('Naozaj odstrániť toto sporenie?')) return; state.savings = state.savings.filter(row => row.id !== editingSavingId); editingSavingId = null; closeDialogs(); save(); };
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
$('#deleteCategoryBtn').onclick = () => {
  if (!editingCategoryId || !confirm('Naozaj odstrániť túto kategóriu? Výdavky zostanú zachované bez kategórie.')) return;
  state.categories = state.categories.filter(category => category.id !== editingCategoryId);
  editingCategoryId = null; closeDialogs(); save();
};
$('#categoryForm').onsubmit = event => {
  event.preventDefault();
  const category = { name: $('#categoryName').value.trim(), budget: Number($('#categoryBudget').value) || 0 };
  if (editingCategoryId) Object.assign(categoryById(editingCategoryId), category);
  else state.categories.push({ id: uid(), ...category });
  editingCategoryId = null; event.target.reset(); closeDialogs(); save();
};
$('#regularForm').onsubmit = event => {
  event.preventDefault(); const item = { name: $('#regularName').value.trim(), amount: Number($('#regularAmount').value) || 0, frequency: $('#regularFrequency').value, date: $('#regularDate').value, kind: 'payment', include: $('#regularInclude').checked, note: $('#regularNote').value.trim() };
  if (editingRegularId) Object.assign(state.regular.find(row => row.id === editingRegularId), item); else state.regular.push({ id: uid(), ...item });
  editingRegularId = null; event.target.reset(); closeDialogs(); save();
};
$('#savingForm').onsubmit = event => {
  event.preventDefault(); const item = { name: $('#savingName').value.trim(), balance: Number($('#savingBalance').value) || 0, monthly: Number($('#savingMonthly').value) || 0 };
  if (editingSavingId) { const saving = state.savings.find(row => row.id === editingSavingId); Object.assign(saving, item); saving.contributions ||= []; const month = $('#savingContributionMonth').value; if (month) { const amount = Number($('#savingContributionAmount').value) || 0; const old = saving.contributions.find(entry => entry.month === month); if (old) old.amount = amount; else if (amount > 0) saving.contributions.push({ month, amount }); saving.contributions = saving.contributions.filter(entry => entry.amount > 0); } }
  else state.savings.push({ id: uid(), ...item, contributions: [] });
  editingSavingId = null; event.target.reset(); closeDialogs(); save();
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
$$('[data-open-page]').forEach(button => button.onclick = () => {
  const page = button.dataset.openPage;
  $$('.nav-btn').forEach(item => item.classList.toggle('active', item.dataset.page === page));
  $$('.page').forEach(item => item.classList.toggle('active', item.id === page + 'Page'));
});
/* Navigation is handled by openPage above. */
$('#mobileMenu').onclick = () => $('.main-nav').classList.toggle('open');
$('#showAllTransactions').onclick = () => {
  $('#showAllTransactions').dataset.expanded = $('#showAllTransactions').dataset.expanded !== 'true' ? 'true' : 'false';
  renderTransactions();
};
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
