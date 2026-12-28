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

test('automatic allocation breakdown is informational and does not navigate', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('[data-scope="total"]').click();
  const breakdown = page.locator('#totalBreakdown');
  await expect(breakdown.locator('.total-breakdown-item')).toHaveCount(3);
  await expect(breakdown.locator('button[data-total-breakdown-page]')).toHaveCount(3);
  await breakdown.locator('[data-total-breakdown-page="expenses"]').click();
  await expect(page.locator('#expensesPage')).toHaveClass(/active/);
});

test('custom categories can save and display a selected icon', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('#addCategoryBtn').click();
  await page.locator('#categoryName').fill('Cestovanie');
  await page.locator('#categoryBudget').fill('250');
  const travelIcon = page.locator('#categoryIconOptions [data-category-icon="plane"]');
  await travelIcon.click();
  await expect(travelIcon).toHaveAttribute('aria-pressed', 'true');
  await expect(travelIcon.locator('svg path')).toBeVisible();
  await expect(travelIcon.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await page.locator('#categoryForm button[type="submit"]').click();
  const categoryCard = page.locator('#categoryGrid [data-edit-category]').filter({ hasText: 'Cestovanie' });
  await expect(categoryCard.locator('.category-icon svg path')).toBeVisible();
  await expect(categoryCard.locator('.category-icon svg')).toHaveAttribute('aria-hidden', 'true');
  await categoryCard.click();
  await expect(page.locator('#categoryIconOptions [data-category-icon="plane"]')).toHaveAttribute('aria-pressed', 'true');
});
