import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { diffById } from './sync-core.mjs';
import { nextPaymentDate as calculateNextPaymentDate } from './payment-schedule.mjs';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const money = (value) => new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(Number(value) || 0);
const today = new Date();
const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const monthName = (date) => new Intl.DateTimeFormat('sk-SK', { month: 'long', year: 'numeric' }).format(date);
const uid = () => crypto.randomUUID();
let pushNotificationsEnabled = false;
let pushNotificationStatusLoaded = false;
const localDateISO = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const addDaysToISO = (isoDate, days) => {
  if (!isoDate) return '';
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return '';
  const date = new Date(Date.UTC(year, month - 1, day + Number(days || 0)));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
};

// Appearance preference is local to this device and does not affect household data.
const THEME_STORAGE_KEY = 'expenses-theme';
function applyTheme(choice = localStorage.getItem(THEME_STORAGE_KEY) || 'light') {
  const selectedTheme = choice === 'system' ? 'light' : choice;
  if (selectedTheme !== choice) localStorage.setItem(THEME_STORAGE_KEY, selectedTheme);
  document.documentElement.dataset.theme = selectedTheme;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = selectedTheme === 'dark' ? '#0b0f14' : selectedTheme === 'dark-green' ? '#101713' : '#f6f8f5';
  const selector = $('#themeSelect');
  if (selector && selector.value !== selectedTheme) selector.value = selectedTheme;
  const label = $('#themePickerLabel');
  if (label) label.textContent = selectedTheme === 'dark-green' ? 'Dark Green' : selectedTheme === 'dark' ? 'Dark' : 'Svetlý';
  $$('#themePickerMenu [data-theme-choice]').forEach(option => {
    option.setAttribute('aria-selected', String(option.dataset.themeChoice === selectedTheme));
  });
}
applyTheme();


// ============================================================
// EXPENSES_SUPABASE_AUTH
// Authentication only. Application data remains local until
// the database integration step is implemented.
// ============================================================

const supabaseUrl = 'https://lwbozxgrfkrcnhqntlba.supabase.co';
const supabasePublishableKey = 'sb_publishable_v2F3yIKrWct-9Vw7rVx93A_4BslK1jM';
const supabase = createClient(supabaseUrl, supabasePublishableKey);


const invitationTokenFromUrl = new URLSearchParams(window.location.search).get('invite');
let pendingInvitationToken = invitationTokenFromUrl || localStorage.getItem('expenses-pending-invitation') || '';

function clearInvitationToken() {
  pendingInvitationToken = '';
  localStorage.removeItem('expenses-pending-invitation');
  const url = new URL(window.location.href);
  url.searchParams.delete('invite');
  window.history.replaceState({}, '', url);
}

async function acceptPendingInvitation() {
  if (!pendingInvitationToken) return false;
  const { data, error } = await supabase.rpc('accept_household_invite', { p_token: pendingInvitationToken });
  if (error) throw error;
  householdId = data;
  clearInvitationToken();
  return true;
}

$('#createInviteBtn').addEventListener('click', async () => {
  const button = $('#createInviteBtn');
  const message = $('#inviteMessage');
  button.disabled = true;
  message.textContent = 'Vytváram pozvánku…';
  message.classList.remove('error');
  try {
    const { data, error } = await supabase.rpc('create_household_invite');
    if (error) throw error;
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('invite', data);
    $('#inviteUrl').value = url.toString();
    $('#inviteResult').classList.remove('hidden');
    message.textContent = 'Odkaz je pripravený. Platí 7 dní a možno ho použiť iba raz.';
  } catch (error) {
    message.textContent = error.message || 'Pozvánku sa nepodarilo vytvoriť.';
    message.classList.add('error');
  } finally {
    button.disabled = false;
  }
});

$('#copyInviteBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#inviteUrl').value);
    $('#inviteMessage').textContent = 'Pozývací odkaz bol skopírovaný.';
  } catch {
    $('#inviteUrl').focus();
    $('#inviteUrl').select();
    $('#inviteMessage').textContent = 'Odkaz označ a skopíruj.';
  }
});

let authMode = 'login';
let passwordRecoveryInProgress = false;
let activeSessionId = null;
let initializingSessionId = null;
let householdId = null;
let currentHouseholdRole = null;
let currentUser = null;
let householdMemberCount = 1;
const householdMemberEmails = new Map();
let databaseSyncQueue = Promise.resolve();
let databaseReady = false;
let lastSyncedState = null;
let householdRealtimeChannel = null;
let realtimeReloadTimer = null;
let pendingNotificationDeepLink = null;

navigator.serviceWorker?.addEventListener('message', event => {
  if (event.data?.type !== 'EXPENSES_OPEN_NOTIFICATION' || typeof event.data.url !== 'string') return;
  pendingNotificationDeepLink = event.data.url;
  const opened = processNotificationDeepLink(pendingNotificationDeepLink);
  // Acknowledge only after the target detail was actually opened. If data is
  // not ready or the target cannot be found, let the service worker navigate
  // to the deep link so the app can retry after a full initialization.
  event.ports?.[0]?.postMessage({ accepted: opened === true });
});

function showAppLoading(message = 'Načítavam tvoju domácnosť') {
  $('#appLoadingTitle').textContent = message;
  $('#appLoadingMessage').textContent = '';
  $('#appLoadingRetry').classList.add('hidden');
  $('#appLoadingRetry').hidden = true;
  $('#appLoadingRetry').style.display = 'none';
  $('#appLoadingScreen').classList.remove('hidden');
  $('.app-shell').classList.add('hidden');
  $('#authScreen').classList.add('hidden');
}
function showAppLoadingError(error) {
  $('#appLoadingTitle').textContent = 'Nepodarilo sa načítať domácnosť';
  $('#appLoadingMessage').textContent = error?.message || 'Skontroluj pripojenie a skús to znova.';
  $('#appLoadingRetry').classList.remove('hidden');
  $('#appLoadingRetry').hidden = false;
  $('#appLoadingRetry').style.display = '';
  $('#appLoadingScreen').classList.remove('hidden');
  $('.app-shell').classList.add('hidden');
  $('#authScreen').classList.add('hidden');
}
$('#appLoadingRetry').addEventListener('click', async () => {
  $('#appLoadingRetry').classList.add('hidden');
  $('#appLoadingRetry').hidden = true;
  $('#appLoadingRetry').style.display = 'none';
  showAppLoading();
  const { data, error } = await supabase.auth.getSession();
  if (error) { showAppLoadingError(error); return; }
  if (data.session) showAuthenticatedUser(data.session);
  else {
    $('#appLoadingScreen').classList.add('hidden');
    showAuthenticatedUser(null);
  }
});

function setAuthMessage(message, isError = false) {
  const element = $('#authMessage');
  element.textContent = message;
  element.classList.toggle('error', isError);
}

function showAuthenticatedUser(session) {
  if (passwordRecoveryInProgress) return;
  if (!session) {
    $('#appLoadingScreen').classList.add('hidden');
    $('.app-shell').classList.add('hidden');
    activeSessionId = null;
    initializingSessionId = null;
    householdId = null;
    currentHouseholdRole = null;
    currentUser = null;
    householdMemberCount = 1;
    householdMemberEmails.clear();
    databaseReady = false;
    passwordRecoveryInProgress = false;
    authMode = 'login';
    $('#authScreen').classList.remove('hidden');
    $('#authTitle').textContent = 'Prihlásenie';
    $('#authDescription').textContent = 'Prihlás sa do svojho účtu a maj výdavky svojej domácnosti pod kontrolou.';
    $('#authForm').classList.remove('hidden');
    $('#recoveryForm').classList.add('hidden');
    $('#authToggle').classList.remove('hidden');
    $('#forgotPasswordBtn').classList.remove('hidden');
    $('#authPassword').disabled = false;
    $('#authPassword').required = true;
    $('#accountControls').classList.remove('visible');
    $('#accountEmail').textContent = '';
    setAuthMessage('');
    updateAuthMode();
    return;
  }
  if (activeSessionId === session.user.id && (databaseReady || initializingSessionId === session.user.id)) return;
  showAppLoading();
  activeSessionId = session.user.id;
  initializingSessionId = session.user.id;
  $('#authScreen').classList.add('hidden');
  $('#authForm').classList.add('hidden');
  $('#authToggle').classList.add('hidden');
  $('#forgotPasswordBtn').classList.add('hidden');
  $('#accountControls').classList.remove('visible');
  void initializeAuthenticatedApp(session);
}

function showRecoveryForm() {
  passwordRecoveryInProgress = true;
  $('#appLoadingScreen').classList.add('hidden');
  $('.app-shell').classList.add('hidden');
  $('#authScreen').classList.remove('hidden');
  $('#authForm').classList.add('hidden');
  $('#authToggle').classList.add('hidden');
  $('#forgotPasswordBtn').classList.add('hidden');
  $('#recoveryForm').classList.remove('hidden');
  $('#authTitle').textContent = 'Nové heslo';
  $('#authDescription').textContent = 'Zadaj nové heslo pre svoj účet.';
  $('#recoveryPassword').value = '';
  setAuthMessage('');
}

function updateAuthMode() {
  const registering = authMode === 'register';
  const forgot = authMode === 'forgot';
  $('#authForm label[for="authPassword"]').classList.toggle('hidden', forgot);
  $('#authTitle').textContent = registering ? 'Vytvorenie účtu' : forgot ? 'Obnova hesla' : 'Prihlásenie';
  $('#authDescription').textContent = registering
    ? 'Zaregistruj sa e-mailom a heslom do Expenses.'
    : forgot
      ? 'Zadaj e-mailovú adresu a pošleme ti odkaz na obnovu hesla.'
      : 'Prihlás sa do svojho účtu a maj výdavky svojej domácnosti pod kontrolou.';
  $('#authSubmit').textContent = registering ? 'Vytvoriť účet' : forgot ? 'Odoslať odkaz' : 'Prihlásiť sa';
  $('#authPassword').autocomplete = registering ? 'new-password' : 'current-password';
  $('#authPassword').required = !forgot;
  $('#authPassword').disabled = forgot;
  $('#authToggle').classList.toggle('hidden', forgot);
  $('#forgotPasswordBtn').classList.toggle('hidden', registering || forgot);
  $('#authBackToLoginBtn').classList.toggle('hidden', !forgot);
  $('#authToggle').textContent = registering
    ? 'Už máš účet? Prihlás sa'
    : 'Nemáš účet? Zaregistruj sa';
  setAuthMessage('');
}

$('#authToggle').addEventListener('click', () => {
  authMode = authMode === 'login' ? 'register' : 'login';
  updateAuthMode();
});

$('#forgotPasswordBtn').addEventListener('click', () => {
  authMode = 'forgot';
  updateAuthMode();
});

$('#authBackToLoginBtn').addEventListener('click', () => {
  authMode = 'login';
  updateAuthMode();
});

$('#authForm').addEventListener('submit', async event => {
  event.preventDefault();
  const email = $('#authEmail').value.trim();
  const password = $('#authPassword').value;
  const submit = $('#authSubmit');
  submit.disabled = true;
  setAuthMessage(authMode === 'register' ? 'Vytváram účet…' : authMode === 'forgot' ? 'Odosielam odkaz…' : 'Prihlasujem…');

  try {
    if (authMode === 'register') {
      const redirectTo = window.location.href;
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: redirectTo }
      });
      if (error) throw error;
      if (data.session) {
        setAuthMessage('Účet bol vytvorený a si prihlásený.');
      } else {
        setAuthMessage('Účet bol vytvorený. Skontroluj e-mail a potvrď registráciu.');
      }
    } else if (authMode === 'forgot') {
      const redirectTo = window.location.origin + window.location.pathname;
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
      setAuthMessage('Ak účet s týmto e-mailom existuje, bol odoslaný odkaz na obnovu hesla.');
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      setAuthMessage('Prihlásenie úspešné.');
    }
  } catch (error) {
    setAuthMessage(error.message || 'Prihlásenie sa nepodarilo.', true);
  } finally {
    submit.disabled = false;
  }
});

$('#recoveryForm').addEventListener('submit', async event => {
  event.preventDefault();
  const password = $('#recoveryPassword').value;
  const submit = $('#recoverySubmit');
  submit.disabled = true;
  setAuthMessage('Aktualizujem heslo…');
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    passwordRecoveryInProgress = false;
    $('#recoveryForm').classList.add('hidden');
    $('#authForm').classList.remove('hidden');
    $('#authToggle').classList.remove('hidden');
    authMode = 'login';
    updateAuthMode();
    showAuthenticatedUser((await supabase.auth.getSession()).data.session);
    setAuthMessage('Heslo bolo úspešne zmenené.');
  } catch (error) {
    setAuthMessage(error.message || 'Heslo sa nepodarilo zmeniť.', true);
  } finally {
    submit.disabled = false;
  }
});

$('#changePasswordForm').addEventListener('submit', async event => {
  event.preventDefault();
  const currentPassword = $('#settingsCurrentPassword').value;
  const newPassword = $('#settingsNewPassword').value;
  const submit = $('#changePasswordSubmit');
  submit.disabled = true;
  $('#changePasswordMessage').textContent = 'Overujem pôvodné heslo…';
  $('#changePasswordMessage').classList.remove('error');
  try {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user?.email) throw new Error('Nepodarilo sa zistiť e-mail prihláseného účtu.');
    const { error: verifyError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: currentPassword
    });
    if (verifyError) throw new Error('Pôvodné heslo nie je správne.');
    $('#changePasswordMessage').textContent = 'Mením heslo…';
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    $('#settingsCurrentPassword').value = '';
    $('#settingsNewPassword').value = '';
    $('#changePasswordMessage').textContent = 'Heslo bolo úspešne zmenené.';
    $('#passwordFields').classList.add('hidden');
    $('#togglePasswordFields').setAttribute('aria-expanded', 'false');
    $('#togglePasswordFields').textContent = 'Zmeniť heslo';
  } catch (error) {
    $('#changePasswordMessage').textContent = error.message || 'Heslo sa nepodarilo zmeniť.';
    $('#changePasswordMessage').classList.add('error');
  } finally {
    submit.disabled = false;
  }
});

$('#deleteAccountBtn').addEventListener('click', async () => {
  if (!confirm('Naozaj chceš natrvalo odstrániť svoj účet? Ak si jediný člen domácnosti, odstránia sa aj všetky jej údaje. Ak sú v domácnosti ďalší členovia, vlastníctvo prejde na najdlhšie pripojeného člena a spoločné údaje zostanú zachované. Túto akciu nie je možné vrátiť späť.')) return;
  const password = prompt('Na potvrdenie zadaj svoje aktuálne heslo:');
  if (!password) return;
  const button = $('#deleteAccountBtn');
  button.disabled = true;
  $('#deleteAccountMessage').textContent = 'Overujem heslo a bezpečne spracúvam domácnosť…';
  $('#deleteAccountMessage').classList.remove('error');
  try {
    await databaseSyncQueue;
    const { error: verifyError } = await supabase.auth.signInWithPassword({ email: currentUser.email, password });
    if (verifyError) throw new Error('Zadané heslo nie je správne.');
    $('#deleteAccountMessage').textContent = 'Odstraňujem účet a bezpečne spracúvam domácnosť…';
    const { error } = await supabase.functions.invoke('delete-account', { body: {} });
    if (error) throw error;
    await supabase.auth.signOut();
    window.location.reload();
  } catch (error) {
    $('#deleteAccountMessage').textContent = error.message || 'Účet sa nepodarilo odstrániť.';
    $('#deleteAccountMessage').classList.add('error');
    button.disabled = false;
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  const button = $('#logoutBtn');
  button.disabled = true;
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    showAuthenticatedUser(null);
  } catch (error) {
    setAuthMessage(error.message || 'Odhlásenie sa nepodarilo.', true);
  } finally {
    button.disabled = false;
  }
});

let authEventVersion = 0;

supabase.auth.onAuthStateChange((event, session) => {
  const eventVersion = ++authEventVersion;
  // Supabase auth callbacks must not start another Supabase Auth request
  // synchronously; defer UI/session handling until the callback has returned.
  queueMicrotask(() => {
    if (eventVersion !== authEventVersion || passwordRecoveryInProgress) return;
    if (event === 'PASSWORD_RECOVERY') {
      showRecoveryForm();
      return;
    }
    showAuthenticatedUser(session);
  });
});

supabase.auth.getSession().then(({ data, error }) => {
  if (error) {
    showAppLoadingError(error);
    return;
  }
  if (!passwordRecoveryInProgress && authEventVersion === 0) showAuthenticatedUser(data.session);
});

// Jednorazové odstránenie pôvodných demo dát.
if (localStorage.getItem('expenses-clean-start-v2') !== 'done') {
  localStorage.removeItem('expenses-prototype-v1');
  localStorage.setItem('expenses-clean-start-v2', 'done');
}
const emptyState = {
  categories: [],
  expenses: [],
  regular: [],
  savings: [],
  incomes: [],
  incomeMonths: {},
  allocations: { reserve: 0, investment: 0, savings: 0, items: [] },
  creditCardLimit: 250,
  creditCardSettled: {},
  paymentEvents: [],
  selectedSavingIds: null
};
let state = structuredClone(emptyState);

async function upsertRows(table, rows, previousRows = []) {
  const { upserts } = diffById(previousRows, rows);
  if (!upserts.length) return;
  const { data: existing, error: readError } = await supabase.from(table).select('id,created_by').eq('household_id', householdId);
  if (readError) throw readError;
  const creators = new Map((existing || []).map(row => [row.id, row.created_by]));
  const prepared = upserts.map(row => ({ ...row, household_id: householdId, created_by: creators.get(row.id) || currentUser.id }));
  const { error } = await supabase.from(table).upsert(prepared, { onConflict: 'id' });
  if (error) throw error;
}

async function deleteMissingRows(table, rows, previousRows = []) {
  const { deletes } = diffById(previousRows, rows);
  if (!deletes.length) return;
  const { error } = await supabase.from(table).delete().eq('household_id', householdId).in('id', deletes);
  if (error) throw error;
}

function databaseRowsFromState(source) {
  return {
    categories: source.categories.map(row => ({ id: row.id, name: row.name, budget: Number(row.budget) || 0, icon: row.icon || '▣' })),
    expenses: source.expenses.map(row => ({ id: row.id, date: row.date || null, description: row.description || '', amount: Number(row.amount) || 0, category_id: source.categories.some(category => category.id === row.categoryId) ? row.categoryId : null, credit_card: Boolean(row.creditCard) })),
    regular_items: source.regular.map(row => ({ id: row.id, name: row.name, amount: Number(row.amount) || 0, frequency: row.frequency || 'Mesačne', date: row.date || null, kind: row.kind, include: Boolean(row.include), note: row.note || '', notify: Boolean(row.notify), notify_date: row.notifyDate || null, notify_time: row.notifyTime || '09:00', notify_days_before: Number(row.notifyDaysBefore) || 0, notify_repeat: Boolean(row.notifyRepeat) })),
    savings: source.savings.map(row => ({ id: row.id, name: row.name, balance: Number(row.balance) || 0, monthly: Number(row.monthly) || 0 })),
    saving_contributions: source.savings.flatMap(saving => (saving.contributions || []).map(row => ({ id: row.id, saving_id: saving.id, month: row.month + '-01', amount: Number(row.amount) || 0, entry_type: row.type || 'contribution', created_at: row.createdAt || undefined, note: row.note || '', related_saving_id: row.relatedSavingId || null }))),
    allocations: (source.allocations.items || []).map(row => ({ id: row.id, name: row.name, amount: Number(row.amount) || 0 }))
  };
}

async function persistStateToDatabase() {
  if (!databaseReady || !householdId || !currentUser) return;
  const snapshot = structuredClone(state);
  const currentRows = databaseRowsFromState(snapshot);
  const previousRows = databaseRowsFromState(lastSyncedState || emptyState);
  const tables = ['categories', 'expenses', 'regular_items', 'savings', 'saving_contributions', 'allocations'];
  for (const table of tables) await upsertRows(table, currentRows[table], previousRows[table]);
  for (const table of tables) await deleteMissingRows(table, currentRows[table], previousRows[table]);

  const activeIncomeMonth = monthKey(currentMonth);
  const incomeEntry = snapshot.incomeMonths?.[activeIncomeMonth];
  if (incomeEntry) {
    const { error: incomeMonthError } = await supabase.from('income_months').upsert({
      household_id: householdId,
      month: activeIncomeMonth + '-01',
      items: incomeEntry.items || [],
      confirmed: Boolean(incomeEntry.confirmed),
      created_by: currentUser.id
    }, { onConflict: 'household_id,month' });
    if (incomeMonthError) throw incomeMonthError;
  }

  const selectedSavingsChanged = Array.isArray(snapshot.selectedSavingIds)
    && JSON.stringify(snapshot.selectedSavingIds) !== JSON.stringify(lastSyncedState?.selectedSavingIds ?? null);
  if (!lastSyncedState || Number(lastSyncedState.creditCardLimit) !== Number(snapshot.creditCardLimit) || selectedSavingsChanged) {
    const { data: settings, error: settingsReadError } = await supabase.from('household_settings').select('created_by,credit_card_limit,selected_saving_ids').eq('household_id', householdId).maybeSingle();
    if (settingsReadError) throw settingsReadError;
    const { error: settingsError } = await supabase.from('household_settings').upsert({ household_id: householdId, credit_card_limit: Number(snapshot.creditCardLimit) || 0, selected_saving_ids: snapshot.selectedSavingIds ?? settings?.selected_saving_ids ?? null, created_by: settings?.created_by || currentUser.id }, { onConflict: 'household_id' });
    if (settingsError) throw settingsError;
  }

  const previousMonths = lastSyncedState?.creditCardSettled || {};
  const currentMonths = snapshot.creditCardSettled || {};
  const changedMonths = Object.keys(currentMonths).filter(month => previousMonths[month] !== currentMonths[month]);
  const removedMonths = Object.keys(previousMonths).filter(month => !(month in currentMonths));
  if (changedMonths.length || removedMonths.length) {
    const { data: oldMonths, error: monthReadError } = await supabase.from('credit_card_monthly').select('id,month,created_by').eq('household_id', householdId);
    if (monthReadError) throw monthReadError;
    const existingMonths = new Map((oldMonths || []).map(row => [row.month.slice(0, 7), row]));
    const monthlyRows = changedMonths.map(month => ({ id: existingMonths.get(month)?.id || uid(), household_id: householdId, month: month + '-01', settled: Boolean(currentMonths[month]), created_by: existingMonths.get(month)?.created_by || currentUser.id }));
    if (monthlyRows.length) { const { error } = await supabase.from('credit_card_monthly').upsert(monthlyRows, { onConflict: 'id' }); if (error) throw error; }
    const removeIds = removedMonths.map(month => existingMonths.get(month)?.id).filter(Boolean);
    if (removeIds.length) { const { error } = await supabase.from('credit_card_monthly').delete().eq('household_id', householdId).in('id', removeIds); if (error) throw error; }
  }
  lastSyncedState = snapshot;
}
async function reloadHouseholdFromDatabase() {
  if (!databaseReady || !householdId || !currentUser) return;
  const names = ['categories', 'expenses', 'regular_items', 'savings', 'saving_contributions', 'allocations', 'regular_payment_events'];
  const results = await Promise.all(names.map(name => {
    let query = supabase.from(name).select('*').eq('household_id', householdId);
    if (['categories', 'incomes', 'allocations'].includes(name)) query = query.order('created_at', { ascending: true });
    return query;
  }));
  for (const result of results) if (result.error) throw result.error;
  const data = Object.fromEntries(names.map((name, index) => [name, results[index].data || []]));
  const [{ data: settings, error: settingsError }, { data: months, error: monthsError }, { data: incomeMonths, error: incomeMonthsError }] = await Promise.all([
    supabase.from('household_settings').select('credit_card_limit,selected_saving_ids').eq('household_id', householdId).maybeSingle(),
    supabase.from('credit_card_monthly').select('month,settled').eq('household_id', householdId),
    supabase.from('income_months').select('month,items,confirmed').eq('household_id', householdId)
  ]);
  if (settingsError) throw settingsError;
  if (monthsError) throw monthsError;
  if (incomeMonthsError) throw incomeMonthsError;
  state = {
    ...structuredClone(emptyState),
    categories: data.categories.map(row => ({ id: row.id, name: row.name, budget: Number(row.budget), icon: row.icon || '▣' })),
    expenses: data.expenses.map(row => ({ id: row.id, date: row.date, createdAt: row.created_at, createdBy: row.created_by, description: row.description, amount: Number(row.amount), categoryId: row.category_id, creditCard: row.credit_card })),
    regular: data.regular_items.map(row => ({ id: row.id, name: row.name, amount: Number(row.amount), frequency: row.frequency, date: row.date, kind: row.kind, include: row.include, note: row.note, notify: row.notify, notifyDate: row.notify_date, notifyTime: row.notify_time || '09:00', notifyDaysBefore: Number(row.notify_days_before) || 0, notifyRepeat: Boolean(row.notify_repeat) })),
    paymentEvents: data.regular_payment_events.map(row => ({ id: row.id, regularItemId: row.regular_item_id, dueDate: row.due_date, snoozedUntil: row.snoozed_until, snoozeCount: Number(row.snooze_count || 0), paidAt: row.paid_at, paidBy: row.paid_by, paidAmount: (row.paid_amount ?? row.paidAmount ?? row.amount) == null ? null : Number(row.paid_amount ?? row.paidAmount ?? row.amount) })),
    savings: data.savings.map(row => ({ id: row.id, name: row.name, balance: Number(row.balance), monthly: Number(row.monthly), contributions: data.saving_contributions.filter(item => item.saving_id === row.id).map(item => ({ id: item.id, month: item.month.slice(0, 7), amount: Number(item.amount), type: item.entry_type || 'contribution', createdAt: item.created_at || null, note: item.note || '', relatedSavingId: item.related_saving_id || null })) })),
    incomes: [],
    incomeMonths: Object.fromEntries((incomeMonths || []).map(row => [row.month.slice(0, 7), { items: Array.isArray(row.items) ? row.items : [], confirmed: Boolean(row.confirmed) }])),
    allocations: { ...emptyState.allocations, items: data.allocations.map(row => ({ id: row.id, name: row.name, amount: Number(row.amount) })) },
    creditCardLimit: Number(settings?.credit_card_limit ?? 250),
    selectedSavingIds: Array.isArray(settings?.selected_saving_ids) ? settings.selected_saving_ids : null,
    creditCardSettled: Object.fromEntries((months || []).map(row => [row.month.slice(0, 7), Boolean(row.settled)]))
  };
  lastSyncedState = structuredClone(state);
  render();
}

function subscribeToHouseholdChanges() {
  if (!householdId) return;
  if (householdRealtimeChannel) supabase.removeChannel(householdRealtimeChannel);
  householdRealtimeChannel = supabase.channel('household-sync-' + householdId);
  const tables = ['categories','expenses','regular_items','regular_payment_events','savings','saving_contributions','allocations','household_settings','credit_card_monthly','income_months'];
  for (const table of tables) {
    householdRealtimeChannel.on('postgres_changes', { event: '*', schema: 'public', table, filter: 'household_id=eq.' + householdId }, () => {
      clearTimeout(realtimeReloadTimer);
      realtimeReloadTimer = setTimeout(() => {
        databaseSyncQueue.then(reloadHouseholdFromDatabase).catch(error => console.error('Expenses realtime refresh failed:', error));
      }, 350);
    });
  }
  householdRealtimeChannel.subscribe();
}

let pendingOwnerTransferId = null;

async function renderHouseholdOwnerNotice() {
  const { data, error } = await supabase.from('household_owner_transfers')
    .select('id').eq('new_owner_id', currentUser.id).is('acknowledged_at', null)
    .order('transferred_at', { ascending: false }).limit(1);
  if (error) throw error;
  pendingOwnerTransferId = data?.[0]?.id || null;
  $('#householdOwnerNotice').classList.toggle('hidden', !pendingOwnerTransferId);
}

$('#acknowledgeOwnerTransferBtn').addEventListener('click', async () => {
  if (!pendingOwnerTransferId || !currentUser) return;
  const button = $('#acknowledgeOwnerTransferBtn');
  button.disabled = true;
  try {
    const { error } = await supabase.from('household_owner_transfers')
      .update({ acknowledged_at: new Date().toISOString() })
      .eq('id', pendingOwnerTransferId).eq('new_owner_id', currentUser.id);
    if (error) throw error;
    pendingOwnerTransferId = null;
    $('#householdOwnerNotice').classList.add('hidden');
  } catch (error) {
    console.error('Household owner notice acknowledgement failed:', error);
  } finally {
    button.disabled = false;
  }
});

async function renderHouseholdMembers() {
  const section = $('#householdMembersSection');
  if (!section) return;
  section.classList.toggle('hidden', currentHouseholdRole !== 'owner');
  if (currentHouseholdRole !== 'owner') return;
  const list = $('#householdMembers');
  list.innerHTML = '<p class="hint">Načítavam členov domácnosti…</p>';
  try {
    const { data, error } = await supabase.rpc('list_household_members');
    if (error) throw error;
    const members = data || [];
    list.innerHTML = members.length
      ? members.map(member => '<div class="household-member-row"><div><strong>' + esc(member.email || 'Používateľ') + '</strong><small>Pripojený člen domácnosti</small></div><button type="button" class="danger-btn" data-remove-household-member data-user-id="' + member.user_id + '">Odobrať</button></div>').join('')
      : '<p class="hint">Zatiaľ nie je pripojený žiadny člen.</p>';
    $('#householdMembersMessage').textContent = '';
    $('#householdMembersMessage').classList.remove('error');
  } catch (error) {
    list.innerHTML = '';
    $('#householdMembersMessage').textContent = error.message || 'Členov domácnosti sa nepodarilo načítať.';
    $('#householdMembersMessage').classList.add('error');
  }
}

$('#householdMembers').addEventListener('click', async event => {
  const button = event.target.closest('[data-remove-household-member]');
  if (!button) return;
  const userId = button.dataset.userId;
  if (!userId || !confirm('Naozaj odobrať tohto člena z domácnosti? Jeho účet zostane zachovaný a spoločné finančné údaje sa nevymažú.')) return;
  button.disabled = true;
  $('#householdMembersMessage').textContent = 'Odoberám člena…';
  $('#householdMembersMessage').classList.remove('error');
  try {
    const { error } = await supabase.rpc('remove_household_member', { p_user_id: userId });
    if (error) throw error;
    $('#householdMembersMessage').textContent = 'Člen bol odobratý z domácnosti. Spoločné údaje zostali zachované.';
    await renderHouseholdMembers();
    await renderHouseholdOwnerNotice();
  } catch (error) {
    button.disabled = false;
    $('#householdMembersMessage').textContent = error.message || 'Člena sa nepodarilo odobrať.';
    $('#householdMembersMessage').classList.add('error');
  }
});
async function initializeAuthenticatedApp(session) {
  if (activeSessionId !== session.user.id) return;
  try {
    // A cached browser session can outlive a user deleted from Supabase Auth.
    // Validate it against the Auth server before creating any household rows.
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData?.user || authData.user.id !== session.user.id) {
      await supabase.auth.signOut();
      activeSessionId = null;
      initializingSessionId = null;
      currentUser = null;
      householdId = null;
      databaseReady = false;
      $('#authTitle').textContent = 'Účet už neexistuje';
      $('#authDescription').textContent = 'Tento účet bol odstránený zo Supabase. Zaregistruj sa znova a vytvoríme tvoju domácnosť.';
      $('#authForm').classList.remove('hidden');
      $('#authToggle').classList.remove('hidden');
      $('#forgotPasswordBtn').classList.add('hidden');
      authMode = 'register';
      updateAuthMode();
      $('#authTitle').textContent = 'Účet už neexistuje';
      $('#authDescription').textContent = 'Tento účet bol odstránený zo Supabase. Zaregistruj sa znova a vytvoríme tvoju domácnosť.';
      return;
    }
    currentUser = authData.user;
    if (pendingInvitationToken) await acceptPendingInvitation();
    const { data: memberships, error: membershipError } = await supabase.from('household_members').select('household_id,role').eq('user_id', currentUser.id).limit(1);
    if (membershipError) throw membershipError;
    if (memberships && memberships.length) {
      householdId = memberships[0].household_id;
      currentHouseholdRole = memberships[0].role;
    } else {
      const { data, error } = await supabase.rpc('create_household', { p_name: 'Domácnosť' });
      if (error) throw error;
      householdId = data;
      currentHouseholdRole = 'owner';
      const { error: settingsError } = await supabase.from('household_settings').insert({ household_id: householdId, credit_card_limit: 250, created_by: currentUser.id });
      if (settingsError) throw settingsError;
    }
    const { data: householdMembers, error: householdMembersError } = await supabase.rpc('list_household_member_identities');
    if (householdMembersError) throw householdMembersError;
    householdMemberEmails.clear();
    (householdMembers || []).forEach(member => householdMemberEmails.set(member.user_id, member.email || 'Používateľ'));
    if (currentUser?.id && !householdMemberEmails.has(currentUser.id)) householdMemberEmails.set(currentUser.id, currentUser.email || 'Používateľ');
    householdMemberCount = householdMembers?.length || 1;
    const names = ['categories', 'expenses', 'regular_items', 'savings', 'saving_contributions', 'allocations', 'regular_payment_events'];
    const results = await Promise.all(names.map(name => {
      let query = supabase.from(name).select('*').eq('household_id', householdId);
      if (['categories', 'allocations'].includes(name)) {
        query = query.order('created_at', { ascending: true });
      }
      return query;
    }));
    for (const result of results) if (result.error) throw result.error;
    const data = Object.fromEntries(names.map((name, index) => [name, results[index].data || []]));
    const { data: settings, error: settingsError } = await supabase.from('household_settings').select('credit_card_limit,selected_saving_ids').eq('household_id', householdId).maybeSingle();
    if (settingsError) throw settingsError;
    const [{ data: months, error: monthsError }, { data: incomeMonths, error: incomeMonthsError }] = await Promise.all([
      supabase.from('credit_card_monthly').select('month,settled').eq('household_id', householdId),
      supabase.from('income_months').select('month,items,confirmed').eq('household_id', householdId)
    ]);
    if (monthsError) throw monthsError;
    if (incomeMonthsError) throw incomeMonthsError;
    state = {
      ...structuredClone(emptyState),
      categories: data.categories.map(row => ({ id: row.id, name: row.name, budget: Number(row.budget), icon: row.icon || '▣' })),
      expenses: data.expenses.map(row => ({ id: row.id, date: row.date, createdAt: row.created_at, createdBy: row.created_by, description: row.description, amount: Number(row.amount), categoryId: row.category_id, creditCard: row.credit_card })),
      regular: data.regular_items.map(row => ({ id: row.id, name: row.name, amount: Number(row.amount), frequency: row.frequency, date: row.date, kind: row.kind, include: row.include, note: row.note, notify: row.notify, notifyDate: row.notify_date, notifyTime: row.notify_time || '09:00', notifyDaysBefore: Number(row.notify_days_before) || 0 })),
      paymentEvents: data.regular_payment_events.map(row => ({ id: row.id, regularItemId: row.regular_item_id, dueDate: row.due_date, snoozedUntil: row.snoozed_until, snoozeCount: Number(row.snooze_count || 0), paidAt: row.paid_at, paidBy: row.paid_by, paidAmount: row.paid_amount == null ? null : Number(row.paid_amount) })),
      savings: data.savings.map(row => ({ id: row.id, name: row.name, balance: Number(row.balance), monthly: Number(row.monthly), contributions: data.saving_contributions.filter(item => item.saving_id === row.id).map(item => ({ id: item.id, month: item.month.slice(0, 7), amount: Number(item.amount), type: item.entry_type || 'contribution', createdAt: item.created_at || null, note: item.note || '', relatedSavingId: item.related_saving_id || null })) })),
      incomes: [],
      incomeMonths: Object.fromEntries((incomeMonths || []).map(row => [row.month.slice(0, 7), { items: Array.isArray(row.items) ? row.items : [], confirmed: Boolean(row.confirmed) }])),
      allocations: { ...emptyState.allocations, items: data.allocations.map(row => ({ id: row.id, name: row.name, amount: Number(row.amount) })) },
      creditCardLimit: Number(settings?.credit_card_limit ?? 250),
      selectedSavingIds: Array.isArray(settings?.selected_saving_ids) ? settings.selected_saving_ids : null,
      creditCardSettled: Object.fromEntries((months || []).map(row => [row.month.slice(0, 7), Boolean(row.settled)]))
    };
    databaseReady = true;
    lastSyncedState = structuredClone(state);
    if (state.selectedSavingIds === null) {
      const legacySelectedIds = selectedSavingIds().filter(id => state.savings.some(saving => saving.id === id));
      if (legacySelectedIds.length) {
        state.selectedSavingIds = legacySelectedIds;
        lastSyncedState.selectedSavingIds = null;
        databaseSyncQueue = databaseSyncQueue.then(persistStateToDatabase).catch(error => console.error('Legacy savings selection sync failed:', error));
      }
    }
    initializingSessionId = null;
    try {
      subscribeToHouseholdChanges();
    } catch (realtimeError) {
      console.error('Expenses realtime subscription failed:', realtimeError);
    }
    render();
    $('#authScreen').classList.add('hidden');
    $('#accountControls').classList.add('visible');
    $('#accountEmail').textContent = currentUser.email || '';
    await renderHouseholdMembers();
    await refreshPushNotificationUI();
    $('#appLoadingScreen').classList.add('hidden');
    $('.app-shell').classList.remove('hidden');
    processNotificationDeepLink(pendingNotificationDeepLink || window.location.href);
  } catch (error) {
    initializingSessionId = null;
    console.error('Expenses database initialization failed:', error);
    showAppLoadingError(error);
  }
}

let currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let scope = 'life';
let editingExpenseId = null;
let editingCategoryId = null;
let selectedCategoryIcon = 'wallet';
const CATEGORY_ICONS = [
  ['wallet', 'M3 7h18v13H3z M3 7l2-4h14l2 4 M16 13h5'],
  ['cart', 'M3 4h2l2.2 11h11.5L21 8H6 M9 19a1 1 0 1 0 0 .01 M18 19a1 1 0 1 0 0 .01'],
  ['home', 'm3 10 9-7 9 7 M5 9v11h14V9 M9 20v-7h6v7'],
  ['car', 'M5 17h14l1-6-2-5H6l-2 5 1 6 M4 11h16 M7 17v2 M17 17v2 M7 14h.01 M17 14h.01'],
  ['utensils', 'M7 3v7 M4 3v4a3 3 0 0 0 6 0V3 M7 10v11 M16 3v18 M16 3c3 2 3 6 0 8'],
  ['heart', 'M20.8 8.6c0 5-8.8 11-8.8 11s-8.8-6-8.8-11a4.8 4.8 0 0 1 8.8-2.5 4.8 4.8 0 0 1 8.8 2.5Z'],
  ['school', 'M3 9 12 4l9 5-9 5-9-5 M6 11v5c4 3 8 3 12 0v-5 M21 9v6'],
  ['plane', 'm3 12 18-8-6 17-3-7-9-2 M12 14l5-5'],
  ['gift', 'M3 9h18v12H3z M2 6h20v3H2z M12 6v15 M12 6H8a2 2 0 1 1 2-2c0 1 2 2 2 2Zm0 0h4a2 2 0 1 0-2-2c0 1-2 2-2 2Z'],
  ['paw', 'M7 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M17 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M4 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M20 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M8 20c0-3 2-5 4-5s4 2 4 5'],
  ['laptop', 'M5 4h14v11H5z M2 19h20l-2 2H4z'],
  ['bulb', 'M9 18h6 M10 21h4 M8 14a7 7 0 1 1 8 0c-1 1-1 2-1 4h-6c0-2 0-3-1-4Z'],
  ['bag', 'M4 8h16l-1 13H5L4 8 M9 8V6a3 3 0 0 1 6 0v2'],
  ['dumbbell', 'M3 9v6 M6 7v10 M18 7v10 M21 9v6 M6 12h12'],
  ['gamepad', 'M7 8h10a4 4 0 0 1 4 4l1 5a2 2 0 0 1-3 2l-3-3H8l-3 3a2 2 0 0 1-3-2l1-5a4 4 0 0 1 4-4 M8 11v4 M6 13h4 M16 12h.01 M18 14h.01'],
  ['leaf', 'M20 4C10 4 4 8 4 15a5 5 0 0 0 5 5c7 0 11-6 11-16Z M4 20c3-5 7-8 12-10']
];
const categoryIconMarkup = icon => {
  const definition = CATEGORY_ICONS.find(([name]) => name === icon) || CATEGORY_ICONS[0];
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${definition[1]}"/></svg>`;
};
let editingRegularId = null;
let editingSavingId = null;
let editingIncomeId = null;

function save() {
  render();
  if (!databaseReady) return;
  databaseSyncQueue = databaseSyncQueue.then(persistStateToDatabase).catch(error => {
    console.error('Expenses database save failed:', error);
    alert('Zmenu sa nepodarilo uložiť do databázy. Skontroluj pripojenie a obnov stránku.\n\n' + (error.message || 'Neznáma chyba'));
  });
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
function activeIncomeEntry() {
  const key = monthKey(currentMonth);
  if (!state.incomeMonths) state.incomeMonths = {};
  if (!state.incomeMonths[key]) {
    const previousKeys = Object.keys(state.incomeMonths).filter(candidate => candidate < key && state.incomeMonths[candidate]?.confirmed).sort();
    const previous = previousKeys.length ? state.incomeMonths[previousKeys[previousKeys.length - 1]] : null;
    state.incomeMonths[key] = { items: (previous?.items || []).map(item => ({ ...item, id: uid() })), confirmed: false };
  }
  return state.incomeMonths[key];
}
function incomeTotal() {
  const entry = activeIncomeEntry();
  return entry.confirmed ? entry.items.reduce((sum, income) => sum + Number(income.amount || 0), 0) : 0;
}
function savingsMonthlyTotal() { return state.savings.reduce((sum, saving) => sum + Number(saving.monthly || 0), 0); }
function plannedSavingsTotal() { return (state.allocations.items || []).reduce((sum, item) => sum + Number(item.amount || 0), 0); }
function lifeBudgetTotal() { return state.categories.reduce((sum, category) => sum + Number(category.budget || 0), 0); }
function allocatedTotal() { return lifeBudgetTotal() + regularMonthlyTotal() + plannedSavingsTotal(); }
function travelAvailable() { return incomeTotal() - allocatedTotal(); }
function formatDate(date) {
  if (!date) return 'Bez dátumu';
  const [year, month, day] = date.split('-');
  return year && month && day ? `${day}.${month}.${year}` : date;
}
function setDateInput(input, iso) { input.dataset.isoDate = iso || ''; input.value = iso ? formatDate(iso) : ''; }
function getDateInput(input) { return input.dataset.isoDate || ''; }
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

  $('#scopeNote').textContent = scope === 'life'
    ? 'Život = tvoje vlastné kategórie a ich mesačné budgety.'
    : 'Celkom = rozdelenie príjmu medzi Život, pravidelné platby a tvoje vlastné sporiace ciele. Zvyšok zostáva na výlety.';

  $('#allocationPanel').classList.toggle('hidden', scope !== 'total');
  $('#categoriesPanel').classList.toggle('hidden', scope === 'total');
  $('#lifeOnlySections').classList.toggle('hidden', scope === 'total');
  const cardTotal = transactions.filter(expense => expense.creditCard).reduce((sum, expense) => sum + Number(expense.amount), 0);
  $('#creditCardLimit').textContent = money(state.creditCardLimit);
  $('#creditCardTotal').textContent = money(cardTotal);
  $('#creditCardCount').textContent = transactions.filter(expense => expense.creditCard).length + ' platieb KK';
  $('#creditCardSettled').checked = Boolean(state.creditCardSettled[monthKey(currentMonth)]);

  const lifeBudget = categories.reduce((sum, category) => sum + Number(category.budget || 0), 0);
  $('#expensesPage').classList.toggle('total-scope', scope === 'total');
  $('#lifeInsights').classList.toggle('hidden', scope === 'total');
  renderLifeInsights();
  renderCategories();
  renderTransactions();
  renderRegular();
  renderReminders();
  renderSavings();
  renderIncomes();
  renderTotalBreakdown();
  $('#toggleRegular').checked = localStorage.getItem('expenses-show-regular') !== 'false';
  $('#toggleSavings').checked = localStorage.getItem('expenses-show-savings') !== 'false';
  $('#toggleReminders').checked = localStorage.getItem('expenses-show-reminders') !== 'false';
  const creditCardEnabled = localStorage.getItem('expenses-show-credit-card') !== 'false';
  $('#toggleCreditCard').checked = creditCardEnabled;
  $('#toggleForecast').checked = localStorage.getItem('expenses-show-forecast') !== 'false';
  $('#toggleComparison').checked = localStorage.getItem('expenses-show-comparison') !== 'false';
  $('#openForecastInsight').classList.toggle('hidden', !$('#toggleForecast').checked);
  $('#openComparisonInsight').classList.toggle('hidden', !$('#toggleComparison').checked);
  $('#lifeInsights').classList.toggle('hidden', scope === 'total' || (!$('#toggleForecast').checked && !$('#toggleComparison').checked));
  $('#creditCardSummary').classList.toggle('hidden', !creditCardEnabled);
  $('#creditCardExpenseOption').classList.toggle('hidden', !creditCardEnabled);
  $('.nav-btn[data-page="regular"]').classList.toggle('hidden', !$('#toggleRegular').checked);
  $('.nav-btn[data-page="savings"]').classList.toggle('hidden', !$('#toggleSavings').checked);
  $('.nav-btn[data-page="reminders"]').classList.toggle('hidden', !$('#toggleReminders').checked);
}

function expensesForMonth(key) {
  return state.expenses.filter(expense => expense.date?.slice(0, 7) === key);
}
function monthParts(key) {
  const [year, month] = key.split('-').map(Number);
  return { year, month, date: new Date(year, month - 1, 1), days: new Date(year, month, 0).getDate() };
}
function monthLabelFromKey(key) {
  return monthName(monthParts(key).date).replace(/^./, letter => letter.toLocaleUpperCase('sk-SK'));
}
function monthOffsetKey(key, offset) {
  const { year, month } = monthParts(key);
  return monthKey(new Date(year, month - 1 + offset, 1));
}
function expenseTotalForMonth(key) {
  return expensesForMonth(key).reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
}
function forecastForMonth(key) {
  const { year, month, days } = monthParts(key);
  const spent = expenseTotalForMonth(key);
  const isCurrent = key === monthKey(today);
  const isFuture = new Date(year, month - 1, 1) > new Date(today.getFullYear(), today.getMonth(), 1);
  const elapsedDays = isFuture ? 0 : isCurrent ? today.getDate() : days;
  const forecast = elapsedDays > 0 ? (isCurrent ? spent / elapsedDays * days : spent) : 0;
  const remainingBudget = lifeBudgetTotal() - spent;
  const daysLeft = isCurrent ? Math.max(0, days - elapsedDays) : 0;
  return {
    spent, forecast, remaining: lifeBudgetTotal() - forecast,
    dailyLimit: daysLeft > 0 ? remainingBudget / daysLeft : null,
    elapsedDays, days, daysLeft, isCurrent, isFuture
  };
}
function comparisonData(keyA, keyB) {
  const expensesA = expensesForMonth(keyA);
  const expensesB = expensesForMonth(keyB);
  const totalA = expensesA.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const totalB = expensesB.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const categoryRows = state.categories.map(category => {
    const amountA = expensesA.filter(expense => expense.categoryId === category.id)
      .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
    const amountB = expensesB.filter(expense => expense.categoryId === category.id)
      .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
    return { name: category.name, amountA, amountB, total: amountA + amountB };
  }).filter(row => row.total > 0).sort((a, b) => b.total - a.total);
  return { totalA, totalB, change: totalB > 0 ? (totalA - totalB) / totalB * 100 : null, categoryRows, hasDataA: expensesA.length > 0, hasDataB: expensesB.length > 0 };
}
function changeLabel(change) {
  if (change == null) return 'Bez porovnania';
  const rounded = Math.round(Math.abs(change));
  return change < 0 ? `▼ −${rounded} %` : change > 0 ? `▲ +${rounded} %` : '0 %';
}
function renderLifeInsights() {
  const keyA = monthKey(currentMonth);
  const keyB = monthOffsetKey(keyA, -1);
  const forecast = forecastForMonth(keyA);
  const comparison = comparisonData(keyA, keyB);
  $('#forecastPreviewAmount').textContent = money(forecast.forecast);
  const isOverBudget = forecast.remaining < 0;
  $('#forecastPreviewStatus').textContent = isOverBudget ? '⚠ Nad limitom' : '✓ V limite';
  $('#forecastPreviewStatus').classList.toggle('over-budget', isOverBudget);
  $('#forecastPreviewAmount').classList.toggle('negative', isOverBudget);
  $('#forecastPreviewBudget').textContent = money(lifeBudgetTotal());
  $('#forecastPreviewRemaining').textContent = money(forecast.remaining);
  $('#forecastPreviewRemaining').classList.toggle('negative', forecast.remaining < 0);
  const forecastBudget = lifeBudgetTotal();
  const forecastPercent = forecastBudget > 0 ? forecast.forecast / forecastBudget * 100 : 0;
  $('#forecastPreviewPercent').textContent = forecastBudget > 0 ? Math.round(forecastPercent) + ' %' : '—';
  $('#forecastPreviewProgress').style.width = Math.min(100, Math.max(0, forecastPercent)) + '%';
  $('#forecastPreviewProgress').classList.toggle('over-budget', forecastPercent > 100);
  $('#forecastPreviewPercent').classList.toggle('negative', forecastPercent > 100);
  $('#comparisonPreviewLabel').textContent = 'Minulý mesiac ' + money(comparison.totalB) + '  ·  Tento mesiac ' + money(comparison.totalA);
  $('#comparisonPreviewChange').textContent = comparison.change == null
    ? '—'
    : comparison.change < 0 ? '−' + Math.round(Math.abs(comparison.change)) + ' %'
      : comparison.change > 0 ? '+' + Math.round(comparison.change) + ' %' : '0 %';
  $('#comparisonPreviewMessage').textContent = comparison.change == null
    ? 'Zatiaľ nie sú dostupné údaje na porovnanie.'
    : comparison.change < 0 ? 'Míňate menej ako minulý mesiac.' : comparison.change > 0 ? 'Výdavky sú vyššie ako minulý mesiac.' : 'Výdavky sú rovnaké ako minulý mesiac.';
}
function buildForecastChart(key, forecast) {
  const expenses = expensesForMonth(key);
  const daily = Array(forecast.days + 1).fill(0);
  expenses.forEach(expense => {
    const day = Number(expense.date?.slice(8, 10));
    if (day > 0 && day <= forecast.days) daily[day] += Number(expense.amount || 0);
  });
  const cumulative = [];
  let running = 0;
  for (let day = 0; day <= forecast.days; day++) {
    running += daily[day];
    cumulative.push(running);
  }
  const lastActualDay = Math.max(1, forecast.elapsedDays || forecast.days);
  const actualMax = Math.max(...cumulative.slice(0, lastActualDay + 1), 1);
  const maxValue = Math.max(forecast.forecast, actualMax, lifeBudgetTotal(), 1) * 1.08;
  const x = day => 34 + (day / forecast.days) * 540;
  const y = value => 170 - (value / maxValue) * 140;
  const actualPoints = cumulative.slice(1, lastActualDay + 1).map((value, index) => `${x(index + 1).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const actualStart = `34,${y(0).toFixed(1)}`;
  const forecastPath = forecast.isCurrent && forecast.elapsedDays > 0
    ? `${x(forecast.elapsedDays).toFixed(1)},${y(forecast.spent).toFixed(1)} ${x(forecast.days).toFixed(1)},${y(forecast.forecast).toFixed(1)}`
    : '';
  const tick = maxValue / 4;
  return `<svg viewBox="0 0 600 205" role="img" aria-label="Graf skutočných výdavkov a prognózy">
    <g class="forecast-grid">${[0,1,2,3,4].map(n => { const val=tick*(4-n); const yy=y(val); return `<line x1="34" y1="${yy}" x2="574" y2="${yy}"></line><text x="27" y="${yy+4}" text-anchor="end">${Math.round(val)} €</text>`; }).join('')}</g>
    <polyline class="forecast-actual-line" points="${actualStart} ${actualPoints}"></polyline>
    ${forecastPath ? `<polyline class="forecast-projection-line" points="${forecastPath}"></polyline>` : ''}
    <text class="forecast-axis-label" x="34" y="196">1.</text><text class="forecast-axis-label" x="304" y="196" text-anchor="middle">15.</text><text class="forecast-axis-label" x="574" y="196" text-anchor="end">${forecast.days}.</text>
    <circle class="forecast-current-dot" cx="${x(lastActualDay)}" cy="${y(cumulative[lastActualDay])}" r="4"></circle>
    <text class="forecast-end-label" x="574" y="${Math.max(14,y(forecast.forecast)-9)}" text-anchor="end">${Math.round(forecast.forecast)} €</text>
  </svg>`;
}
function renderForecastDetail() {
  const key = monthKey(currentMonth);
  const forecast = forecastForMonth(key);
  $('#forecastDetailTotal').textContent = money(forecast.forecast);
  $('#forecastDetailRemaining').textContent = money(forecast.remaining);
  $('#forecastDetailRemaining').classList.toggle('negative', forecast.remaining < 0);
  $('#forecastDetailDaily').textContent = forecast.dailyLimit == null ? '—' : money(forecast.dailyLimit);
  $('#forecastChartPeriod').textContent = monthLabelFromKey(key);
  $('#forecastChart').innerHTML = buildForecastChart(key, forecast);
  $('#forecastExplanation').textContent = forecast.isFuture
    ? 'Pre toto obdobie zatiaľ nie sú dostupné výdavky.'
    : forecast.isCurrent
      ? 'Prognóza vychádza z priemerného denného čerpania od začiatku mesiaca. Skutočné výdavky sa priebežne aktualizujú.'
      : 'Ukončené obdobie – zobrazuje sa skutočná suma výdavkov, nie odhad.';
}
function renderComparisonDetail() {
  const keyA = comparisonMonthSelection.A;
  const keyB = comparisonMonthSelection.B;
  if (!keyA || !keyB) return;
  const result = comparisonData(keyA, keyB);
  renderMonthPicker('comparisonMonthA');
  renderMonthPicker('comparisonMonthB');

  $('#comparisonNameA').textContent = monthLabelFromKey(keyA);
  $('#comparisonNameB').textContent = monthLabelFromKey(keyB);
  $('#comparisonTotalA').textContent = money(result.totalA);
  $('#comparisonTotalB').textContent = money(result.totalB);
  $('#comparisonTotalChange').textContent = result.change == null
    ? 'Nie sú dostupné údaje na porovnanie'
    : (result.change < 0 ? '−' : result.change > 0 ? '+' : '') + Math.round(Math.abs(result.change)) + ' % oproti ' + monthLabelFromKey(keyB);
  $('#comparisonTotalChange').classList.toggle('positive', result.change != null && result.change <= 0);
  const max = Math.max(...result.categoryRows.flatMap(row => [row.amountA, row.amountB]), 1);
  $('#comparisonCategoryRows').innerHTML = !result.hasDataA || !result.hasDataB
    ? '<p class="hint">V zvolených obdobiach zatiaľ nie sú dostupné údaje na porovnanie.</p>'
    : result.categoryRows.length
    ? result.categoryRows.map(row => {
      const change = row.amountB > 0 ? (row.amountA - row.amountB) / row.amountB * 100 : null;
      return `<div class="comparison-category-row">
        <strong>${esc(row.name)}</strong>
        <div class="comparison-bars"><span style="width:${row.amountA / max * 100}%"></span><span style="width:${row.amountB / max * 100}%"></span></div>
        <div class="comparison-category-values"><b>${money(row.amountA)}</b><small>${money(row.amountB)}</small></div>
        <span class="comparison-category-change ${change != null && change <= 0 ? 'positive' : 'negative'}">${change == null ? '—' : (change < 0 ? '−' : change > 0 ? '+' : '') + Math.round(Math.abs(change)) + ' %'}</span>
      </div>`;
    }).join('')
    : '<p class="hint">V zvolených obdobiach zatiaľ nie sú výdavky v kategóriách.</p>';
}
function openForecastDetail() {
  renderForecastDetail();
  showDialog('#forecastDetailDialog');
}
const comparisonMonthSelection = { A: monthKey(currentMonth), B: monthOffsetKey(monthKey(currentMonth), -1) };
const comparisonMonthPickerYears = { comparisonMonthA: 2026, comparisonMonthB: 2026 };
const comparisonMonthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Máj', 'Jún', 'Júl', 'Aug', 'Sep', 'Okt', 'Nov', 'Dec'];
function renderMonthPicker(id) {
  const key = comparisonMonthSelection[id.endsWith('A') ? 'A' : 'B'];
  const [year, month] = key.split('-').map(Number);
  $(`#${id}Label`).textContent = monthName(new Date(year, month - 1, 1)).replace(/^./, letter => letter.toLocaleUpperCase('sk-SK'));
  $(`#${id}Year`).textContent = comparisonMonthPickerYears[id];
  $(`#${id}Months`).innerHTML = comparisonMonthNames.map((name, index) =>
    `<button type="button" class="month-picker-option ${year === comparisonMonthPickerYears[id] && month === index + 1 ? 'active' : ''}" data-month-index="${index + 1}">${name}</button>`
  ).join('');
}
function openComparisonMonthPicker(id) {
  const panel = $(`#${id}Panel`);
  const willOpen = panel.classList.contains('hidden');
  document.querySelectorAll('.month-picker-panel').forEach(item => item.classList.add('hidden'));
  document.querySelectorAll('.month-picker-trigger').forEach(item => item.setAttribute('aria-expanded', 'false'));
  if (willOpen) {
    panel.classList.remove('hidden');
    $(`#${id}Trigger`).setAttribute('aria-expanded', 'true');
    const key = comparisonMonthSelection[id.endsWith('A') ? 'A' : 'B'];
    comparisonMonthPickerYears[id] = Number(key.slice(0, 4));
    renderMonthPicker(id);
  }
}
function selectComparisonMonth(id, month) {
  const year = comparisonMonthPickerYears[id];
  comparisonMonthSelection[id.endsWith('A') ? 'A' : 'B'] = `${year}-${String(month).padStart(2, '0')}`;
  $(`#${id}Panel`).classList.add('hidden');
  $(`#${id}Trigger`).setAttribute('aria-expanded', 'false');
  renderComparisonDetail();
}
['comparisonMonthA', 'comparisonMonthB'].forEach(id => {
  $(`#${id}Trigger`).addEventListener('click', () => openComparisonMonthPicker(id));
  $(`#${id}Panel`).addEventListener('click', event => {
    const step = event.target.closest('[data-year-step]');
    if (step) {
      comparisonMonthPickerYears[id] += Number(step.dataset.yearStep);
      renderMonthPicker(id);
      return;
    }
    const month = event.target.closest('[data-month-index]');
    if (month) selectComparisonMonth(id, Number(month.dataset.monthIndex));
  });
});
document.addEventListener('click', event => {
  if (event.target.closest('.app-month-picker')) return;
  document.querySelectorAll('.month-picker-panel').forEach(item => item.classList.add('hidden'));
  document.querySelectorAll('.month-picker-trigger').forEach(item => item.setAttribute('aria-expanded', 'false'));
});
function openComparisonDetail() {
  const keyA = monthKey(currentMonth);
  comparisonMonthSelection.A = keyA;
  comparisonMonthSelection.B = monthOffsetKey(keyA, -1);
  renderComparisonDetail();
  showDialog('#comparisonDetailDialog');
}
$('#openForecastInsight').addEventListener('click', () => { renderLifeInsights(); showDialog('#forecastSummaryDialog'); });
$('#openComparisonInsight').addEventListener('click', () => { renderLifeInsights(); showDialog('#comparisonSummaryDialog'); });
$('#openForecastDetailFromSummary').addEventListener('click', () => { $('#forecastSummaryDialog').close(); openForecastDetail(); });
$('#openComparisonDetailFromSummary').addEventListener('click', () => { $('#comparisonSummaryDialog').close(); openComparisonDetail(); });
$('#backToForecastSummary').addEventListener('click', () => { $('#forecastDetailDialog').close(); showDialog('#forecastSummaryDialog'); });
$('#backToComparisonSummary').addEventListener('click', () => { $('#comparisonDetailDialog').close(); showDialog('#comparisonSummaryDialog'); });

function renderCategories() {
  $('#categoryGrid').innerHTML = state.categories.map(category => {
    const spent = amountForCategory(category);
    const budget = Number(category.budget) || 0;
    const percent = budget ? spent / budget * 100 : 0;
    const progressPercent = Math.min(100, Math.max(0, percent));
    return `<article class="category-card category-card-clickable life-category-reference" data-edit-category="${category.id}" tabindex="0" role="button" aria-label="Upraviť kategóriu ${esc(category.name)}">
      <div class="life-category-main"><div class="category-icon" aria-hidden="true">${categoryIconMarkup(category.icon || "wallet")}</div><div class="life-category-name"><strong>${esc(category.name)}</strong></div></div>
      <span class="life-category-divider" aria-hidden="true"></span>
      <div class="life-category-progress"><div class="progress-track"><div class="progress-fill" style="width:${progressPercent}%"></div></div><strong>${money(spent)} <span>/ ${money(budget)}</span></strong></div>
      <div class="life-category-remaining"><span>Zostáva</span><strong>${money(budget - spent)}</strong></div>
    </article>`;
  }).join('') || '<p class="hint">Zatiaľ nemáš vytvorené kategórie.</p>';
  $$('#categoryGrid [data-edit-category]').forEach(card => {
    card.onclick = () => openCategory(card.dataset.editCategory);
    card.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCategory(card.dataset.editCategory); } };
  });
  const previousCategory = $('#expenseCategory').value;
  $('#expenseCategory').innerHTML = '<option value="" disabled selected>Zvoľ kategóriu</option>' + state.categories.map(category => `<option value="${category.id}">${esc(category.name)}</option>`).join('');
  if (state.categories.some(category => category.id === previousCategory)) $('#expenseCategory').value = previousCategory;
  $('#expenseCategory').disabled = state.categories.length === 0;
}
function openExpenseDetail(expenseId) {
  const expense = state.expenses.find(row => row.id === expenseId);
  if (!expense) return;
  const category = categoryById(expense.categoryId);
  const recordedAt = expense.createdAt ? new Date(expense.createdAt) : null;
  const validRecordedAt = recordedAt && !Number.isNaN(recordedAt.getTime());
  $('#expenseDetailTitle').textContent = expense.description || 'Detail výdavku';
  $('#expenseDetailDate').textContent = formatDate(expense.date);
  $('#expenseDetailTime').textContent = validRecordedAt
    ? new Intl.DateTimeFormat('sk-SK', { hour: '2-digit', minute: '2-digit' }).format(recordedAt)
    : 'Čas nie je evidovaný';
  $('#expenseDetailDescription').textContent = expense.description || '—';
  $('#expenseDetailCategory').textContent = category?.name || 'Bez kategórie';
  $('#expenseDetailAmount').textContent = money(expense.amount);
  $('#expenseDetailCreator').textContent = householdMemberEmails.get(expense.createdBy) || 'Neznámy člen';
  showDialog('#expenseDetailDialog');
}

function renderTransactions() {
  const transactions = expensesThisMonth().sort((a, b) => {
    const dateOrder = (b.date || '').localeCompare(a.date || '');
    if (dateOrder) return dateOrder;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  const showAll = $('#showAllTransactions').dataset.expanded === 'true';
  const showCreditCard = localStorage.getItem('expenses-show-credit-card') !== 'false';
  const visibleTransactions = showAll ? transactions : transactions.slice(0, 3);
  $('#showAllTransactions').classList.toggle('hidden', transactions.length <= 3);
  $('#showAllTransactions').textContent = showAll ? 'Zobraziť menej' : 'Zobraziť všetky ›';
  $('#transactionList').innerHTML = visibleTransactions.map(expense => {
    const category = categoryById(expense.categoryId);
    const clickable = householdMemberCount > 1;
    return `<div class="transaction-swipe" data-expense-id="${expense.id}">
      <div class="transaction-actions">
        <button type="button" class="transaction-action-edit" data-edit-expense="${expense.id}" aria-label="Upraviť výdavok">Upraviť</button>
        <button type="button" class="transaction-action-delete" data-delete-expense="${expense.id}" aria-label="Zmazať výdavok">Zmazať</button>
      </div>
      <div class="transaction-track${clickable ? ' transaction-track-clickable' : ''}" ${clickable ? 'role="button" tabindex="0" aria-label="Detail výdavku: ' + esc(expense.description) + '"' : ''}>
        <div class="transaction-row">
          <span>${new Intl.DateTimeFormat('sk-SK', { day: 'numeric', month: 'numeric' }).format(new Date(expense.date + 'T12:00:00'))}</span>
          <span class="transaction-description">${esc(expense.description)} ${expense.creditCard && showCreditCard ? '<span class="cc-tag">KK</span>' : ''}</span>
          <span><span class="transaction-category">${esc(category?.name || 'Bez kategórie')}</span></span>
          <span class="amount">${money(expense.amount)}</span>
        </div>
      </div>
    </div>`;
  }).join('');
  $$('#transactionList [data-edit-expense]').forEach(button => button.onclick = () => openExpense(button.dataset.editExpense));
  $$('#transactionList [data-delete-expense]').forEach(button => button.onclick = () => {
    const expense = state.expenses.find(row => row.id === button.dataset.deleteExpense);
    if (!expense || !confirm(`Naozaj zmazať výdavok „${expense.description}“?`)) return;
    state.expenses = state.expenses.filter(row => row.id !== expense.id);
    save();
  });
  $$('#transactionList .transaction-swipe').forEach(row => {
    let startX = 0, startY = 0;
    row.addEventListener('pointerdown', event => {
      startX = event.clientX;
      startY = event.clientY;
    });
    row.addEventListener('pointerup', event => {
      const deltaX = event.clientX - startX;
      const deltaY = event.clientY - startY;
      if (Math.abs(deltaX) < 40 || Math.abs(deltaX) < Math.abs(deltaY)) return;
      if (deltaX < 0) {
        $$( '#transactionList .transaction-swipe.is-open').forEach(item => item.classList.remove('is-open'));
        row.classList.add('is-open');
      } else {
        row.classList.remove('is-open');
      }
    });
    const track = row.querySelector('.transaction-track');
    if (householdMemberCount > 1) {
      const openDetail = () => openExpenseDetail(row.dataset.expenseId);
      track.addEventListener('click', openDetail);
      track.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDetail(); }
      });
    } else if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      track.addEventListener('click', () => {
        $$('#transactionList .transaction-swipe.is-open').forEach(item => {
          if (item !== row) item.classList.remove('is-open');
        });
        row.classList.toggle('is-open');
      });
    }
  });
  $('#emptyState').classList.toggle('hidden', transactions.length > 0);
  $('.table-head').classList.toggle('hidden', transactions.length === 0);
}

function paymentEventAmount(event) {
  const amount = event?.paidAmount ?? event?.paid_amount ?? event?.amount;
  return amount == null ? null : Number(amount);
}
function paymentEventFor(itemId, dueDate) {
  return state.paymentEvents.find(event => event.regularItemId === itemId && event.dueDate === dueDate) || null;
}
function paymentEventIsPaidInSelectedMonth(event, displayedMonth = currentMonth) {
  return Boolean(event?.paidAt && monthKey(new Date(event.paidAt)) === monthKey(displayedMonth));
}
function currentMonthPaidPaymentEvent(item, displayedMonth = currentMonth) {
  const displayedMonthKey = monthKey(displayedMonth);
  // A payment is recorded in the month the user marks it paid, not the
  // future due-date month. This prevents a December action from pre-paying January.
  return state.paymentEvents
    .filter(event => event.regularItemId === item.id && event.paidAt && monthKey(new Date(event.paidAt)) === displayedMonthKey)
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt) || a.dueDate.localeCompare(b.dueDate))[0] || null;
}
function nextPaymentDate(item, fromDate = new Date()) {
  const paidDates = state.paymentEvents.filter(event => event.regularItemId === item.id && event.paidAt).map(event => event.dueDate);
  return calculateNextPaymentDate(item.date, item.frequency, fromDate, paidDates);
}

function undatedPaymentMarkerDate(displayedMonth = currentMonth) {
  return monthKey(displayedMonth) + '-01';
}
let activeRegularPaymentView = 'all';
function renderRegular() {
  const items = state.regular.filter(item => item.kind === 'payment');
  const monthlyTotal = regularMonthlyTotal();
  const nextDatedPayment = items.map(item => ({ item, nextDate: item.date ? nextPaymentDate(item) : null })).filter(row => row.nextDate).sort((a, b) => a.nextDate.localeCompare(b.nextDate))[0];
  $('#regularTotal').textContent = money(monthlyTotal);
  $('#regularCount').textContent = items.length;
  $('#nextReminder').textContent = nextDatedPayment ? formatDate(nextDatedPayment.nextDate) : '—';
  const datedItems = items.filter(item => Boolean(item.date)).map(item => ({ item, nextDate: nextPaymentDate(item) })).sort((a, b) => {
    if (!a.nextDate && !b.nextDate) return (a.item.name || '').localeCompare(b.item.name || '', 'sk', { sensitivity: 'base' });
    if (!a.nextDate) return 1;
    if (!b.nextDate) return -1;
    return a.nextDate.localeCompare(b.nextDate);
  });
  const undatedItems = items.filter(item => !item.date).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'sk', { sensitivity: 'base' }));
  const datedHtml = datedItems.map(({ item, nextDate }) => {
    const paidEvent = currentMonthPaidPaymentEvent(item);
    const dueDate = paidEvent?.dueDate || nextDate || item.date;
    const event = dueDate ? paymentEventFor(item.id, dueDate) : null;
    const isPaid = Boolean(paidEvent && paidEvent.dueDate === dueDate);
    const snooze = item.notify && event?.snoozedUntil && !event?.paidAt ? 'Odložené do ' + new Intl.DateTimeFormat('sk-SK', { hour:'2-digit', minute:'2-digit' }).format(new Date(event.snoozedUntil)) : '';
    return '<div class="simple-item regular-payment-row ' + (isPaid ? 'is-paid' : 'is-pending') + '" role="button" tabindex="0" data-edit-regular="' + item.id + '">' +
      '<span class="regular-payment-main"><span class="regular-payment-copy"><strong>' + esc(item.name) + '</strong><small>' + item.frequency + (dueDate ? ' · ' + formatDate(dueDate) : '') + (item.note ? ' · ' + esc(item.note) : '') + '</small>' +
      (snooze ? '<small class="payment-snooze-label">' + esc(snooze) + '</small>' : '') + '</span></span>' +
      '<span class="regular-payment-meta"><strong>' + (item.amount ? money(item.amount) : '—') + '</strong><span class="payment-status-line"><span class="regular-payment-notify-icon ' + (item.notify ? 'is-enabled' : 'is-disabled') + '" role="img" aria-label="' + (item.notify ? 'Upozornenie zapnuté' : 'Upozornenie vypnuté') + '" title="' + (item.notify ? 'Upozornenie zapnuté' : 'Upozornenie vypnuté') + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>' + (item.notify ? '' : '<path d="M4 4l16 16"/>') + '</svg></span><span class="payment-status-pill ' + (isPaid ? 'is-paid' : 'is-pending') + '">' + (isPaid ? 'Zaplatené' : 'Čaká na úhradu') + '</span></span></span></div>';
  }).join('');
  const undatedHtml = undatedItems.map(item => {
    const paidEvent = currentMonthPaidPaymentEvent(item);
    const isPaid = Boolean(paidEvent);
    const marker = undatedPaymentMarkerDate();
    return '<div class="simple-item regular-payment-row regular-payment-undated ' + (isPaid ? 'is-paid' : 'is-pending') + '" role="button" tabindex="0" data-edit-regular="' + item.id + '">' +
      '<span class="regular-payment-main"><span class="regular-payment-copy"><strong>' + esc(item.name) + '</strong><small>' + item.frequency + ' · Bez pevného dátumu' + (item.notify && item.notifyDate ? ' · Pripomienka ' + Number(item.notifyDate.slice(-2)) + '. deň · ' + (item.notifyTime || '09:00') : '') + (item.note ? ' · ' + esc(item.note) : '') + '</small></span></span>' +
      '<span class="regular-payment-meta"><strong>' + (item.amount ? money(item.amount) : '—') + '</strong><span class="payment-status-line"><span class="regular-payment-notify-icon ' + (item.notify ? 'is-enabled' : 'is-disabled') + '" role="img" aria-label="' + (item.notify ? 'Upozornenie zapnuté' : 'Upozornenie vypnuté') + '" title="' + (item.notify ? 'Upozornenie zapnuté' : 'Upozornenie vypnuté') + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>' + (item.notify ? '' : '<path d="M4 4l16 16"/>') + '</svg></span><span class="payment-status-pill ' + (isPaid ? 'is-paid' : 'is-pending') + '">' + (isPaid ? 'Uhradené tento mesiac' : 'Čaká na úhradu') + '</span></span></span></div>';
  }).join('');
  const tabs = '<div class="regular-payment-tabs" role="tablist" aria-label="Zobrazenie pravidelných platieb">' +
    '<button type="button" role="tab" aria-selected="' + (activeRegularPaymentView === 'all') + '" class="' + (activeRegularPaymentView === 'all' ? 'active' : '') + '" data-regular-view="all">Všetky <span>' + items.length + '</span></button>' +
    '<button type="button" role="tab" aria-selected="' + (activeRegularPaymentView === 'dated') + '" class="' + (activeRegularPaymentView === 'dated' ? 'active' : '') + '" data-regular-view="dated">S dátumom <span>' + datedItems.length + '</span></button>' +
    '<button type="button" role="tab" aria-selected="' + (activeRegularPaymentView === 'undated') + '" class="' + (activeRegularPaymentView === 'undated' ? 'active' : '') + '" data-regular-view="undated">Bez dátumu <span>' + undatedItems.length + '</span></button></div>';
  const sections = [];
  if (activeRegularPaymentView !== 'undated' && datedItems.length) sections.push('<section class="regular-payment-group"><div class="regular-payment-group-heading"><h2>Najbližšie platby</h2></div><div class="simple-list">' + datedHtml + '</div></section>');
  if (activeRegularPaymentView !== 'dated' && undatedItems.length) sections.push('<section class="regular-payment-group regular-payment-undated-group"><div class="regular-payment-group-heading"><h2>Bez pevného dátumu</h2></div><div class="simple-list">' + undatedHtml + '</div></section>');
  if (!items.length) sections.push('<p class="hint">Zatiaľ nemáš pridané pravidelné platby.</p>');
  else if (activeRegularPaymentView === 'dated' && !datedItems.length) sections.push('<p class="hint">Nemáš žiadne platby s pevným dátumom.</p>');
  else if (activeRegularPaymentView === 'undated' && !undatedItems.length) sections.push('<p class="hint">Nemáš žiadne platby bez pevného dátumu.</p>');
  $('#regularList').innerHTML = tabs + sections.join('');
  for (const button of $$('#regularList [data-regular-view]')) button.onclick = () => { activeRegularPaymentView = button.dataset.regularView; renderRegular(); };
  for (const row of $$('#regularList [data-edit-regular]')) {
    row.onclick = () => openRegularDetail(row.dataset.editRegular);
    row.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openRegularDetail(row.dataset.editRegular);
      }
    };
  }

}

let activeRegularDetailItemId = null;
function openRegularDetail(itemId, notificationDueDate = null) {
  activeRegularDetailItemId = itemId;
  const item = state.regular.find(row => row.id === itemId && row.kind === 'payment');
  if (!item) return;
  const paidEvent = currentMonthPaidPaymentEvent(item);
  const nextDate = nextPaymentDate(item);
  const dueDate = item.date ? (notificationDueDate || paidEvent?.dueDate || nextDate || item.date) : null;
  const eventDueDate = dueDate || (paidEvent?.dueDate || undatedPaymentMarkerDate());
  const event = paymentEventFor(item.id, eventDueDate);
  const isPaid = notificationDueDate ? Boolean(event?.paidAt) : Boolean(paidEvent && (!dueDate || paidEvent.dueDate === dueDate));
  $('#regularDetailNotificationBanner').classList.toggle('hidden', !notificationDueDate);
  $('#regularDetailNotificationBannerText').textContent = notificationDueDate
    ? 'Otvorené z upozornenia · splatnosť ' + formatDate(notificationDueDate)
    : '';
  $('#regularDetailSnoozeBtn').classList.toggle('hidden', !item.notify || isPaid);
  activePaymentReminder = { itemId, dueDate: eventDueDate };
  $('#regularDetailName').textContent = item.name;
  $('#regularDetailAmount').textContent = money(item.amount);
  $('#regularDetailDue').textContent = dueDate ? formatDate(dueDate) : 'Bez pevného dátumu';
  $('#regularDetailFrequency').textContent = item.frequency || '—';
  $('#regularDetailStatus').textContent = isPaid ? 'Zaplatené' : 'Čaká na úhradu';
  $('#regularDetailStatus').className = 'payment-status-pill ' + (isPaid ? 'is-paid' : 'is-pending');
  $('#regularDetailStatusText').textContent = isPaid ? 'Zaplatené' : 'Čaká na úhradu';
  $('#regularDetailPaidBtn').textContent = isPaid ? 'Označiť ako nezaplatené' : 'Označiť ako zaplatené';
  $('#regularDetailPaidBtn').disabled = false;
  $('#regularDetailNotifyState').textContent = item.notify ? 'Zapnuté' : 'Vypnuté';
  const paymentNotificationDate = item.date
    ? addDaysToISO(item.date, -Math.max(0, Number(item.notifyDaysBefore) || 0))
    : item.notifyDate;
  $('#regularDetailNotifyDescription').textContent = item.notify
    ? (item.date
      ? (Number(item.notifyDaysBefore) > 0
        ? 'Upozornenie ' + formatDate(paymentNotificationDate) + ' o ' + (item.notifyTime || '09:00') + '.'
        : 'Upozornenie v deň splatnosti o ' + (item.notifyTime || '09:00') + '.')
      : 'Mesačná pripomienka ' + (item.notifyDate ? Number(item.notifyDate.slice(-2)) + '. deň' : '') + ' o ' + (item.notifyTime || '09:00') + '.')
    : 'Pre túto platbu nie je nastavené upozornenie.';
  $('#regularDetailNotifyEditBtn').textContent = item.notify ? 'Upraviť upozornenie' : 'Nastaviť upozornenie';
  $('#regularDetailNote').textContent = item.note || '';
  $('#regularDetailNoteSection').classList.toggle('hidden', !item.note);
  const history = state.paymentEvents
    .filter(row => row.regularItemId === itemId && Boolean(row.paidAt))
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt))
    .slice(0, 5);
  $('#regularDetailHistory').innerHTML = history.length
    ? history.map(row => `<div class="regular-detail-history-row"><span>${formatDate(row.dueDate)}</span><strong>${paymentEventAmount(row) == null ? '—' : money(paymentEventAmount(row))}</strong><span class="history-paid-check">✓</span></div>`).join('')
    : '<p class="hint">Zatiaľ tu nie sú zaznamenané žiadne úhrady.</p>';
  $('#openRegularPaymentHistoryBtn').classList.toggle('hidden', !state.paymentEvents.some(row => row.regularItemId === itemId && Boolean(row.paidAt)));
  openPage('regularDetail', true);
  $('.nav-btn[data-page="regular"]').classList.add('active');
}
function openRegularPaymentHistory() {
  const item = state.regular.find(row => row.id === activeRegularDetailItemId && row.kind === 'payment');
  if (!item) return;
  const history = state.paymentEvents
    .filter(row => row.regularItemId === item.id && Boolean(row.paidAt))
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt) || b.dueDate.localeCompare(a.dueDate));
  $('#regularPaymentHistoryTitle').textContent = 'História – ' + item.name;
  let previousAmount = null;
  const chronological = [...history].reverse();
  const previousById = new Map();
  chronological.forEach(row => {
    previousById.set(row.id, previousAmount);
    previousAmount = row.paidAmount == null ? null : row.paidAmount;
  });
  $('#regularPaymentHistoryList').innerHTML = history.length
    ? history.map(row => {
        const amount = paymentEventAmount(row);
        const previous = previousById.get(row.id);
        const difference = amount != null && previous != null ? amount - previous : null;
        const change = difference == null
          ? '<span class="regular-payment-history-change is-muted">Bez porovnania</span>'
          : difference === 0
            ? '<span class="regular-payment-history-change">Bez zmeny</span>'
            : '<span class="regular-payment-history-change ' + (difference > 0 ? 'is-increase' : 'is-decrease') + '">' + (difference > 0 ? '+' : '−') + money(Math.abs(difference)) + '</span>';
        return '<article class="regular-payment-history-entry"><div class="regular-payment-history-entry-top"><strong>' + formatDate(row.dueDate) + '</strong><span>' + (amount == null ? 'Suma nezaznamenaná' : money(amount)) + '</span></div><div class="regular-payment-history-entry-bottom"><span>Úhrada ' + formatDate((row.paidAt || '').slice(0, 10)) + '</span>' + change + '</div></article>';
      }).join('')
    : '<p class="hint">Zatiaľ tu nie sú zaznamenané žiadne úhrady.</p>';
  $('#regularPaymentHistoryDialog').showModal();
}
$('#openRegularPaymentHistoryBtn').onclick = openRegularPaymentHistory;
$('#regularDetailBack').onclick = () => openPage('regular', true);
$('#regularDetailSnoozeBtn').onclick = () => {
  if (!activePaymentReminder) return;
  openPaymentReminder(activePaymentReminder.itemId, activePaymentReminder.dueDate);
};
$('#regularDetailEditBtn').onclick = () => {
  const itemId = activeRegularDetailItemId;
  openPage('regular');
  if (itemId) openRegular(itemId);
};
$('#regularDetailNotifyEditBtn').onclick = () => {
  const itemId = activeRegularDetailItemId;
  openPage('regular');
  if (itemId) openRegular(itemId);
};
$('#regularDetailPaidBtn').onclick = async () => {
  if (!activePaymentReminder) return;
  const button = $('#regularDetailPaidBtn');
  const existing = paymentEventFor(activePaymentReminder.itemId, activePaymentReminder.dueDate);
  const wasPaid = paymentEventIsPaidInSelectedMonth(existing);
  button.disabled = true;
  try {
    await savePaymentEvent(wasPaid
      ? { paid_at: null, paid_by: null }
      : { paid_at: new Date().toISOString(), paid_by: currentUser.id, snoozed_until: null });
    openRegularDetail(activeRegularDetailItemId);
  } catch (error) {
    alert('Stav platby sa nepodarilo zmeniť. ' + (error.message || 'Skús to znova.'));
  } finally {
    button.disabled = false;
  }
};

function renderReminders() {
  const items = state.regular.filter(item => item.kind === 'reminder').sort((a, b) => {
    if (!a.date && !b.date) return (a.name || '').localeCompare(b.name || '', 'sk', { sensitivity: 'base' });
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date.localeCompare(b.date);
  });
  $('#reminderList').innerHTML = items.map(item => {
    const notificationEnabled = Boolean(item.notify && item.notifyDate);
    const notifyLabel = notificationEnabled ? 'Upozornenie zapnuté' : 'Upozornenie vypnuté';
    return `<button type="button" class="simple-item simple-item-button reminder-item reminder-card" data-edit-reminder="${item.id}">
      <span class="reminder-copy"><strong>${esc(item.name)}</strong>
        <small class="reminder-date-line">${item.note ? esc(item.note) + ' · ' : ''}${item.date ? formatDate(item.date) : 'Bez dátumu'}</small>
      </span>
      <span class="reminder-meta"><strong>${item.amount ? money(item.amount) : '—'}</strong>
        <span class="payment-status-pill ${notificationEnabled ? 'is-paid' : 'is-pending'}">${notifyLabel}</span>
      </span>
    </button>`;
  }).join('') || '<p class="hint">Zatiaľ nemáš žiadne pripomienky ani dôležité termíny.</p>';
  $$('#reminderList [data-edit-reminder]').forEach(button => button.onclick = () => openReminderDetail(button.dataset.editReminder));
}
function savingTotal(saving) { return Number(saving.balance || 0) + (saving.contributions || []).reduce((sum, item) => sum + Number(item.amount || 0), 0); }
function selectedSavingIds() {
  if (Array.isArray(state.selectedSavingIds)) return state.selectedSavingIds;
  try {
    const saved = JSON.parse(localStorage.getItem('expenses-selected-investments') || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
function renderSavings() {
  $('#savingsList').className = 'simple-list';
  const selectedIds = selectedSavingIds().filter(id => state.savings.some(saving => saving.id === id));
  if (Array.isArray(state.selectedSavingIds) && selectedIds.length !== state.selectedSavingIds.length) state.selectedSavingIds = selectedIds;
  const selectedTotal = state.savings.filter(saving => selectedIds.includes(saving.id)).reduce((sum, saving) => sum + savingTotal(saving), 0);
  const items = [...state.savings].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'sk', { sensitivity: 'base' })).map(saving => `<div class="simple-item saving-select-row"><button type="button" class="saving-select-main" data-edit-saving="${saving.id}"><strong>${esc(saving.name)}</strong><small>Mesačný vklad: ${money(saving.monthly)}</small></button><div class="saving-select-summary"><strong>${money(savingTotal(saving))}</strong></div><div class="saving-select-actions"><label class="saving-select-control"><input type="checkbox" data-select-saving="${saving.id}" aria-label="Započítať fond ${esc(saving.name)}" ${selectedIds.includes(saving.id) ? 'checked' : ''}></label></div></div>`).join('');
  const summary = selectedIds.length ? `<div class="saving-selection-total"><span>Celkom vybrané investície</span><strong>${money(selectedTotal)}</strong></div>` : '<div class="saving-selection-total"><span>Celkom vybrané investície</span><strong>0,00 €</strong></div>';
  $('#savingsList').innerHTML = (items || '<p class="hint">Zatiaľ nemáš vytvorené fondy.</p>') + summary;
  $$('#savingsList [data-edit-saving]').forEach(button => button.onclick = () => openSaving(button.dataset.editSaving));
  $$('#savingsList [data-transfer-saving]').forEach(button => button.onclick = () => openSavingTransfer(button.dataset.transferSaving));
  $$('#savingsList [data-select-saving]').forEach(input => input.onchange = () => {
    const next = new Set(selectedSavingIds());
    if (input.checked) next.add(input.dataset.selectSaving);
    else next.delete(input.dataset.selectSaving);
    state.selectedSavingIds = [...next];
    localStorage.setItem('expenses-selected-investments', JSON.stringify(state.selectedSavingIds));
    save();
  });
}
function renderTotalBreakdown() {
  const icons = {
    expenses: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.5 12 3.8l8.5 6.7M5.5 9.5v10h13v-10M9 19.5v-6h6v6"/></svg>',
    regular: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg>',
    income: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="6" width="17" height="13" rx="2"/><path d="M3.5 10h17M15 14h2"/></svg>'
  };
  const groups = [
    { label: 'Život', amount: lifeBudgetTotal(), detail: 'Budget kategórií', page: 'expenses' },
    { label: 'Pravidelné platby', amount: regularMonthlyTotal(), detail: 'Rozpočet pravidelných platieb', page: 'regular' },
    { label: 'Zostatok', amount: travelAvailable(), detail: 'Zvyšné voľné peniaze', page: 'income' }
  ];
  $('#totalBreakdown').innerHTML = groups.map(group => {
    const content = `<span class="total-breakdown-icon">${icons[group.page]}</span><span class="total-breakdown-copy"><strong>${group.label}</strong><small>${group.detail}</small></span><strong class="total-breakdown-amount">${money(group.amount)}</strong>`;
    return `<button type="button" class="total-breakdown-item total-breakdown-link" data-total-breakdown-page="${group.page}" aria-label="Otvoriť sekciu ${group.label}: ${money(group.amount)}">${content}</button>`;
  }).join('');
  $$('#totalBreakdown [data-total-breakdown-page]').forEach(button => {
    button.addEventListener('click', () => openPage(button.dataset.totalBreakdownPage, true));
  });
}
function openPage(page, scrollToTop = false) {
  $$('.nav-btn').forEach(item => item.classList.toggle('active', item.dataset.page === page));
  $$('.page').forEach(item => item.classList.toggle('active', item.id === page + 'Page'));
  requestAnimationFrame(syncOverviewActionButtonWidths);
  if (scrollToTop) window.scrollTo({ top: 0, behavior: 'instant' });
  if (page === 'settings') void refreshPushNotificationUI();
  if (page === 'regular') renderRegular();
  if (page === 'expenses') {
    scope = 'life';
    $$('[data-scope]').forEach(item => item.classList.toggle('selected', item.dataset.scope === 'life'));
    render();
  }
}

function processNotificationDeepLink(rawUrl = window.location.href) {
  if (!rawUrl || !databaseReady) return false;
  let targetUrl;
  try {
    targetUrl = new URL(rawUrl, window.location.href);
  } catch {
    return false;
  }
  if (targetUrl.origin !== window.location.origin) return false;

  const paymentReminderId = targetUrl.searchParams.get('paymentReminder');
  const paymentReminderDueDate = targetUrl.searchParams.get('dueDate');
  const reminderId = targetUrl.searchParams.get('reminder');
  let opened = false;

  if (paymentReminderId) {
    const targetPayment = state.regular.find(item => item.id === paymentReminderId && item.kind === 'payment');
    if (targetPayment) {
      openRegularDetail(targetPayment.id, paymentReminderDueDate || nextPaymentDate(targetPayment));
      opened = true;
    }
  } else if (reminderId) {
    const targetReminder = state.regular.find(item => item.id === reminderId && item.kind === 'reminder');
    if (targetReminder) {
      openReminderDetail(targetReminder.id);
      opened = true;
    }
  }

  if (!opened) {
    pendingNotificationDeepLink = rawUrl;
    return false;
  }

  pendingNotificationDeepLink = null;
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete('paymentReminder');
  cleanUrl.searchParams.delete('dueDate');
  cleanUrl.searchParams.delete('reminder');
  window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
  return true;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && $('#regularPage').classList.contains('active')) renderRegular();
});
let editingAllocationId = null;
function openAllocation(id) {
  editingAllocationId = id || null;
  const item = id ? (state.allocations.items || []).find(row => row.id === id) : null;
  $('#allocationDialogTitle').textContent = item ? 'Upraviť rozdelenie' : 'Pridať rozdelenie';
  $('#allocationName').value = item?.name || '';
  setMoneyInput($('#allocationAmount'), item?.amount);
  $('#deleteAllocationBtn').classList.toggle('hidden', !item);
  showDialog('#allocationDialog');
}
function openIncome(id) {
  editingIncomeId = id || null;
  const entry = activeIncomeEntry();
  const income = id ? entry.items.find(item => item.id === id) : null;
  $('#incomeDialog').querySelector('.eyebrow').textContent = income ? 'ZDROJ PRÍJMU' : 'NOVÝ ZDROJ PRÍJMU';
  $('#incomeDialog').querySelector('h2').textContent = income ? 'Upraviť príjem' : 'Pridať príjem';
  $('#incomeForm button[type="submit"]').textContent = income ? 'Uložiť' : 'Pridať príjem';
  $('#incomeName').value = income?.name || '';
  setMoneyInput($('#incomeAmount'), income?.amount);
  showDialog('#incomeDialog');
}
function renderIncomes() {
  const entry = activeIncomeEntry();
  const monthLabel = new Intl.DateTimeFormat('sk-SK', { month: 'long', year: 'numeric' }).format(currentMonth);
  const notice = $('#incomeMonthNotice');
  notice.classList.toggle('hidden', entry.confirmed);
  notice.querySelector('strong').textContent = entry.items.length ? 'Príjmy boli prenesené z predchádzajúceho mesiaca. Skontroluj sumy a potvrď ich pre ' + monthLabel + '.' : 'Pre ' + monthLabel + ' zatiaľ nemáš potvrdené príjmy. Pridaj zdroje a potvrď ich.';
  $('#confirmIncomeMonthBtn').textContent = 'Potvrdiť príjmy pre ' + monthLabel;
  $('#confirmIncomeMonthBtn').disabled = false;
  $('#incomeTotalSettings').textContent = money(incomeTotal());
  $('#budgetTravelPreview').textContent = money(travelAvailable());
  $('#budgetLifePreview').textContent = money(lifeBudgetTotal());
  $$('[data-income-page]').forEach(button => button.onclick = () => openPage(button.dataset.incomePage, true));
  $('#budgetRegularPreview').textContent = money(regularMonthlyTotal());
  $('#incomeSavingsList').innerHTML = (state.allocations.items || []).map(item => '<div class="income-goal-row"><button type="button" class="income-goal-edit" data-edit-allocation="' + item.id + '"><span class="income-goal-copy"><span>' + esc(item.name) + '</span><small>Mesačne</small></span><strong>' + money(item.amount || 0) + '</strong></button><button type="button" class="icon-action" data-delete-allocation="' + item.id + '" aria-label="Odstrániť rozdelenie">×</button></div>').join('') || '<p class="hint">Zatiaľ nemáš pridané vlastné rozdelenia.</p>';
  $$('#incomeSavingsList [data-edit-allocation]').forEach(button => button.onclick = () => openAllocation(button.dataset.editAllocation));
  $$('#incomeSavingsList [data-delete-allocation]').forEach(button => button.onclick = () => { if (!confirm('Naozaj odstrániť toto rozdelenie?')) return; state.allocations.items = state.allocations.items.filter(item => item.id !== button.dataset.deleteAllocation); save(); });
  $('#incomeList').innerHTML = entry.items.map(income => '<div class="income-goal-row"><button type="button" class="income-goal-edit" data-edit-income="' + income.id + '"><span class="income-goal-copy"><span>' + esc(income.name) + '</span><small>Mesačne</small></span><strong>' + money(income.amount || 0) + '</strong></button><button type="button" class="icon-action" data-delete-income="' + income.id + '" aria-label="Odstrániť zdroj príjmu">×</button></div>').join('') || '<p class="hint">Pridaj si zdroje príjmov, aby sa vypočítal celkový mesačný príjem.</p>';
  $$('#incomeList [data-edit-income]').forEach(button => button.onclick = () => openIncome(button.dataset.editIncome));
  $$('#incomeList [data-delete-income]').forEach(button => button.onclick = () => {
    entry.items = entry.items.filter(item => item.id !== button.dataset.deleteIncome);
    save();
  });
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}
function showDialog(selector) {
  const dialog = $(selector);
  // Keep every dialog itself focused on open. Otherwise iOS Safari can
  // autofocus the first input/select and immediately open its keyboard or picker.
  const forms = [...dialog.querySelectorAll('form')];
  forms.forEach(form => { form.inert = true; });
  try {
    dialog.showModal();
  } finally {
    forms.forEach(form => { form.inert = false; });
  }
  dialog.focus({ preventScroll: true });
}
function closeDialogs() { $$('dialog').forEach(dialog => dialog.close()); }
function setMoneyInput(input, value) {
  input.value = value == null || Number(value) === 0 ? '' : value;
}

function renderCategoryIconOptions() {
  const container = $('#categoryIconOptions');
  if (!container) return;
  container.innerHTML = CATEGORY_ICONS.map(([icon], index) => `<button type="button" class="category-icon-option" data-category-icon="${icon}" aria-label="Ikona ${index + 1}" aria-pressed="${String(icon === selectedCategoryIcon)}">${categoryIconMarkup(icon)}</button>`).join('');
  container.querySelectorAll('[data-category-icon]').forEach(button => {
    button.addEventListener('click', () => {
      selectedCategoryIcon = button.dataset.categoryIcon;
      container.querySelectorAll('[data-category-icon]').forEach(option => option.setAttribute('aria-pressed', String(option === button)));
    });
  });
}
function openCategory(id) {
  editingCategoryId = id || null;
  const category = id ? categoryById(id) : null;
  $('#categoryDialogTitle').textContent = category ? 'Upraviť kategóriu' : 'Pridať kategóriu';
  $('#categoryName').value = category?.name || '';
  setMoneyInput($('#categoryBudget'), category?.budget);
  selectedCategoryIcon = category?.icon || 'wallet';
  renderCategoryIconOptions();
  $('#deleteCategoryBtn').classList.toggle('hidden', !category);
  showDialog('#categoryDialog');
}

function openExpense(id) {
  editingExpenseId = id || null;
  const expense = id ? state.expenses.find(row => row.id === id) : null;
  renderCategories();
  $('#expenseDialogEyebrow').textContent = expense ? 'HISTÓRIA VÝDAVKOV' : 'NOVÁ TRANSAKCIA';
  $('#expenseDialogTitle').textContent = expense ? 'Upraviť výdavok' : 'Pridať výdavok';
  $('#expenseDescription').value = expense?.description || '';
  setMoneyInput($('#expenseAmount'), expense?.amount);
  setDateInput($('#expenseDate'), expense?.date || localDateISO());
  $('#expenseCategory').value = expense?.categoryId || '';
  $('#expenseCreditCard').checked = Boolean(expense?.creditCard);
  if (!state.categories.length) { showDialog('#categoryRequiredDialog'); return; }
  showDialog('#expenseDialog');
}

$('#addExpenseBtn').onclick = () => openExpense();
$('#emptyAddBtn').onclick = $('#addExpenseBtn').onclick;
$('#addCategoryBtn').onclick = () => openCategory();
$('#createCategoryFromNotice').onclick = () => { closeDialogs(); openCategory(); };
function openRegular(id) {
  editingRegularId = id || null; const item = id ? state.regular.find(row => row.id === id && row.kind === 'payment') : null;
  $('#regularDialogTitle').textContent = item ? 'Upraviť platbu' : 'Pridať platbu';
  $('#regularName').value = item?.name || ''; setMoneyInput($('#regularAmount'), item?.amount); $('#regularFrequency').value = item?.frequency || 'Mesačne'; setDateInput($('#regularDate'), item?.date || ''); $('#regularNote').value = item?.note || ''; $('#regularInclude').checked = item ? Boolean(item.include) : true;
  $('#regularNotify').checked = Boolean(item?.notify);
  $('#regularNotifyRepeat').checked = Boolean(item?.notifyRepeat);
  updatePaymentRepeatHint();
  const notifyDay = item?.notifyDate ? Number(item.notifyDate.slice(-2)) : 10;
  $('#regularNotifyDay').value = String(Math.min(31, Math.max(1, notifyDay || 10)));
  $('#regularNotifyDaysBefore').value = String(Math.max(0, Math.min(30, Number(item?.notifyDaysBefore) || 0)));
  const notifyTime = item?.notifyTime || '09:00';
  const notifyTimeSelect = $('#regularNotifyTime');
  if (![...notifyTimeSelect.options].some(option => option.value === notifyTime)) notifyTimeSelect.add(new Option(notifyTime, notifyTime));
  notifyTimeSelect.value = notifyTime;
  updateRegularNotificationUI();
  $('#regularNotifyOptions').classList.add('hidden');
  $('#deleteRegularBtn').classList.toggle('hidden', !item); showDialog('#regularDialog');
}
let activePaymentReminder = null;
function openPaymentReminder(itemId, dueDate) {
  const item = state.regular.find(row => row.id === itemId && row.kind === 'payment');
  if (!item || !dueDate) return;
  const eventDueDate = item.date ? dueDate : undatedPaymentMarkerDate();
  activePaymentReminder = { itemId, dueDate: eventDueDate };
  const event = paymentEventFor(itemId, eventDueDate);
  $('#paymentReminderTitle').textContent = item.name;
  $('#paymentReminderDescription').textContent = item.date ? `${money(item.amount)} · splatnosť ${formatDate(dueDate)}` : `${money(item.amount)} · mesačná pripomienka`;
  const paid = paymentEventIsPaidInSelectedMonth(event);
  $('#paymentReminderPaidStatus').classList.toggle('hidden', !paid);
  $('#markPaymentPaidBtn').classList.remove('hidden');
  $('#markPaymentPaidBtn').disabled = false;
  $('#markPaymentPaidBtn').textContent = paid ? 'Označiť ako nezaplatené' : 'Označiť ako zaplatené';
  $('#paymentSnoozeActions').classList.toggle('hidden', paid || !item.notify);
  $('#paymentSnoozeCustomBtn').classList.toggle('hidden', paid || !item.notify);
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  $('#paymentSnoozeDate').dataset.isoDate = localDateISO(tomorrow);
  $('#paymentSnoozeDate').value = formatDate(localDateISO(tomorrow));
  $('#paymentSnoozeTime').value = '18:00';
  showDialog('#paymentReminderDialog');
}
async function savePaymentEvent(patch) {
  if (!activePaymentReminder || !currentUser || !householdId) return;
  const { itemId, dueDate } = activePaymentReminder;
  const existing = paymentEventFor(itemId, dueDate);
  const payload = {
    household_id: householdId, regular_item_id: itemId, due_date: dueDate,
    snooze_count: Number(existing?.snoozeCount || 0), snoozed_until: existing?.snoozedUntil || null,
    paid_at: existing?.paidAt || null, paid_by: existing?.paidBy || null,
    paid_amount: patch.paid_at === null ? null : (patch.paid_at ? Number(state.regular.find(row => row.id === itemId)?.amount) : (existing?.paidAmount ?? null)),
    updated_by: currentUser.id, ...patch
  };
  const { data, error } = await supabase.from('regular_payment_events')
    .upsert(payload, { onConflict: 'regular_item_id,due_date' }).select('*').single();
  if (error) throw error;
  const mapped = { id: data.id, regularItemId: data.regular_item_id, dueDate: data.due_date, snoozedUntil: data.snoozed_until, snoozeCount: Number(data.snooze_count || 0), paidAt: data.paid_at, paidBy: data.paid_by, paidAmount: data.paid_amount == null ? null : Number(data.paid_amount) };
  state.paymentEvents = state.paymentEvents.filter(row => !(row.regularItemId === itemId && row.dueDate === dueDate)).concat(mapped);
  render();
}
async function snoozePayment(until) {
  if (!activePaymentReminder) return;
  const existing = paymentEventFor(activePaymentReminder.itemId, activePaymentReminder.dueDate);
  if (existing?.paidAt) return;
  const button = $('#paymentSnoozeCustomBtn'); button.disabled = true;
  try {
    await savePaymentEvent({ snoozed_until: until.toISOString(), snooze_count: Number(existing?.snoozeCount || 0) + 1, paid_at: null, paid_by: null });
    $('#paymentReminderDialog').close();
  } catch (error) {
    alert('Upozornenie sa nepodarilo odložiť. ' + (error.message || 'Skús to znova.'));
  } finally { button.disabled = false; }
}
$('#snoozePayment2hBtn').onclick = () => void snoozePayment(new Date(Date.now() + 2 * 60 * 60 * 1000));
$('#snoozePayment18Btn').onclick = () => {
  const target = new Date(); target.setDate(target.getDate() + 1); target.setHours(18, 0, 0, 0);
  void snoozePayment(target);
};
$('#snoozePaymentTomorrowBtn').onclick = () => {
  const target = new Date(); target.setDate(target.getDate() + 1); target.setHours(9, 0, 0, 0); void snoozePayment(target);
};
function openPaymentSnoozeCalendar() {
  const dateInput = $('#paymentSnoozeDate');
  const initialDate = dateInput.dataset.isoDate || localDateISO();
  const proxy = {
    dataset: { isoDate: initialDate },
    value: initialDate,
    dispatchEvent() {
      dateInput.dataset.isoDate = this.dataset.isoDate;
      dateInput.value = formatDate(this.dataset.isoDate);
    }
  };
  openCalendar(proxy);
}
$('#paymentSnoozeDate').onclick = openPaymentSnoozeCalendar;
$('#paymentSnoozeCustomBtn').onclick = () => {
  const date = $('#paymentSnoozeDate').dataset.isoDate;
  const time = $('#paymentSnoozeTime').value;
  if (!date || !time) { alert('Vyber dátum a čas odloženia.'); return; }
  const target = new Date(date + 'T' + time + ':00');
  if (Number.isNaN(target.getTime()) || target <= new Date()) { alert('Vyber čas v budúcnosti.'); return; }
  void snoozePayment(target);
};
$('#markPaymentPaidBtn').onclick = async () => {
  if (!activePaymentReminder) return;
  const button = $('#markPaymentPaidBtn');
  const existing = paymentEventFor(activePaymentReminder.itemId, activePaymentReminder.dueDate);
  const wasPaid = paymentEventIsPaidInSelectedMonth(existing);
  button.disabled = true;
  try {
    await savePaymentEvent(wasPaid
      ? { paid_at: null, paid_by: null }
      : { paid_at: new Date().toISOString(), paid_by: currentUser.id, snoozed_until: null });
    $('#paymentReminderDialog').close();
  } catch (error) {
    alert((wasPaid ? 'Stav platby sa nepodarilo obnoviť. ' : 'Platbu sa nepodarilo označiť ako zaplatenú. ') + (error.message || 'Skús to znova.'));
  } finally { button.disabled = false; }
};

function updateReminderRepeatHint() {
  const frequency = $('#reminderFrequency').value || 'Jednorazovo';
  const enabled = $('#reminderNotifyRepeat').checked && frequency !== 'Jednorazovo';
  $('#reminderNotifyRepeatHint').classList.remove('hidden');
  $('#reminderNotifyRepeatHint').textContent = enabled ? 'Opakuje sa podľa periodicity termínu: ' + frequency : 'Na opakovanie upozornenia musí byť zvolená periodicita termínu.';
  $('#reminderNotifyRepeat').disabled = frequency === 'Jednorazovo';
  if (frequency === 'Jednorazovo') $('#reminderNotifyRepeat').checked = false;
}
$('#reminderFrequency').onchange = updateReminderRepeatHint;
$('#reminderNotifyRepeat').onchange = updateReminderRepeatHint;
function updateReminderNotificationUI() {
  const enabled = $('#reminderNotify').checked;
  const date = $('#reminderNotifyDate').dataset.date || '';
  const time = $('#reminderNotifyDate').dataset.time || '09:00';
  $('#reminderNotifyLabel').textContent = 'Zapnúť upozornenie';
  $('#reminderNotifyStatus').classList.toggle('hidden', !enabled || !date);
  $('#reminderNotifyStatusText').textContent = date ? formatDate(date) + ' · ' + time : '';
}
let activeReminderDetailId = null;
function openReminderDetail(id) {
  const item = state.regular.find(row => row.id === id && row.kind === 'reminder');
  if (!item) return;
  activeReminderDetailId = id;
  const notificationEnabled = Boolean(item.notify && item.notifyDate);
  $('#reminderDetailName').textContent = item.name || 'Termín';
  $('#reminderDetailAmount').textContent = item.amount ? money(item.amount) : '—';
  $('#reminderDetailDate').textContent = item.date ? formatDate(item.date) : 'Bez dátumu';
  $('#reminderDetailNotifyState').textContent = notificationEnabled ? 'Zapnuté' : 'Vypnuté';
  $('#reminderDetailNotifyDescription').textContent = notificationEnabled
    ? 'Pripomenúť ' + formatDate(item.notifyDate) + ' o ' + (item.notifyTime || '09:00') + '.'
    : 'Pre tento termín nie je nastavené upozornenie.';
  $('#reminderDetailNotifyEditBtn').textContent = notificationEnabled ? 'Upraviť upozornenie' : 'Nastaviť upozornenie';
  $('#reminderDetailNote').textContent = item.note || 'Bez poznámky.';
  $('#reminderDetailNoteSection').classList.toggle('hidden', !item.note);
  openPage('reminderDetail');
  $('.nav-btn[data-page="reminders"]').classList.add('active');
}
$('#reminderDetailBack').onclick = () => openPage('reminders', true);
$('#reminderDetailEditBtn').onclick = () => {
  const id = activeReminderDetailId;
  openPage('reminders');
  if (id) openReminder(id);
};
$('#reminderDetailNotifyEditBtn').onclick = () => {
  const id = activeReminderDetailId;
  openPage('reminders');
  if (id) openReminder(id);
};
function openReminder(id) {
  editingRegularId = id || null; const item = id ? state.regular.find(row => row.id === id && row.kind === 'reminder') : null;
  $('#reminderDialogTitle').textContent = item ? 'Upraviť termín' : 'Pridať pripomienku';
  $('#reminderName').value = item?.name || ''; setMoneyInput($('#reminderAmount'), item?.amount); setDateInput($('#reminderDate'), item?.date || ''); $('#reminderNote').value = item?.note || '';
  $('#reminderNotify').checked = Boolean(item?.notify && item?.notifyDate);
  $('#reminderFrequency').value = item?.frequency || 'Jednorazovo';
  $('#reminderNotifyRepeat').checked = Boolean(item?.notifyRepeat);
  updateReminderRepeatHint();
  $('#reminderNotifyDate').dataset.date = item?.notifyDate || '';
  $('#reminderNotifyDate').dataset.time = item?.notifyTime || '09:00';
  updateReminderNotificationUI();
  $('#deleteReminderBtn').classList.toggle('hidden', !item); showDialog('#reminderDialog');
}
let transferringSavingId = null;
function updateSavingTransferDestination() {
  const isNew = $('#savingTransferDestination').value === '__new__';
  $('#savingTransferNewNameWrap').classList.toggle('hidden', !isNew);
  $('#savingTransferNewName').required = isNew;
}
function openSavingTransfer(id) {
  const source = state.savings.find(row => row.id === id);
  if (!source) return;
  transferringSavingId = id;
  $('#savingTransferSource').textContent = 'Z fondu ' + source.name + ' · dostupné ' + money(savingTotal(source));
  $('#savingTransferAmount').value = '';
  $('#savingTransferError').textContent = '';
  $('#savingTransferNewName').value = '';
  $('#savingTransferDestination').innerHTML = state.savings.filter(row => row.id !== id).map(row => '<option value="' + esc(row.id) + '">' + esc(row.name) + '</option>').join('') + '<option value="__new__">＋ Vytvoriť nový fond / cieľ</option>';
  if (!state.savings.some(row => row.id !== id)) $('#savingTransferDestination').value = '__new__';
  updateSavingTransferDestination();
  showDialog('#savingTransferDialog');
}
$('#savingTransferBtn').onclick=()=>{if(editingSavingId)openSavingTransfer(editingSavingId);};
$('#savingContributionBtn').onclick=()=>{
 const saving=state.savings.find(row=>row.id===editingSavingId);if(!saving)return;
 const input=$('#savingContributionMonth');
 input.dataset.monthKey=monthKey(currentMonth);
 input.value=monthName(currentMonth).replace(/^./,letter=>letter.toLocaleUpperCase('sk-SK'));
 $('#savingContributionSource').textContent='Fond: '+saving.name;
 $('#savingContributionAmount').value='';
 $('#savingContributionNote').value='';
 $('#savingContributionError').textContent='';
 showDialog('#savingContributionDialog');
};
$('#savingContributionForm').onsubmit=event=>{
 event.preventDefault();
 const saving=state.savings.find(row=>row.id===editingSavingId);
 const month=$('#savingContributionMonth').dataset.monthKey||'';
 const amount=Math.round((Number($('#savingContributionAmount').value)||0)*100)/100;
 const note=$('#savingContributionNote').value.trim();
 if(!saving||!/^\d{4}-\d{2}$/.test(month)||!Number.isFinite(amount)||amount<=0){
  $('#savingContributionError').textContent='Vyber mesiac a zadaj platnú sumu vkladu.';
  return;
 }
 saving.contributions ||= [];
 saving.contributions.push({id:uid(),month,amount,type:'contribution',note,createdAt:new Date().toISOString()});
 closeDialogs();
 save();
};
$('#savingTransferDestination').onchange = updateSavingTransferDestination;
$('#savingWithdrawBtn').onclick=()=>{
 const saving=state.savings.find(row=>row.id===editingSavingId);if(!saving)return;
 $('#savingWithdrawSource').textContent='Z fondu '+saving.name+' · dostupné '+money(savingTotal(saving));
 $('#savingWithdrawAmount').value='';
 $('#savingWithdrawPurpose').value='';
 $('#savingWithdrawError').textContent='';
 showDialog('#savingWithdrawDialog');
};
$('#savingWithdrawForm').onsubmit=event=>{
 event.preventDefault();
 const saving=state.savings.find(row=>row.id===editingSavingId);
 const amount=Math.round((Number($('#savingWithdrawAmount').value)||0)*100)/100;
 const purpose=$('#savingWithdrawPurpose').value.trim();
 if(!saving||!Number.isFinite(amount)||amount<=0||amount>savingTotal(saving)+0.000001){
  $('#savingWithdrawError').textContent='Zadaj platnú sumu, ktorá nepresahuje aktuálny zostatok fondu.';
  return;
 }
 if(!purpose){$('#savingWithdrawError').textContent='Doplň účel výberu.';return;}
 saving.contributions ||= [];
 saving.contributions.push({id:uid(),month:monthKey(currentMonth),amount:-amount,type:'withdrawal',note:purpose,createdAt:new Date().toISOString()});
 $('#savingWithdrawError').textContent='';
 closeDialogs();
 save();
};

$('#savingTransferForm').onsubmit = event => {
  event.preventDefault();
  const source = state.savings.find(row => row.id === transferringSavingId);
  const amount = Math.round((Number($('#savingTransferAmount').value) || 0) * 100) / 100;
  const destinationValue = $('#savingTransferDestination').value;
  const newName = $('#savingTransferNewName').value.trim();
  if (!source || !Number.isFinite(amount) || amount <= 0 || amount > savingTotal(source) + 0.000001) { $('#savingTransferError').textContent = 'Zadaj platnú sumu, ktorá nepresahuje aktuálny zostatok fondu.'; return; }
  $('#savingTransferError').textContent = '';
  if (destinationValue === '__new__' && !newName) return;
  const destination = destinationValue === '__new__' ? null : state.savings.find(row => row.id === destinationValue);
  if (destinationValue !== '__new__' && !destination) return;
  const month = monthKey(currentMonth);
  source.contributions ||= [];
  const createdAt = new Date().toISOString();
  let target = destination;
  if (!target) { target = { id: uid(), name: newName, balance: 0, monthly: 0, contributions: [] }; state.savings.push(target); }
  target.contributions ||= [];
  source.contributions.push({ id: uid(), month, amount: -amount, type: 'transfer', createdAt, relatedSavingId: target.id });
  target.contributions.push({ id: uid(), month, amount, type: 'transfer', createdAt, relatedSavingId: source.id });
  transferringSavingId = null;
  closeDialogs();
  save();
};
function openSaving(id) {
  editingSavingId = id || null; const item = id ? state.savings.find(row => row.id === id) : null;
  $('#savingDialogTitle').textContent = item ? 'Upraviť sporenie' : 'Pridať sporenie alebo investíciu';
  $('#savingName').value = item?.name || ''; setMoneyInput($('#savingBalance'), item?.balance); setMoneyInput($('#savingMonthly'), item?.monthly);
  $('#savingInitialTotal').textContent = item ? money(item.balance) : money(0);
  $('#savingCurrentTotal').textContent = item ? money(savingTotal(item)) : money(0);
  $('#savingActionGrid').classList.toggle('hidden', !item);
  $('#savingTransferBtn').classList.toggle('hidden', !item);
  $('#savingContributionBtn').classList.toggle('hidden', !item);
  $('#savingReportBtn').classList.toggle('hidden', !item);
  $('#savingWithdrawBtn').classList.toggle('hidden', !item);
  $('#savingContributionFields').classList.toggle('hidden', !item); $('#deleteSavingBtn').classList.toggle('hidden', !item); showDialog('#savingDialog');
}
$('#addRegularBtn').onclick = () => openRegular();
$('#addReminderBtn').onclick = () => openReminder();
let pendingNotificationDraft = null;
function saveReminderDraft(draft) {
  const item = {
    name: draft.name, amount: Number(draft.amount) || 0, frequency: draft.frequency || 'Jednorazovo',
    date: draft.date, kind: 'reminder', include: false, note: draft.note,
    notify: Boolean(draft.notifyDate),
    notifyDate: draft.notifyDate || '',
    notifyTime: draft.notifyTime || '09:00',
    notifyRepeat: Boolean(draft.notifyRepeat)
  };
  if (draft.id) Object.assign(state.regular.find(row => row.id === draft.id), item);
  else state.regular.push({ id: uid(), ...item });
  editingRegularId = null;
  $('#reminderForm').reset();
  closeDialogs();
  save();
}
async function saveRegularPaymentDraft(draft) {
  const item = {
    name: draft.name, amount: Number(draft.amount) || 0, frequency: draft.frequency,
    date: draft.date || null, kind: 'payment', include: Boolean(draft.include), note: draft.note || '',
    notify: Boolean(draft.notify),
    notifyDate: draft.notify && !draft.date ? '2000-01-' + String(draft.notifyDay).padStart(2, '0') : null,
    notifyTime: draft.notifyTime || '09:00',
    notifyDaysBefore: Math.max(0, Math.min(30, Number(draft.notifyDaysBefore) || 0)),
    notifyRepeat: Boolean(draft.notifyRepeat)
  };
  const existingItem = draft.id ? state.regular.find(row => row.id === draft.id && row.kind === 'payment') : null;
  const disablingNotification = Boolean(existingItem && !item.notify);
  if (disablingNotification) {
    const { error } = await supabase.from('regular_payment_events')
      .update({ snoozed_until: null, snooze_count: 0 })
      .eq('regular_item_id', existingItem.id)
      .not('snoozed_until', 'is', null);
    if (error) {
      alert('Odložené upozornenie sa nepodarilo zrušiť. ' + (error.message || 'Skús to znova.'));
      return;
    }
    state.paymentEvents = state.paymentEvents.map(row => row.regularItemId === existingItem.id
      ? { ...row, snoozedUntil: null, snoozeCount: 0 }
      : row);
  }
  const paidEventToClear = disablingNotification
    ? currentMonthPaidPaymentEvent(existingItem) || paymentEventFor(existingItem.id, nextPaymentDate(existingItem))
    : null;
  if (existingItem) Object.assign(existingItem, item);
  else state.regular.push({ id: uid(), ...item });
  if (existingItem && paidEventToClear?.paidAt) {
    activePaymentReminder = { itemId: existingItem.id, dueDate: paidEventToClear.dueDate };
    try {
      await savePaymentEvent({ paid_at: null, paid_by: null });
    } catch (error) {
      alert('Stav zaplatenia sa nepodarilo zrušiť. ' + (error.message || 'Skús to znova.'));
      return;
    } finally {
      activePaymentReminder = null;
    }
  }
  editingRegularId = null;
  $('#regularForm').reset();
  closeDialogs();
  save();
}
async function savePendingNotificationDraft() {
  const pending = pendingNotificationDraft;
  pendingNotificationDraft = null;
  if (!pending) return;
  if (pending.kind === 'reminder') saveReminderDraft(pending.draft);
  else if (pending.kind === 'payment') await saveRegularPaymentDraft(pending.draft);
}
$('#reminderForm').onsubmit = async event => {
  event.preventDefault();
  const draft = {
    id: editingRegularId,
    name: $('#reminderName').value.trim(),
    amount: $('#reminderAmount').value,
    date: getDateInput($('#reminderDate')),
    note: $('#reminderNote').value.trim(),
    frequency: $('#reminderFrequency').value,
    notifyRepeat: $('#reminderNotifyRepeat').checked,
    notifyDate: $('#reminderNotifyDate').dataset.date || '',
    notifyTime: $('#reminderNotifyDate').dataset.time || '09:00'
  };
  if ($('#reminderNotify').checked && draft.notifyDate) {
    pendingNotificationDraft = { kind: 'reminder', draft };
    if (!notificationPromptSkipped && !await isPushActiveOnThisDevice()) {
      $('#pushPromptDialog h2').textContent = 'Upozornenia nie sú aktívne';
      $('#pushPromptMessage').textContent = 'Notifikácie si môžeš zapnúť neskôr v Nastavenia → Upozornenia, alebo ich aktivovať hneď tlačidlom nižšie pre toto zariadenie.';
      showDialog('#pushPromptDialog');
      return;
    }
    notificationPromptSkipped = false;
    await savePendingNotificationDraft();
    return;
  }
  saveReminderDraft(draft);
};
let notificationPromptContinue = null;
let notificationPromptSkipped = false;
$('#pushPromptEnableBtn').onclick = async () => {
  const button = $('#pushPromptEnableBtn');
  button.disabled = true;
  try {
    if (!await requestReminderPermission()) {
      $('#pushPromptMessage').textContent = 'Notifikácie sa nepodarilo aktivovať. Upozornenie si môžeš nastaviť aj tak a neskôr ich zapnúť v Nastavenia → Upozornenia.';
      return;
    }
    const continueEditing = notificationPromptContinue;
    notificationPromptContinue = null;
    notificationPromptSkipped = false;
    $('#pushPromptDialog').close();
    if (continueEditing) continueEditing();
    else await savePendingNotificationDraft();
  } finally {
    button.disabled = false;
  }
};
$('#pushPromptLaterBtn').onclick = () => {
  const continueEditing = notificationPromptContinue;
  notificationPromptContinue = null;
  notificationPromptSkipped = Boolean(continueEditing);
  if (continueEditing) {
    $('#pushPromptDialog').close();
    continueEditing();
  } else {
    void savePendingNotificationDraft();
  }
};
$('#addSavingBtn').onclick = () => openSaving();
$('#creditCardSettled').onchange = event => { state.creditCardSettled[monthKey(currentMonth)] = event.target.checked; save(); };
$('#creditCardLimitBtn').onclick = () => {
  setMoneyInput($('#creditCardLimitInput'), state.creditCardLimit);
  showDialog('#creditCardLimitDialog');
};
$('#creditCardSettled').onchange = event => { state.creditCardSettled[monthKey(currentMonth)] = event.target.checked; save(); };
$('#creditCardLimitForm').onsubmit = event => {
  event.preventDefault();
  const amount = Number($('#creditCardLimitInput').value);
  if (!Number.isFinite(amount) || amount < 0) return;
  state.creditCardLimit = amount; closeDialogs(); save();
};

$$('.nav-btn').forEach(button => button.onclick = () => openPage(button.dataset.page));
$$('[data-open-page]').forEach(button => button.onclick = () => openPage(button.dataset.openPage));
$('#deleteRegularBtn').onclick = () => { if (!editingRegularId || !confirm('Naozaj odstrániť túto platbu?')) return; state.regular = state.regular.filter(row => row.id !== editingRegularId); editingRegularId = null; closeDialogs(); save(); };
$('#deleteReminderBtn').onclick = () => { if (!editingRegularId || !confirm('Naozaj odstrániť tento termín?')) return; state.regular = state.regular.filter(row => row.id !== editingRegularId); editingRegularId = null; closeDialogs(); save(); };
$('#deleteSavingBtn').onclick = () => { if (!editingSavingId || !confirm('Naozaj odstrániť toto sporenie?')) return; state.savings = state.savings.filter(row => row.id !== editingSavingId); editingSavingId = null; closeDialogs(); save(); };
$('#deleteAllocationBtn').onclick = () => { if (!editingAllocationId || !confirm('Naozaj odstrániť toto rozdelenie?')) return; state.allocations.items = state.allocations.items.filter(item => item.id !== editingAllocationId); editingAllocationId = null; closeDialogs(); save(); };
$('#allocationForm').onsubmit = event => { event.preventDefault(); const item = { name: $('#allocationName').value.trim(), amount: Number($('#allocationAmount').value) || 0 }; state.allocations.items ||= []; if (editingAllocationId) Object.assign(state.allocations.items.find(row => row.id === editingAllocationId), item); else state.allocations.items.push({ id: uid(), ...item }); editingAllocationId = null; event.target.reset(); closeDialogs(); save(); };
$('#addIncomeBtn').onclick = () => openIncome();
$('#confirmIncomeMonthBtn').onclick = () => {
  const entry = activeIncomeEntry();
  entry.confirmed = true;
  save();
};
$$('[data-close]').forEach(button => button.onclick = () => button.closest('dialog')?.close());

$('#expenseForm').onsubmit = event => {
  event.preventDefault();
  const expense = {
    date: getDateInput($('#expenseDate')), description: $('#expenseDescription').value.trim(),
    amount: Number($('#expenseAmount').value), categoryId: $('#expenseCategory').value,
    creditCard: $('#expenseCreditCard').checked
  };
  if (editingExpenseId) {
    Object.assign(state.expenses.find(row => row.id === editingExpenseId), expense);
  } else {
    state.expenses.push({ id: uid(), createdAt: new Date().toISOString(), ...expense });
  }
  editingExpenseId = null;
  event.target.reset(); closeDialogs(); save();
};
$('#deleteCategoryBtn').onclick = () => {
  if (!editingCategoryId || !confirm('Naozaj odstrániť túto kategóriu? Výdavky zostanú zachované bez kategórie.')) return;
  state.categories = state.categories.filter(category => category.id !== editingCategoryId);
  editingCategoryId = null; closeDialogs(); save();
};
$('#categoryForm').onsubmit = event => {
  event.preventDefault();
  const category = { name: $('#categoryName').value.trim(), budget: Number($('#categoryBudget').value) || 0, icon: selectedCategoryIcon || 'wallet' };
  if (editingCategoryId) Object.assign(categoryById(editingCategoryId), category);
  else state.categories.push({ id: uid(), ...category });
  editingCategoryId = null; event.target.reset(); closeDialogs(); save();
};
function updatePaymentRepeatHint() {
  const frequency = $('#regularFrequency').value || 'Mesačne';
  const enabled = $('#regularNotifyRepeat').checked;
  $('#regularNotifyRepeatHint').classList.toggle('hidden', !enabled);
  $('#regularNotifyRepeatHint').textContent = enabled ? 'Opakuje sa podľa periodicity platby: ' + frequency : '';
}
$('#regularNotifyRepeat').onchange = updatePaymentRepeatHint;
$('#regularFrequency').onchange = () => { updateRegularNotificationUI(); updatePaymentRepeatHint(); };
function updateRegularNotificationUI() {
  const enabled = $('#regularNotify').checked;
  const dueDate = getDateInput($('#regularDate'));
  const day = $('#regularNotifyDay').value || '10';
  const time = $('#regularNotifyTime').value || '09:00';
  const daysBefore = Math.max(0, Math.min(30, Number($('#regularNotifyDaysBefore').value) || 0));
  const notifyDate = dueDate ? addDaysToISO(dueDate, -daysBefore) : '';
  $('#regularNotifyStatus').classList.toggle('hidden', !enabled);
  $('#regularNotifyLabel').textContent = dueDate ? 'Upozornenie na splatnosť' : 'Mesačné upozornenie';
  $('#regularNotifyDayField').classList.toggle('hidden', Boolean(dueDate));
  $('#regularNotifyOffsetField').classList.toggle('hidden', !dueDate);
  $('#regularNotifyStatusText').textContent = dueDate
    ? `${formatDate(notifyDate)} · ${time}`
    : `Každý mesiac ${day}. · ${time}`;
  $('#regularNotifyDayLabel').textContent = day + '. deň v mesiaci';
  $('#regularNotifyTimeLabel').textContent = time;
}
$('#regularNotify').onchange = async () => {
  updateRegularNotificationUI();
  if (!$('#regularNotify').checked) {
    $('#regularNotifyOptions').classList.add('hidden');
    notificationPromptSkipped = false;
    return;
  }
  if (!await isPushActiveOnThisDevice()) {
    notificationPromptContinue = openRegularNotifyDatePicker;
    $('#pushPromptDialog h2').textContent = 'Upozornenia nie sú aktívne';
    $('#pushPromptMessage').textContent = 'Notifikácie si môžeš zapnúť neskôr v Nastavenia → Upozornenia, alebo ich aktivovať hneď tlačidlom nižšie pre toto zariadenie.';
    showDialog('#pushPromptDialog');
    return;
  }
  openRegularNotifyDatePicker();
};
let pendingRegularNotifyTime = false;
function openRegularNotifyDatePicker() {
  const dueDate = getDateInput($('#regularDate'));
  const day = Math.min(31, Math.max(1, Number($('#regularNotifyDay').value || 10)));
  const initialDate = dueDate
    ? addDaysToISO(dueDate, -Math.max(0, Math.min(30, Number($('#regularNotifyDaysBefore').value) || 0)))
    : localDateISO(new Date(today.getFullYear(), today.getMonth(), day));
  const proxy = {
    dataset: { isoDate: initialDate },
    value: initialDate,
    dispatchEvent() {
      const selectedDate = this.dataset.isoDate;
      if (dueDate) {
        const [dueYear, dueMonth, dueDay] = dueDate.split('-').map(Number);
        const [selectedYear, selectedMonth, selectedDay] = selectedDate.split('-').map(Number);
        const dayDifference = Math.round((Date.UTC(dueYear, dueMonth - 1, dueDay) - Date.UTC(selectedYear, selectedMonth - 1, selectedDay)) / 86400000);
        $('#regularNotifyDaysBefore').value = String(Math.max(0, Math.min(30, dayDifference)));
      } else {
        $('#regularNotifyDay').value = String(Math.min(31, Math.max(1, Number(selectedDate.slice(-2)) || 10)));
      }
      updateRegularNotificationUI();
      pendingRegularNotifyTime = true;
      $('#reminderTimeInput').value = $('#regularNotifyTime').value || '09:00';
      showDialog('#reminderTimeDialog');
    }
  };
  openCalendar(proxy);
}
$('#regularNotifyStatus').onclick = () => {
  if ($('#regularNotify').checked) openRegularNotifyDatePicker();
};
$('#regularNotifyTime').onchange = updateRegularNotificationUI;
$('#regularNotifyDay').onchange = updateRegularNotificationUI;
$('#regularNotifyDaysBefore').onchange = updateRegularNotificationUI;
$('#regularNotifyDayPicker').onclick = openRegularNotifyDatePicker;
$('#regularNotifyTimePicker').onclick = () => {
  pendingRegularNotifyTime = true;
  $('#reminderTimeInput').value = $('#regularNotifyTime').value || '09:00';
  showDialog('#reminderTimeDialog');
};
$('#regularDate').addEventListener('change', updateRegularNotificationUI);
$('#regularForm').onsubmit = async event => {
  event.preventDefault();
  const paymentDate = getDateInput($('#regularDate'));
  const draft = {
    id: editingRegularId,
    name: $('#regularName').value.trim(),
    amount: $('#regularAmount').value,
    frequency: $('#regularFrequency').value,
    date: paymentDate,
    include: $('#regularInclude').checked,
    note: $('#regularNote').value.trim(),
    notify: $('#regularNotify').checked,
    notifyDay: Number($('#regularNotifyDay').value || 10),
    notifyDaysBefore: Number($('#regularNotifyDaysBefore').value || 0),
    notifyRepeat: $('#regularNotifyRepeat').checked,
    notifyTime: $('#regularNotifyTime').value || '09:00'
  };
  if (draft.notify) {
    pendingNotificationDraft = { kind: 'payment', draft };
    if (!notificationPromptSkipped && !await isPushActiveOnThisDevice()) {
      $('#pushPromptDialog h2').textContent = 'Upozornenia nie sú aktívne';
      $('#pushPromptMessage').textContent = 'Notifikácie si môžeš zapnúť neskôr v Nastavenia → Upozornenia, alebo ich aktivovať hneď tlačidlom nižšie pre toto zariadenie.';
      showDialog('#pushPromptDialog');
      return;
    }
    notificationPromptSkipped = false;
    await savePendingNotificationDraft();
    return;
  }
  await saveRegularPaymentDraft(draft);
};
$('#savingForm').onsubmit = event => {
  event.preventDefault(); const item = { name: $('#savingName').value.trim(), balance: Number($('#savingBalance').value) || 0, monthly: Number($('#savingMonthly').value) || 0 };
  if (editingSavingId) { const saving = state.savings.find(row => row.id === editingSavingId); Object.assign(saving, item); saving.contributions ||= []; }
  else state.savings.push({ id: uid(), ...item, contributions: [] });
  editingSavingId = null; event.target.reset(); closeDialogs(); save();
};
$('#incomeForm').onsubmit = event => {
  event.preventDefault();
  const name = $('#incomeName').value.trim();
  const amountValue = $('#incomeAmount').value.trim();
  const message = $('#incomeFormMessage');
  message.classList.add('hidden');
  message.textContent = '';
  if (!name || !amountValue || !Number.isFinite(Number(amountValue)) || Number(amountValue) <= 0) {
    message.textContent = !name ? 'Zadaj názov zdroja príjmu.' : 'Zadaj mesačnú sumu vyššiu ako 0 €.';
    message.classList.remove('hidden');
    if (!name) $('#incomeName').focus(); else $('#incomeAmount').focus();
    return;
  }
  const item = { name, amount: Number(amountValue) };
  const entry = activeIncomeEntry();
  if (editingIncomeId) Object.assign(entry.items.find(row => row.id === editingIncomeId), item);
  else entry.items.push({ id: uid(), ...item });
  editingIncomeId = null; event.target.reset(); closeDialogs(); save();
};

$$('[data-scope]').forEach(button => button.onclick = () => {
  $$('[data-scope]').forEach(item => item.classList.toggle('selected', item === button));
  scope = button.dataset.scope; render();
});
function changeMonth(delta) { currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + delta, 1); render(); }
$('#prevMonth').onclick = () => changeMonth(-1);
$('#nextMonth').onclick = () => changeMonth(1);
$('#monthLabel').onclick = event => { event.preventDefault(); event.stopPropagation(); openMonthPicker(); };
/* Navigation is handled by openPage above. */
$('#showAllTransactions').onclick = () => {
  $('#showAllTransactions').dataset.expanded = $('#showAllTransactions').dataset.expanded !== 'true' ? 'true' : 'false';
  renderTransactions();
};
const syncOverviewActionButtonWidths = () => {
  const referenceButton = $('#addExpenseBtn');
  if (!referenceButton || !referenceButton.getClientRects().length) return;
  const width = `${referenceButton.getBoundingClientRect().width}px`;
  ['#addCategoryBtn', '#addIncomeBtn', '#addIncomeSavingBtn'].forEach(selector => {
    const button = $(selector);
    if (button) button.style.width = width;
  });
};
syncOverviewActionButtonWidths();
window.addEventListener('resize', syncOverviewActionButtonWidths);
window.addEventListener('load', syncOverviewActionButtonWidths);
if (document.fonts?.ready) document.fonts.ready.then(syncOverviewActionButtonWidths);

$('#themeSelect').value = localStorage.getItem(THEME_STORAGE_KEY) || 'light';
$('#themeSelect').onchange = event => {
  const choice = event.target.value;
  localStorage.setItem(THEME_STORAGE_KEY, choice);
  applyTheme(choice);
};
$('#themePickerButton').onclick = () => {
  const menu = $('#themePickerMenu');
  const opening = menu.classList.contains('hidden');
  menu.classList.toggle('hidden', !opening);
  $('#themePickerButton').setAttribute('aria-expanded', String(opening));
};
$$('#themePickerMenu [data-theme-choice]').forEach(option => {
  option.onclick = () => {
    const choice = option.dataset.themeChoice;
    $('#themeSelect').value = choice;
    localStorage.setItem(THEME_STORAGE_KEY, choice);
    applyTheme(choice);
    $('#themePickerMenu').classList.add('hidden');
    $('#themePickerButton').setAttribute('aria-expanded', 'false');
  };
});
document.addEventListener('click', event => {
  if (!$('#themePicker')?.contains(event.target)) {
    $('#themePickerMenu')?.classList.add('hidden');
    $('#themePickerButton')?.setAttribute('aria-expanded', 'false');
  }
});

$('#togglePasswordFields').addEventListener('click', () => {
  const fields = $('#passwordFields');
  const opening = fields.classList.contains('hidden');
  fields.classList.toggle('hidden', !opening);
  $('#togglePasswordFields').setAttribute('aria-expanded', String(opening));
  $('#togglePasswordFields').textContent = opening ? 'Zrušiť zmenu hesla' : 'Zmeniť heslo';
  if (opening) $('#settingsCurrentPassword').focus();
});
$('#toggleRegular').onchange = event => {
  localStorage.setItem('expenses-show-regular', event.target.checked);
  $('.nav-btn[data-page="regular"]').classList.toggle('hidden', !event.target.checked);
};
$('#toggleSavings').onchange = event => {
  localStorage.setItem('expenses-show-savings', event.target.checked);
  $('.nav-btn[data-page="savings"]').classList.toggle('hidden', !event.target.checked);
};
$('#toggleReminders').onchange = event => {
  localStorage.setItem('expenses-show-reminders', event.target.checked);
  $('.nav-btn[data-page="reminders"]').classList.toggle('hidden', !event.target.checked);
};
$('#toggleCreditCard').onchange = event => {
  localStorage.setItem('expenses-show-credit-card', event.target.checked);
  render();
};
$('#toggleForecast').onchange = event => { localStorage.setItem('expenses-show-forecast', event.target.checked); render(); };
$('#toggleComparison').onchange = event => { localStorage.setItem('expenses-show-comparison', event.target.checked); render(); };

let calendarTarget=null;
let calendarViewDate=new Date(today.getFullYear(),today.getMonth(),1);
let calendarYearMode=false;
let calendarMonthOnly=false;
function openCalendar(input,monthOnly=false){
 calendarTarget=input;calendarMonthOnly=monthOnly;
 const monthValue=monthOnly?(input.dataset.monthKey||''):''; const isoValue=monthOnly?monthValue:(input.dataset.isoDate||''); const parsed=isoValue?new Date((monthOnly?isoValue+'-01':isoValue)+'T12:00:00'):new Date();
 calendarViewDate=new Date(parsed.getFullYear(),parsed.getMonth(),1);
 calendarYearMode=false;renderCalendar();showDialog('#calendarDialog');
}
function renderCalendar(){
 const names=Array.from({length:12},(_,i)=>new Intl.DateTimeFormat('sk-SK',{month:'long'}).format(new Date(2026,i,1)));
 $('#calendarMonthLabel').textContent=new Intl.DateTimeFormat('sk-SK',{month:'long',year:'numeric'}).format(calendarViewDate).replace(/^./,letter=>letter.toLocaleUpperCase('sk-SK'));
 $('#calendarYearLabel').textContent=calendarViewDate.getFullYear();
 const showMonthGrid=calendarYearMode||calendarMonthOnly;
 $('#calendarYearPicker').classList.toggle('hidden',!showMonthGrid);
 $('#calendarDaysView').classList.toggle('hidden',showMonthGrid);
 if(showMonthGrid){
  $('#calendarMonthGrid').innerHTML=names.map((n,i)=>'<button type="button" data-calendar-month="'+i+'" class="'+(i===calendarViewDate.getMonth()?'selected':'')+'">'+n.slice(0,3)+'</button>').join('');
  $$('#calendarMonthGrid [data-calendar-month]').forEach(b=>b.onclick=()=>{calendarViewDate.setMonth(Number(b.dataset.calendarMonth));if(calendarMonthOnly){calendarTarget.dataset.monthKey=monthKey(calendarViewDate);calendarTarget.value=monthName(calendarViewDate).replace(/^./, letter => letter.toLocaleUpperCase('sk-SK'));calendarTarget.dispatchEvent(new Event('change',{bubbles:true}));$('#calendarDialog').close();}else{calendarYearMode=false;renderCalendar();}});
  return;
 }
 const first=new Date(calendarViewDate.getFullYear(),calendarViewDate.getMonth(),1),offset=(first.getDay()+6)%7,days=new Date(calendarViewDate.getFullYear(),calendarViewDate.getMonth()+1,0).getDate(),prev=new Date(calendarViewDate.getFullYear(),calendarViewDate.getMonth(),0).getDate(),selected=calendarTarget.dataset?.isoDate||calendarTarget.value||'',cells=[];
 for(let i=0;i<42;i++){
  let d,muted=false;
  if(i<offset){d=new Date(calendarViewDate.getFullYear(),calendarViewDate.getMonth()-1,prev-offset+i+1);muted=true;}
  else if(i>=offset+days){d=new Date(calendarViewDate.getFullYear(),calendarViewDate.getMonth()+1,i-offset-days+1);muted=true;}
  else d=new Date(calendarViewDate.getFullYear(),calendarViewDate.getMonth(),i-offset+1);
  const iso=localDateISO(d);
  cells.push('<button type="button" data-calendar-date="'+iso+'" class="'+(muted?'muted-day ':'')+(selected===iso?'selected':'')+'">'+d.getDate()+'</button>');
 }
 $('#calendarDays').innerHTML=cells.join('');
 $$('#calendarDays [data-calendar-date]').forEach(b=>b.onclick=()=>{const selectedDate=b.dataset.calendarDate;$('#calendarDialog').close();if(calendarTarget.dataset){calendarTarget.dataset.isoDate=selectedDate;calendarTarget.value=formatDate(selectedDate);}else{calendarTarget.value=selectedDate;}calendarTarget.dispatchEvent?.(new Event('change',{bubbles:true}));});
}
$('#calendarMonthLabel').onclick=()=>{calendarYearMode=!calendarYearMode;renderCalendar();};
$('#calendarPrev').onclick=()=>{calendarViewDate.setMonth(calendarViewDate.getMonth()-1);renderCalendar();};
$('#calendarNext').onclick=()=>{calendarViewDate.setMonth(calendarViewDate.getMonth()+1);renderCalendar();};
$('#calendarYearPrev').onclick=()=>{calendarViewDate.setFullYear(calendarViewDate.getFullYear()-1);renderCalendar();};
$('#calendarYearNext').onclick=()=>{calendarViewDate.setFullYear(calendarViewDate.getFullYear()+1);renderCalendar();};
['expenseDate','regularDate','reminderDate'].forEach(id=>{const input=$('#'+id);input.readOnly=true;input.onclick=()=>openCalendar(input);});
$('#savingContributionMonth').onclick=()=>openCalendar($('#savingContributionMonth'),true);
function openMonthPicker(){
 const proxy={dataset:{isoDate:monthKey(currentMonth)+'-01'},value:monthKey(currentMonth)+'-01',set value(v){currentMonth=new Date(this.dataset.isoDate+'T12:00:00');render();},dispatchEvent(){}};
 openCalendar(proxy);
}
$('#savingReportBtn').onclick=()=>{
 const saving=state.savings.find(row=>row.id===editingSavingId);if(!saving)return;
 const entries=[...(saving.contributions||[])].sort((a,b)=>{
  const at=Date.parse(a.createdAt||''), bt=Date.parse(b.createdAt||'');
  if(Number.isFinite(at)&&Number.isFinite(bt)) return bt-at;
  if(Number.isFinite(at)) return -1;
  if(Number.isFinite(bt)) return 1;
  return b.month.localeCompare(a.month);
 });
 const pageSize=6;
 let visibleCount=pageSize;
 $('#savingReportTitle').textContent='Výpis – '+saving.name;
 const renderEntries=()=>{
  const rows=entries.slice(0,visibleCount).map(e=>'<button type="button" class="report-row report-row-button" data-saving-entry="'+esc(e.id)+'"><span>'+new Intl.DateTimeFormat('sk-SK',{month:'long',year:'numeric'}).format(new Date(e.month+'-01T12:00:00')).replace(/^./, letter => letter.toLocaleUpperCase('sk-SK'))+'<small>'+(e.type === 'transfer' ? 'Presun' : e.type === 'withdrawal' ? 'Výber' : 'Vklad')+'</small></span><strong>'+money(e.amount)+'</strong></button>').join('');
  const more=visibleCount<entries.length?'<div class="report-more"><button type="button" class="outline-btn" id="savingReportShowMore">Zobraziť ďalšie</button></div>':'';
  $('#savingReportContent').innerHTML='<div class="report-opening">Počiatočná suma<strong>'+money(saving.balance)+'</strong></div>'+(rows||'<p class="hint">Zatiaľ nemáš žiadne pohyby.</p>')+more+'<div class="report-total"><span>Počet pohybov: '+entries.length+'</span></div><div class="report-current"><span>Aktuálny stav</span><strong>'+money(savingTotal(saving))+'</strong></div>';
  $$('#savingReportContent [data-saving-entry]').forEach(button=>button.onclick=()=>{
   const entry=entries.find(item=>item.id===button.dataset.savingEntry);if(!entry)return;
   const isTransfer=entry.type==='transfer';
   const isWithdrawal=entry.type==='withdrawal';
   const related=entry.relatedSavingId?state.savings.find(item=>item.id===entry.relatedSavingId):state.savings.find(item=>item.id!==saving.id&&(item.contributions||[]).some(other=>other.type==='transfer'&&other.createdAt&&other.createdAt===entry.createdAt&&Math.abs(Number(other.amount)+Number(entry.amount))<0.000001));
   $('#savingEntryTitle').textContent=isTransfer?'Detail presunu':isWithdrawal?'Detail výberu':'Detail vkladu';
   $('#savingEntryType').textContent=isTransfer?'Presun medzi fondmi':isWithdrawal?'Výber':'Vklad';
   $('#savingEntryAmount').textContent=money(entry.amount);
   $('#savingEntryDate').textContent=entry.createdAt?new Intl.DateTimeFormat('sk-SK',{day:'2-digit',month:'long',year:'numeric'}).format(new Date(entry.createdAt)):'Dátum nie je evidovaný';
   $('#savingEntryTime').textContent=entry.createdAt?new Intl.DateTimeFormat('sk-SK',{hour:'2-digit',minute:'2-digit'}).format(new Date(entry.createdAt)):'Čas nie je evidovaný';
   $('#savingEntryRelatedWrap').classList.toggle('hidden',!isTransfer);
   $('#savingEntryRelatedLabel').textContent=entry.amount<0?'Presunuté do fondu':'Presunuté z fondu';
   $('#savingEntryRelated').textContent=related?.name||'Názov fondu nie je dostupný';
   $('#savingEntryPurposeWrap').classList.toggle('hidden',!isWithdrawal);
   $('#savingEntryPurpose').textContent=entry.note||'Účel nie je evidovaný';
   $('#savingEntryNoteWrap').classList.toggle('hidden',isWithdrawal||!entry.note?.trim());
   $('#savingEntryNote').textContent=entry.note||'';
   showDialog('#savingEntryDialog');
  });
  const showMore=$('#savingReportShowMore');
  if(showMore) showMore.onclick=()=>{visibleCount=Math.min(visibleCount+pageSize,entries.length);renderEntries();};
 };
 renderEntries();
 showDialog('#savingReportDialog');
};
$('#addIncomeSavingBtn').onclick=()=>openAllocation();


function base64UrlToUint8Array(value) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

async function registerPushWorker() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Tento prehliadač nepodporuje push upozornenia.');
  return navigator.serviceWorker.register('./sw.js');
}

async function subscribeToPush() {
  if (!currentUser || !householdId) throw new Error('Domácnosť ešte nie je načítaná.');
  const registration = await registerPushWorker();
  const { data, error } = await supabase.functions.invoke('expenses-push', { body: { action: 'public-key' } });
  if (error) throw error;
  if (!data?.publicKey) throw new Error('Nepodarilo sa načítať kľúč pre push upozornenia.');
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing || await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToUint8Array(data.publicKey)
  });
  const json = subscription.toJSON();
  const { error: saveError } = await supabase.functions.invoke('expenses-push', {
    body: { action: 'subscribe', subscription: json }
  });
  if (saveError) throw saveError;
}

async function isPushActiveOnThisDevice() {
  if (!('Notification' in window) || Notification.permission !== 'granted' ||
      !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return false;
    return Boolean(await registration.pushManager.getSubscription());
  } catch (error) {
    console.warn('Could not verify push subscription:', error);
    return false;
  }
}

async function requestReminderPermission() {
  if (!('Notification' in window)) { $('#pushSettingsMessage').textContent = 'Tento prehliadač nepodporuje push upozornenia.'; return false; }
  if (Notification.permission === 'default') {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') { $('#pushSettingsMessage').textContent = 'Povolenie upozornení nebolo udelené.'; return false; }
  } else if (Notification.permission !== 'granted') {
    $('#pushSettingsMessage').textContent = 'Upozornenia sú v prehliadači zablokované. Povoľ ich v nastaveniach oprávnení tejto stránky.';
    return false;
  }
  try {
    await subscribeToPush();
    $('#pushSettingsMessage').textContent = 'Upozornenia sú aktívne na tomto zariadení.';
    pushNotificationsEnabled = true;
    $('#pushSettingsButton').textContent = 'Vypnúť upozornenia';
    return true;
  } catch (error) {
    console.error('Push subscription failed:', error);
    $('#pushSettingsMessage').textContent = 'Upozornenia sa nepodarilo aktivovať. ' + (error.message || 'Skontroluj nastavenia prehliadača.');
    return false;
  }
}
async function disablePushNotifications() {
  const button = $('#pushSettingsButton'), message = $('#pushSettingsMessage');
  button.disabled = true;
  try {
    const registration = await registerPushWorker();
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      const { error } = await supabase.functions.invoke('expenses-push', {
        body: { action: 'unsubscribe', endpoint: subscription.endpoint }
      });
      if (error) throw error;
      await subscription.unsubscribe();
    }
    pushNotificationsEnabled = false;
    button.textContent = 'Zapnúť upozornenia';
    message.textContent = 'Upozornenia sú vypnuté na tomto zariadení.';
  } catch (error) {
    message.textContent = 'Upozornenia sa nepodarilo vypnúť. ' + (error.message || 'Skús to znova.');
  } finally {
    button.disabled = false;
  }
}
async function refreshPushNotificationUI() {
  const button = $('#pushSettingsButton'), message = $('#pushSettingsMessage');
  button.disabled = true;
  if (!pushNotificationStatusLoaded) {
    button.textContent = 'Overujem stav…';
    message.textContent = 'Kontrolujem stav upozornení na tomto zariadení.';
  }
  try {
    pushNotificationsEnabled = false;
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      button.textContent = 'Nepodporované zariadenie';
      message.textContent = 'Tento prehliadač nepodporuje push upozornenia.';
      return;
    }
    if (Notification.permission === 'denied') {
      button.textContent = 'Povoliť v nastaveniach prehliadača';
      message.textContent = 'Upozornenia sú zablokované. Zmeň oprávnenie pre túto stránku v nastaveniach prehliadača a potom sa sem vráť.';
      return;
    }
    if (Notification.permission !== 'granted') {
      button.textContent = 'Zapnúť upozornenia';
      message.textContent = 'Upozornenia zatiaľ nie sú povolené na tomto zariadení.';
      return;
    }
    const registration = await registerPushWorker();
    if (await registration.pushManager.getSubscription()) {
      await subscribeToPush();
      pushNotificationsEnabled = true;
      button.textContent = 'Vypnúť upozornenia';
      message.textContent = 'Upozornenia sú aktívne na tomto zariadení.';
    } else {
      button.textContent = 'Aktivovať na tomto zariadení';
      message.textContent = 'Povolenie prehliadača je udelené, ale zariadenie ešte nie je zaregistrované.';
    }
  } catch (error) {
    button.textContent = Notification.permission === 'granted' ? 'Aktivovať upozornenia' : 'Zapnúť upozornenia';
    message.textContent = error.message || 'Stav upozornení sa nepodarilo overiť.';
  } finally {
    pushNotificationStatusLoaded = true;
    button.disabled = false;
  }
}
$('#pushSettingsButton').onclick = () => {
  if (pushNotificationsEnabled) void disablePushNotifications();
  else void requestReminderPermission();
};
let pendingReminderNotifyDate = '';
function openReminderNotifyDatePicker() {
  const initialDate = $('#reminderNotifyDate').dataset.date || localDateISO();
  const input = {
    dataset: { isoDate: initialDate },
    value: initialDate,
    set value(value) { this._value = value; },
    dispatchEvent() {
      pendingReminderNotifyDate = this.dataset.isoDate;
      $('#reminderTimeInput').value = $('#reminderNotifyDate').dataset.time || '09:00';
      showDialog('#reminderTimeDialog');
    }
  };
  // Notification permission is managed centrally in Settings.
  openCalendar(input);
}
$('#reminderNotify').onchange = async () => {
  if ($('#reminderNotify').checked) {
    if (!await isPushActiveOnThisDevice()) {
      notificationPromptContinue = openReminderNotifyDatePicker;
      $('#pushPromptDialog h2').textContent = 'Upozornenia nie sú aktívne';
      $('#pushPromptMessage').textContent = 'Notifikácie si môžeš zapnúť neskôr v Nastavenia → Upozornenia, alebo ich aktivovať hneď tlačidlom nižšie pre toto zariadenie.';
      showDialog('#pushPromptDialog');
      return;
    }
    openReminderNotifyDatePicker();
  } else {
    notificationPromptSkipped = false;
    $('#reminderNotifyDate').dataset.date = '';
    $('#reminderNotifyDate').dataset.time = '';
    updateReminderNotificationUI();
  }
};
$('#reminderNotifyStatus').onclick = () => {
  if ($('#reminderNotify').checked) openReminderNotifyDatePicker();
};
$('#reminderTimeForm').onsubmit = event => {
  event.preventDefault();
  const selectedTime = $('#reminderTimeInput').value || '09:00';
  if (pendingRegularNotifyTime) {
    const regularTimeSelect = $('#regularNotifyTime');
    // A custom time selected in the shared time dialog must exist as an option
    // before assigning it to the recurring-payment select; otherwise the
    // browser clears the value and the save flow silently falls back to 09:00.
    if (![...regularTimeSelect.options].some(option => option.value === selectedTime)) {
      regularTimeSelect.add(new Option(selectedTime, selectedTime));
    }
    regularTimeSelect.value = selectedTime;
    pendingRegularNotifyTime = false;
    $('#reminderTimeDialog').close();
    updateRegularNotificationUI();
    return;
  }
  $('#reminderNotifyDate').dataset.date = pendingReminderNotifyDate;
  $('#reminderNotifyDate').dataset.time = selectedTime;
  $('#reminderNotify').checked = true;
  $('#reminderTimeDialog').close();
  updateReminderNotificationUI();
};
$('#cancelReminderTimeBtnAlt').onclick = () => $('#cancelReminderTimeBtn').click();
$('#cancelReminderTimeBtn').onclick = () => {
  $('#reminderTimeDialog').close();
  pendingRegularNotifyTime = false;
  if (!$('#reminderNotifyDate').dataset.date) $('#reminderNotify').checked = false;
  updateReminderNotificationUI();
};

// Initial render waits for authenticated household data.