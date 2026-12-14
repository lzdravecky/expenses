import { test, expect } from '@playwright/test';
import { installSupabaseMock } from './helpers/supabase-mock.mjs';

async function boot(page) {
  await installSupabaseMock(page, { session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#authScreen')).toHaveClass(/hidden/, { timeout: 10000 });
  return errors;
}
const acceptConfirm = page => page.once('dialog', dialog => dialog.accept());

test('categories and expenses support create, edit, delete and correct totals', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('#addCategoryBtn').click();
  await page.locator('#categoryName').fill('Test kategória');
  await page.locator('#categoryBudget').fill('400');
  await page.locator('#categoryForm button[type="submit"]').click();
  let category = page.locator('#categoryGrid [data-edit-category]').filter({ hasText: 'Test kategória' });
  await expect(category).toContainText('400,00 €');

  await page.locator('#addExpenseBtn').click();
  await page.locator('#expenseDescription').fill('Testovací nákup');
  await page.locator('#expenseAmount').fill('45.50');
  await page.locator('#expenseCategory').selectOption({ label: 'Test kategória' });
  await page.locator('#expenseForm button[type="submit"]').click();
  let expense = page.locator('#transactionList [data-expense-id]').filter({ hasText: 'Testovací nákup' });
  await expect(expense).toContainText('45,50 €');
  await expect(category).toContainText('45,50 €');

  // The app reveals row actions after tapping the transaction track on desktop.
  await expense.locator('.transaction-track').click();
  await expense.locator('[data-edit-expense]').click();
  await page.locator('#expenseDescription').fill('Upravený nákup');
  await page.locator('#expenseAmount').fill('55');
  await page.locator('#expenseForm button[type="submit"]').click();
  await expect(page.locator('#transactionList')).toContainText('55,00 €');
  // Saving re-renders the transaction row and closes its swipe actions.
  await page.locator('#transactionList [data-expense-id]').filter({ hasText: 'Upravený nákup' }).locator('.transaction-track').click();
  await acceptConfirm(page);
  await page.locator('#transactionList [data-delete-expense]').click();
  await expect(page.locator('#transactionList')).not.toContainText('Upravený nákup');

  await category.click();
  await page.locator('#categoryName').fill('Upravená kategória');
  await page.locator('#categoryForm button[type="submit"]').click();
  await expect(page.locator('#categoryGrid')).toContainText('Upravená kategória');
  await acceptConfirm(page);
  await page.locator('#categoryGrid [data-edit-category]').filter({ hasText: 'Upravená kategória' }).click();
  await page.locator('#deleteCategoryBtn').click();
  await expect(page.locator('#categoryGrid')).not.toContainText('Upravená kategória');
  expect(errors).toEqual([]);
});

test('regular payments and reminders support create, edit and delete', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('.nav-btn[data-page="regular"]').click();
  await page.locator('#addRegularBtn').click();
  await page.locator('#regularName').fill('Testovacia hypotéka');
  await page.locator('#regularAmount').fill('700');
  await page.locator('#regularFrequency').selectOption('Mesačne');
  await page.locator('#regularForm button[type="submit"]').click();
  let payment = page.locator('#regularList [data-edit-regular]').filter({ hasText: 'Testovacia hypotéka' });
  await expect(payment).toBeVisible();
  await expect(page.locator('#regularTotal')).toContainText('700');
  await payment.click();
  await page.locator('#regularName').fill('Upravená hypotéka');
  await page.locator('#regularAmount').fill('750');
  await page.locator('#regularForm button[type="submit"]').click();
  await expect(page.locator('#regularList')).toContainText('Upravená hypotéka');
  await acceptConfirm(page);
  await page.locator('#regularList [data-edit-regular]').click();
  await page.locator('#deleteRegularBtn').click();
  await expect(page.locator('#regularList')).not.toContainText('Upravená hypotéka');

  await page.locator('.nav-btn[data-page="reminders"]').click();
  await page.locator('#addReminderBtn').click();
  await page.locator('#reminderName').fill('Testovaný termín');
  await page.locator('#reminderAmount').fill('120');
  await page.locator('#reminderNote').fill('Overiť zmluvu');
  await page.locator('#reminderForm button[type="submit"]').click();
  let reminder = page.locator('#reminderList [data-edit-reminder]').filter({ hasText: 'Testovaný termín' });
  await expect(reminder).toBeVisible();
  await reminder.click();
  await page.locator('#reminderName').fill('Upravený termín');
  await page.locator('#reminderForm button[type="submit"]').click();
  await expect(page.locator('#reminderList')).toContainText('Upravený termín');
  await acceptConfirm(page);
  await page.locator('#reminderList [data-edit-reminder]').click();
  await page.locator('#deleteReminderBtn').click();
  await expect(page.locator('#reminderList')).not.toContainText('Upravený termín');
  expect(errors).toEqual([]);
});

test('savings and investments support create, edit, contribution and delete', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('.nav-btn[data-page="savings"]').click();
  await page.locator('#addSavingBtn').click();
  await page.locator('#savingName').fill('Testovací fond');
  await page.locator('#savingBalance').fill('500');
  await page.locator('#savingMonthly').fill('50');
  await page.locator('#savingForm button[type="submit"]').click();
  let saving = page.locator('#savingsList [data-edit-saving]').filter({ hasText: 'Testovací fond' });
  await expect(saving).toContainText('500,00 €');
  await saving.click();
  await page.locator('#savingName').fill('Upravený fond');
  await page.locator('#savingBalance').fill('600');
  await page.locator('#savingContributionAmount').fill('100');
  await page.locator('#savingForm button[type="submit"]').click();
  saving = page.locator('#savingsList [data-edit-saving]').filter({ hasText: 'Upravený fond' });
  await expect(saving).toContainText('700,00 €');
  await acceptConfirm(page);
  await saving.click();
  await page.locator('#deleteSavingBtn').click();
  await expect(page.locator('#savingsList')).not.toContainText('Upravený fond');
  expect(errors).toEqual([]);
});

test('income and custom allocations support create, edit and delete', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('.nav-btn[data-page="income"]').click();
  await page.locator('#addIncomeBtn').click();
  await page.locator('#incomeName').fill('Testovací príjem');
  await page.locator('#incomeAmount').fill('2500');
  await page.locator('#incomeForm button[type="submit"]').click();
  let income = page.locator('#incomeList [data-edit-income]').filter({ hasText: 'Testovací príjem' });
  await expect(income).toBeVisible();
  await expect(page.locator('#incomeTotalSettings')).toContainText('2 500');
  await income.click();
  await page.locator('#incomeName').fill('Upravený príjem');
  await page.locator('#incomeAmount').fill('2700');
  await page.locator('#incomeForm button[type="submit"]').click();
  await expect(page.locator('#incomeList')).toContainText('Upravený príjem');
  await page.locator('#incomeList [data-delete-income]').click();
  await expect(page.locator('#incomeList')).not.toContainText('Upravený príjem');

  await page.locator('#addIncomeSavingBtn').click();
  await page.locator('#allocationName').fill('Testovacie rozdelenie');
  await page.locator('#allocationAmount').fill('300');
  await page.locator('#allocationForm button[type="submit"]').click();
  await expect(page.locator('#incomeSavingsList')).toContainText('Testovacie rozdelenie');
  await page.locator('#incomeSavingsList [data-edit-allocation]').click();
  await page.locator('#allocationName').fill('Upravené rozdelenie');
  await page.locator('#allocationAmount').fill('350');
  await page.locator('#allocationForm button[type="submit"]').click();
  await expect(page.locator('#incomeSavingsList')).toContainText('Upravené rozdelenie');
  await acceptConfirm(page);
  await page.locator('#incomeSavingsList [data-delete-allocation]').click();
  await expect(page.locator('#incomeSavingsList')).not.toContainText('Upravené rozdelenie');
  expect(errors).toEqual([]);
});

test('calendar selection closes the picker and fills the date field', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('#addExpenseBtn').click();
  await page.locator('#expenseDate').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date]').nth(14).click();
  await expect(page.locator('#calendarDialog')).not.toBeVisible();
  await expect(page.locator('#expenseDate')).not.toHaveValue('');
  expect(errors).toEqual([]);
});
