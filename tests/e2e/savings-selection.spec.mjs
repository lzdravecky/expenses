import { test, expect } from '@playwright/test';
import { installSupabaseMock } from './helpers/supabase-mock.mjs';

test('savings selection is restored from household settings on another device', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    settings: { selected_saving_ids: ['saving-2'] }
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="savings"]:visible').click();

  await expect(page.locator('#savingsList [data-select-saving="saving-1"]')).not.toBeChecked();
  await expect(page.locator('#savingsList [data-select-saving="saving-2"]')).toBeChecked();
  await expect(page.locator('#savingsList .saving-selection-total')).toContainText('2 800,00');
});
