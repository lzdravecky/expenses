import { test, expect } from '@playwright/test';
import { installSupabaseMock } from './helpers/supabase-mock.mjs';

async function openAuthenticatedApp(page) {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  return errors;
}

test('theme picker applies all supported themes and persists the selection', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);
  await page.locator('.settings-shortcut').click();
  await expect(page.locator('#settingsPage')).toHaveClass(/active/);

  await page.locator('#themePickerButton').click();
  await expect(page.locator('#themePickerMenu')).not.toHaveClass(/hidden/);
  await page.locator('#themePickerMenu [data-theme-choice="dark-green"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark-green');
  await expect(page.locator('#themeSelect')).toHaveValue('dark-green');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark-green');
  await page.locator('.settings-shortcut').click();
  await page.locator('#themePickerButton').click();
  await page.locator('#themePickerMenu [data-theme-choice="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#themePickerButton').click();
  await page.locator('#themePickerMenu [data-theme-choice="light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  expect(errors).toEqual([]);
});

test('calendar navigates between months and writes a selected date to its input', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);

  await page.locator('#addExpenseBtn').click();
  await expect(page.locator('#expenseDialog')).toBeVisible();
  await page.locator('#expenseDate').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();

  const initialMonth = await page.locator('#calendarMonthLabel').textContent();
  await page.locator('#calendarNext').click();
  await expect(page.locator('#calendarMonthLabel')).not.toHaveText(initialMonth);

  await page.locator('#calendarDays [data-calendar-date]:not(.muted-day)').first().click();
  await expect(page.locator('#calendarDialog')).not.toBeVisible();
  await expect(page.locator('#expenseDate')).not.toHaveValue('');

  await page.locator('#expenseDialog [data-close]').first().click();
  await expect(page.locator('#expenseDialog')).not.toBeVisible();
  expect(errors).toEqual([]);
});

test('main module dialogs open and close without browser errors', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);

  const dialogChecks = [
    { navigate: '.nav-btn[data-page="expenses"]', open: '#addCategoryBtn', dialog: '#categoryDialog' },
    { navigate: '.nav-btn[data-page="expenses"]', open: '#addExpenseBtn', dialog: '#expenseDialog' },
    { navigate: '.nav-btn[data-page="regular"]', open: '#addRegularBtn', dialog: '#regularDialog' },
    { navigate: '.nav-btn[data-page="savings"]', open: '#addSavingBtn', dialog: '#savingDialog' },
    { navigate: '.nav-btn[data-page="income"]', open: '#addIncomeBtn', dialog: '#incomeDialog' }
  ];

  for (const item of dialogChecks) {
    await page.locator(item.navigate).click();
    await page.locator(item.open).click();
    await expect(page.locator(item.dialog)).toBeVisible();
    await page.locator(item.dialog + ' [data-close]').first().click();
    await expect(page.locator(item.dialog)).not.toBeVisible();
  }

  expect(errors).toEqual([]);
});

test('calendar month picker switches to month selection and returns to day selection', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);

  await page.locator('.nav-btn[data-page="savings"]').click();
  await page.locator('#savingsList [data-edit-saving="saving-1"]').click();
  await expect(page.locator('#savingDialog')).toBeVisible();
  await page.locator('#savingContributionBtn').click();
  await expect(page.locator('#savingContributionDialog')).toBeVisible();
  await page.locator('#savingContributionMonth').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarMonthLabel').click();
  await expect(page.locator('#calendarYearPicker')).not.toHaveClass(/hidden/);
  await expect(page.locator('#calendarDaysView')).toHaveClass(/hidden/);
  await page.locator('#calendarYearPrev').click();
  await page.locator('#calendarYearNext').click();
  await expect(page.locator('#calendarYearLabel')).toBeVisible();

  expect(errors).toEqual([]);
});

test('investment deletion action matches regular payment and reminder controls', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);

  await page.locator('.nav-btn[data-page="savings"]').click();
  await page.locator('#savingsList [data-edit-saving="saving-1"]').click();
  await expect(page.locator('#savingDialog')).toBeVisible();
  await expect(page.locator('#deleteSavingBtn')).toHaveText('Odstrániť');
  await expect(page.locator('#deleteSavingBtn span')).toHaveCount(0);

  expect(errors).toEqual([]);
});


test('overview remaining balance is informational and does not navigate or scroll', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);
  await page.locator('.nav-btn[data-page="expenses"]').click();
  await page.locator('[data-scope="total"]').click();
  const balanceRow = page.locator('#totalBreakdown .total-breakdown-static');
  await expect(balanceRow).toBeVisible();
  await expect(balanceRow).toContainText('Zostatok');
  const before = await page.evaluate(() => ({ y: window.scrollY, page: document.querySelector('.page.active')?.id }));
  await balanceRow.click();
  const after = await page.evaluate(() => ({ y: window.scrollY, page: document.querySelector('.page.active')?.id }));
  expect(after.page).toBe(before.page);
  expect(after.y).toBe(before.y);
  expect(errors).toEqual([]);
});


test('income form shows an application message when monthly amount is missing', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);
  await page.locator('.nav-btn[data-page="income"]').click();
  await page.locator('#addIncomeBtn').click();
  await page.locator('#incomeName').fill('Prídavky na deti');
  await page.locator('#incomeForm button[type="submit"]').click();
  await expect(page.locator('#incomeFormMessage')).toHaveText('Zadaj mesačnú sumu vyššiu ako 0 €.');
  await expect(page.locator('#incomeDialog')).toBeVisible();
  expect(errors).toEqual([]);
});


test('monthly incomes are copied as an unconfirmed draft and only count after confirmation', async ({ page }) => {
  const errors = await openAuthenticatedApp(page);
  await page.locator('.nav-btn[data-page="income"]').click();
  await expect(page.locator('#incomeMonthNotice')).toBeVisible();

  await page.locator('#addIncomeBtn').click();
  await page.locator('#incomeName').fill('Prídavky na deti');
  await page.locator('#incomeAmount').fill('120');
  await page.locator('#incomeForm button[type="submit"]').click();
  await expect(page.locator('#incomeList')).toContainText('Prídavky na deti');
  await expect(page.locator('#incomeTotalSettings')).toContainText('0');

  await page.locator('#confirmIncomeMonthBtn').click();
  await expect(page.locator('#incomeMonthNotice')).toHaveClass(/hidden/);
  await expect(page.locator('#incomeTotalSettings')).toContainText('120');

  await page.locator('.nav-btn[data-page="expenses"]').click();
  await page.locator('#nextMonth').click();
  await page.locator('.nav-btn[data-page="income"]').click();
  await expect(page.locator('#incomeMonthNotice')).toBeVisible();
  await expect(page.locator('#incomeMonthNotice')).toContainText('prenesené');
  await expect(page.locator('#incomeList')).toContainText('Prídavky na deti');
  await expect(page.locator('#incomeTotalSettings')).toContainText('0');
  await page.locator('#confirmIncomeMonthBtn').click();
  await expect(page.locator('#incomeTotalSettings')).toContainText('120');

  expect(errors).toEqual([]);
});


test('reminder list uses only the bell state and reminder form uses the round notification switch', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'reminder-1',
      name: 'SLSP pozemok 3.69%',
      amount: 303.69,
      date: '2027-11-21',
      kind: 'reminder',
      include: true,
      note: '',
      notify: true,
      notify_date: '2026-12-23',
      notify_time: '09:00'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="reminders"]:visible').click();

  const row = page.locator('#reminderList [data-edit-reminder="reminder-1"]');
  await expect(row).toBeVisible();
  await expect(row).toContainText('21.11.2027');
  await expect(row).not.toContainText('Notifikácia:');
  await expect(row.locator('.reminder-notify-icon')).toHaveClass(/is-enabled/);
  await expect(row.locator('.reminder-notify-icon')).toHaveCSS('width', '20px');
  await expect(row.locator('.reminder-notify-icon')).toHaveCSS('height', '20px');
  await expect(row.locator('.reminder-notify-icon svg')).toHaveCSS('width', '20px');
  await expect(row.locator('.reminder-notify-icon svg')).toHaveCSS('height', '20px');

  await row.click();
  await expect(page.locator('#reminderDialog')).toBeVisible();
  await expect(page.locator('#reminderNotify')).toBeChecked();
  const toggle = page.locator('#reminderDialog .reminder-notification-switch');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveCSS('width', '40px');
  await expect(toggle).toHaveCSS('height', '40px');
  await expect(page.locator('#reminderNotifyStatus')).toBeVisible();
  await expect(page.locator('#reminderNotifyStatusText')).toContainText('23.12.2026');
});
