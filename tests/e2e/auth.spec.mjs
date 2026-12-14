import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/supabase-js@2*', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: `
      export function createClient() {
        return {
          auth: {
            onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
            async getSession() { return { data: { session: null }, error: null }; }
          }
        };
      }
    `
  }));
});

test('user can switch between login and registration screens', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#authTitle')).toHaveText('Prihlásenie');
  await page.locator('#authToggle').click();
  await expect(page.locator('#authTitle')).toHaveText('Vytvorenie účtu');
  await expect(page.locator('#authSubmit')).toHaveText('Vytvoriť účet');
  await page.locator('#authToggle').click();
  await expect(page.locator('#authTitle')).toHaveText('Prihlásenie');
});
