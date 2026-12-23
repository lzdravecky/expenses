import { test, expect } from '@playwright/test';
import { installSupabaseMock } from './helpers/supabase-mock.mjs';

test('recurring payments show reminder status and allow snooze or paid actions', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-1',
      name: 'Netflix',
      amount: 9.49,
      frequency: 'Mesačne',
      date: '2026-12-30',
      kind: 'payment',
      include: true,
      note: '',
      notify: true,
      notify_date: null,
      notify_time: '09:00'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#paymentNotificationsPanel')).toBeVisible();
  await expect(page.locator('#paymentNotificationsList')).toContainText('Netflix');
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await expect(page.locator('#regularPage')).toHaveClass(/active/);
  await expect(page.locator('#regularList .regular-notify-icon')).toBeVisible();

  await page.locator('[data-edit-regular="payment-1"]').click();
  await expect(page.locator('#regularNotify')).toBeChecked();
  await expect(page.locator('#regularNotifyTime')).toHaveValue('09:00');
  await page.locator('#regularNotify').uncheck();
  await expect(page.locator('#regularNotifyOptions')).toBeHidden();
  await page.locator('#regularDialog .modal-foot [data-close]').click();

  await page.locator('#regularList [data-open-payment-reminder="payment-1"]').click();
  await expect(page.locator('#paymentReminderDialog')).toBeVisible();
  await expect(page.locator('#paymentReminderDialog')).toContainText('O 2 hodiny');
  await expect(page.locator('#markPaymentPaidBtn')).toBeVisible();
});
