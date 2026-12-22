import { test, expect } from '@playwright/test';
import { installSupabaseMock } from './helpers/supabase-mock.mjs';


test('login screen loads and displays authentication errors', async ({ page }) => {
  await installSupabaseMock(page, { loginError: 'Invalid login credentials' });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.locator('#authTitle')).toHaveText('Prihlásenie');
  await expect(page.locator('#authEmail')).toBeVisible();
  await expect(page.locator('#authPassword')).toBeVisible();

  await page.locator('#authEmail').fill('owner@example.com');
  await page.locator('#authPassword').fill('wrong-password');
  await page.locator('#authSubmit').click();
  await expect(page.locator('#authMessage')).toContainText('Invalid login credentials');
  expect(pageErrors).toEqual([]);
});

test('savings can transfer money to another fund or create a new goal', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 }).catch(async error => {
    const loadingMessage = await page.locator('#appLoadingMessage').textContent().catch(() => '');
    throw new Error('Authenticated app did not finish initialization. Loading message: ' + loadingMessage + '. Browser errors: ' + pageErrors.join(' | ') + '. ' + error.message);
  });
  await page.locator('.nav-btn[data-page="savings"]').click();
  const savings = page.locator('#savingsList');
  await savings.locator('[data-edit-saving="saving-1"]').click();
  await page.locator('#savingTransferBtn').click();
  await expect(page.locator('#savingTransferDialog')).toBeVisible();
  await page.locator('#savingTransferDestination').selectOption('saving-2');
  await page.locator('#savingTransferAmount').fill('250');
  await page.locator('#savingTransferForm button[type="submit"]').click();
  await expect(page.locator('#savingTransferDialog')).not.toBeVisible();
  await expect(savings.locator('.saving-select-row:has([data-edit-saving="saving-1"]) .saving-select-summary strong')).toHaveText('750,00 €');
  await expect(savings.locator('.saving-select-row:has([data-edit-saving="saving-2"]) .saving-select-summary strong')).toHaveText('3 050,00 €');
  await savings.locator('[data-edit-saving="saving-1"]').click();
  await page.locator('#savingTransferBtn').click();
  await page.locator('#savingTransferDestination').selectOption('__new__');
  await page.locator('#savingTransferNewName').fill('Nové auto');
  await page.locator('#savingTransferAmount').fill('100');
  await page.locator('#savingTransferForm button[type="submit"]').click();
  await expect(savings.locator('[data-edit-saving]')).toHaveCount(3);
  await expect(savings.locator('.saving-select-row:has([data-edit-saving="saving-1"]) .saving-select-summary strong')).toHaveText('650,00 €');
  await expect(savings).toContainText('Nové auto');
});
test('authenticated app initializes and savings checkboxes update the total', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.locator('#authScreen')).toHaveClass(/hidden/, { timeout: 10000 });
  await page.locator('.nav-btn[data-page="savings"]').click();

  const savings = page.locator('#savingsList');
  await expect(savings.locator('[data-edit-saving]')).toHaveCount(2);
  await expect(savings.locator('.saving-selection-total strong')).toHaveText('0,00 €');

  await savings.locator('[data-select-saving="saving-1"]').check();
  await expect(savings.locator('.saving-selection-total strong')).toHaveText('1 000,00 €');

  await savings.locator('[data-select-saving="saving-2"]').check();
  await expect(savings.locator('.saving-selection-total strong')).toHaveText('3 800,00 €');

  await savings.locator('[data-edit-saving="saving-1"]').click();
  await expect(page.locator('#savingDialog')).toBeVisible();
  await page.locator('#savingDialog [data-close]').first().click();
  await expect(page.locator('#savingDialog')).not.toBeVisible();

  // Check both overview scopes.
  await page.locator('.nav-btn[data-page="expenses"]').click();
  await expect(page.locator('#expensesPage')).toHaveClass(/active/);
  await page.locator('[data-scope="total"]').click();
  await expect(page.locator('[data-scope="total"]')).toHaveClass(/selected/);
  await page.locator('[data-scope="life"]').click();
  await expect(page.locator('[data-scope="life"]')).toHaveClass(/selected/);

  // Visit every main section in the bottom and top navigation.
  const pages = ['regular', 'reminders', 'savings', 'settings', 'expenses'];
  for (const name of pages) {
    const navigation = name === 'settings'
      ? '.settings-shortcut'
      : ['regular', 'reminders', 'savings', 'expenses'].includes(name)
        ? '.bottom-nav'
        : '.main-nav';
    const selector = name === 'settings'
      ? navigation
      : `${navigation} .nav-btn[data-page="${name}"]`;
    await page.locator(selector).click();
    await expect(page.locator(`#${name}Page`)).toHaveClass(/active/);
  }

  // Settings is directly accessible from the gear icon on mobile, without an expanding menu.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.settings-shortcut').click();
  await expect(page.locator('#settingsPage')).toHaveClass(/active/);
  await page.locator('.nav-btn[data-page="savings"]').click();
  await expect(page.locator('#savingsPage')).toHaveClass(/active/);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('.nav-btn[data-page="expenses"]').click();

  // Open a new expense and close it without saving.
  await page.locator('#addExpenseBtn').click();
  await expect(page.locator('#expenseDialog')).toBeVisible();
  await page.locator('#expenseDialog [data-close]').first().click();
  await expect(page.locator('#expenseDialog')).not.toBeVisible();

  expect(pageErrors).toEqual([]);
});


test('password reset screen provides a return to login action', async ({ page }) => {
  await installSupabaseMock(page);
  await page.goto('/');
  await expect(page.locator('#authTitle')).toHaveText('Prihlásenie');
  await page.locator('#forgotPasswordBtn').click();
  await expect(page.locator('#authTitle')).toHaveText('Obnova hesla');
  await expect(page.locator('#authBackToLoginBtn')).toBeVisible();
  await page.locator('#authBackToLoginBtn').click();
  await expect(page.locator('#authTitle')).toHaveText('Prihlásenie');
  await expect(page.locator('#authPassword')).toBeVisible();
});

test('biometric verification starts automatically for an existing session', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.addInitScript(() => {
    localStorage.setItem('expenses-biometric-lock', 'true');
    localStorage.setItem('expenses-biometric-credential', 'AQID');
    window.PublicKeyCredential = class {
      static async isUserVerifyingPlatformAuthenticatorAvailable() { return true; }
    };
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: {
        async get() {
          window.biometricPromptCalled = true;
          return { id: 'AQID', rawId: new Uint8Array([1, 2, 3]) };
        }
      }
    });
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.biometricPromptCalled)).toBe(true);
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#biometricLockScreen')).toBeHidden();
});
