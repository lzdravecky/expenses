import { test, expect } from '@playwright/test';
import { installSupabaseMock } from './helpers/supabase-mock.mjs';

test('reminder list shows only a consistently sized notification bell', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'reminder-1',
      name: 'Poistka dom',
      amount: 202.46,
      frequency: 'Jednorazovo',
      date: '2027-11-10',
      kind: 'reminder',
      include: true,
      note: 'Uniqa',
      notify: true,
      notify_date: '2026-12-23',
      notify_time: '11:00'
    }, {
      id: 'payment-compare',
      name: 'SLSP',
      amount: 303.69,
      frequency: 'Mesačne',
      date: '2027-11-21',
      kind: 'payment',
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
  const reminder = page.locator('#reminderList [data-edit-reminder="reminder-1"]');
  await expect(reminder).toBeVisible();
  await expect(reminder).not.toContainText('Notifikácia');
  await expect(reminder).toContainText('10.11.2027');
  await expect(page.locator('#reminderList')).not.toContainText('SLSP');
  const reminderAlignment = await reminder.evaluate(element => {
    const title = element.querySelector('.reminder-copy > strong').getBoundingClientRect();
    const amount = element.querySelector('.reminder-meta > strong').getBoundingClientRect();
    const status = element.querySelector('.reminder-meta > span').getBoundingClientRect();
    return { amountTop: amount.top, statusTop: status.top, titleTop: title.top };
  });
  expect(Math.abs(reminderAlignment.amountTop - reminderAlignment.titleTop)).toBeLessThanOrEqual(2);
  expect(reminderAlignment.statusTop).toBeGreaterThan(reminderAlignment.amountTop);
  await expect(reminder.locator('.reminder-notify-icon')).toHaveCount(0);
});

test('recurring payment rows open a detail page with payment and reminder actions', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-1', name: 'Netflix', amount: 9.49, frequency: 'Mesačne',
      date: '2026-12-30', kind: 'payment', include: true, note: '',
      notify: true, notify_date: null, notify_time: '17:39', notify_days_before: 2
    }]
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await expect(page.locator('#regularList .regular-notify-icon')).toHaveCount(0);
  await page.locator('#regularList [data-edit-regular="payment-1"]').click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailName')).toHaveText('Netflix');
  await expect(page.locator('#regularDetailAmount')).toHaveText(/9,49/);
  await expect(page.locator('#regularDetailDue')).toHaveText('30.12.2026');
  await expect(page.locator('#regularDetailNotifyState')).toHaveText('Zapnuté');
  await expect(page.locator('#regularDetailNotifyDescription')).toHaveText('Upozornenie 28.12.2026 o 17:39.');
  await page.locator('#regularDetailBack').click();
  const paymentRow = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  const paymentAlignment = await paymentRow.evaluate(element => {
    const title = element.querySelector('.regular-payment-copy > strong').getBoundingClientRect();
    const amount = element.querySelector('.regular-payment-meta > strong').getBoundingClientRect();
    const status = element.querySelector('.regular-payment-meta .payment-status-pill').getBoundingClientRect();
    return { amountTop: amount.top, statusTop: status.top, titleTop: title.top };
  });
  expect(Math.abs(paymentAlignment.amountTop - paymentAlignment.titleTop)).toBeLessThanOrEqual(2);
  expect(paymentAlignment.statusTop).toBeGreaterThan(paymentAlignment.amountTop);
  await paymentRow.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularDialog')).toBeVisible();
  await expect(page.locator('#regularDialog')).toBeFocused();
  await expect(page.locator('#regularName')).not.toBeFocused();
  await expect(page.locator('#regularNotify')).toBeChecked();
  await expect(page.locator('#regularNotifyTime')).toHaveValue('17:39');
});

test('a paid occurrence does not mark the next monthly payment as paid', async ({ page }) => {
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
    }],
    paymentEvents: [{
      id: 'event-december',
      regular_item_id: 'payment-1',
      due_date: '2026-12-30',
      snoozed_until: null,
      snooze_count: 0,
      paid_at: '2026-12-30T10:00:00.000Z',
      paid_by: 'user-1'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await expect(page.locator('#regularList .regular-payment-main')).toContainText('30.12.2026');
  const paidRow = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  await expect(paidRow.locator('.regular-payment-meta .payment-status-pill')).toHaveText('Zaplatené');
  await expect(paidRow.locator('.payment-paid-inline')).toHaveCount(0);
});


test('marking a future payment as paid remains visible on the list and when reopened', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-future',
      name: 'Netflix',
      amount: 9.49,
      frequency: 'Mesačne',
      date: '2027-02-25',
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
  await page.locator('.nav-btn[data-page="regular"]:visible').click();

  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  await expect(row).toContainText('25.02.2027');
  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await page.locator('#regularDetailPaidBtn').click();

  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailStatus')).toContainText('Zaplatené');
  await page.locator('#regularDetailBack').click();
  await expect(row).toContainText('Zaplatené');
  await expect(row).toContainText('25.02.2027');

  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailStatus')).toHaveText('Zaplatené');
  await expect(page.locator('#regularDetailPaidBtn')).toHaveText('Označiť ako nezaplatené');
  await expect(page.locator('#regularDetailPaidBtn')).toBeEnabled();
});


test('disabling notifications automatically clears the paid status for the current payment occurrence', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-disable-notify',
      name: 'Netflix',
      amount: 9.49,
      frequency: 'Mesačne',
      date: '2027-02-25',
      kind: 'payment',
      include: true,
      note: '',
      notify: true,
      notify_date: null,
      notify_time: '09:00'
    }],
    paymentEvents: [{
      id: 'event-paid',
      regular_item_id: 'payment-disable-notify',
      due_date: '2027-02-25',
      snoozed_until: null,
      snooze_count: 0,
      paid_at: '2026-12-23T10:00:00.000Z',
      paid_by: 'user-1'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  await expect(row).toContainText('Zaplatené');

  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularNotify')).toBeChecked();
  await page.locator('#regularDialog .regular-notification-toggle .regular-notification-switch').click();
  await expect(page.locator('#regularNotify')).not.toBeChecked();
  await page.locator('#regularForm button[type="submit"]').click();

  await expect(page.locator('#regularDialog')).toBeHidden();
  await expect(row).not.toContainText('Zaplatené');
  await expect(row.locator('.regular-payment-notify-icon')).toHaveClass(/is-disabled/);
});


test('editing a recurring payment preserves its saved anchor date after a paid occurrence', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-anchor',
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
    }],
    paymentEvents: [{
      id: 'event-december',
      regular_item_id: 'payment-anchor',
      due_date: '2026-12-30',
      snoozed_until: null,
      snooze_count: 0,
      paid_at: '2026-12-23T10:00:00.000Z',
      paid_by: 'user-1'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('[data-edit-regular="payment-anchor"]').click();
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularDate')).toHaveValue('30.12.2026');
  await page.locator('#regularDialog .modal-foot [data-close]').click();
  await page.locator('#regularList [data-edit-regular="payment-anchor"]').click();
  await expect(page.locator('#regularDetailPaidBtn')).toHaveText('Označiť ako nezaplatené');
  await page.locator('#regularDetailPaidBtn').click();
  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  await expect(row).toContainText('30.12.2026');
  await expect(row).not.toContainText('Zaplatené');
});

test('recurring payment and reminder dialogs use the same compact notification switch', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });

  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await expect(page.locator('#regularPage')).toHaveClass(/active/);
  await page.locator('#addRegularBtn').click();
  const notificationLabel = page.locator('#regularDialog .regular-notification-toggle');
  const notificationLayout = await notificationLabel.evaluate(element => {
    const style = getComputedStyle(element);
    const text = element.querySelector('span');
    const toggle = element.querySelector('.regular-notification-switch');
    return {
      direction: style.flexDirection,
      textBeforeSwitch: text.getBoundingClientRect().right <= toggle.getBoundingClientRect().left,
      switchWidth: getComputedStyle(toggle).width
    };
  });
  expect(notificationLayout).toEqual({ direction: 'row', textBeforeSwitch: true, switchWidth: '40px' });
  const regularSwitch = page.locator('#regularNotify + .notification-switch-track');
  await expect(regularSwitch).toBeVisible();
  const regularSize = await regularSwitch.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  expect(regularSize).toEqual({ width: 40, height: 23 });

  // The recurring payment switch is checked while the payment dialog is open.
  const paymentRepeat = page.locator('#regularNotifyRepeat');
  const paymentRepeatTrack = page.locator('.repeat-notification-row[for="regularNotifyRepeat"]');
  await expect(paymentRepeatTrack).toBeVisible();
  await paymentRepeatTrack.click();
  await expect(paymentRepeat).toBeChecked();
  await paymentRepeatTrack.click();
  await expect(paymentRepeat).not.toBeChecked();

  await page.locator('#regularDialog .modal-foot [data-close]').click();

  await page.locator('.nav-btn[data-page="reminders"]:visible').click();
  await expect(page.locator('#remindersPage')).toHaveClass(/active/);
  await page.locator('#addReminderBtn').click();
  const reminderSwitch = page.locator('#reminderNotify + .notification-switch-track');
  await expect(reminderSwitch).toBeVisible();
  const reminderSize = await reminderSwitch.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  expect(reminderSize).toEqual({ width: 40, height: 23 });
  const regularInputStyle = await page.locator('#regularNotify').evaluate(element => {
    const style = getComputedStyle(element);
    return { width: style.width, height: style.height, clipPath: style.clipPath };
  });
  const reminderInputStyle = await page.locator('#reminderNotify').evaluate(element => {
    const style = getComputedStyle(element);
    return { width: style.width, height: style.height, clipPath: style.clipPath };
  });
  // Both native inputs remain accessible while being visually clipped behind the custom track.
  expect(regularInputStyle).toEqual({ width: '1px', height: '1px', clipPath: 'inset(50%)' });
  expect(reminderInputStyle).toEqual({ width: '1px', height: '1px', clipPath: 'inset(50%)' });

  // Keep the guidance visible whenever repeat is off, including for one-time reminders.
  const reminderRepeatHint = page.locator('#reminderNotifyRepeatHint');
  await expect(reminderRepeatHint).toBeVisible();
  await expect(reminderRepeatHint).toHaveText('Na opakovanie upozornenia musí byť zvolená periodicita termínu.');

  // A one-time reminder cannot repeat; select a recurring term first.
  await page.locator('#reminderFrequency').selectOption('Ročne');
  const reminderRepeat = page.locator('#reminderNotifyRepeat');
  const reminderRepeatTrack = page.locator('.repeat-notification-row[for="reminderNotifyRepeat"]');
  await expect(reminderRepeatTrack).toBeVisible();
  await expect(reminderRepeatHint).toBeVisible();
  await expect(reminderRepeatHint).toHaveText('Na opakovanie upozornenia musí byť zvolená periodicita termínu.');
  await reminderRepeatTrack.click();
  await expect(reminderRepeat).toBeChecked();
  await expect(reminderRepeatHint).toHaveText('Opakuje sa podľa periodicity termínu: Ročne');
  await reminderRepeatTrack.click();
  await expect(reminderRepeat).not.toBeChecked();
  await expect(reminderRepeatHint).toHaveText('Na opakovanie upozornenia musí byť zvolená periodicita termínu.');
});


test('paid status belongs only to the selected calendar month', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-15T12:00:00') });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-month-boundary',
      name: 'Netflix',
      amount: 9.49,
      frequency: 'Mesačne',
      date: '2026-12-15',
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
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  await expect(page.locator('#monthLabel')).toContainText('December 2026');
  await expect(row).toContainText('15.12.2026');
  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await page.locator('#regularDetailPaidBtn').click();
  await expect(page.locator('#regularDetailStatus')).toHaveText('Zaplatené');
  await page.locator('#regularDetailBack').click();
  await expect(row).toContainText('Zaplatené');

  await page.locator('#nextMonth').click();
  await expect(page.locator('#monthLabel')).toContainText('Január 2027');
  await expect(row).toContainText('15.01.2027');
  await expect(row).not.toContainText('Zaplatené');

  await page.locator('#prevMonth').click();
  await expect(page.locator('#monthLabel')).toContainText('December 2026');
  await expect(row).toContainText('Zaplatené');
});


test('reminder notification label and switch stay on one row on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'reminder-mobile-layout',
      name: 'Poistka byt',
      amount: 109.43,
      frequency: 'Jednorazovo',
      date: '2027-07-01',
      kind: 'reminder',
      include: true,
      note: 'Uniqa',
      notify: true,
      notify_date: '2026-12-23',
      notify_time: '10:00'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="reminders"]:visible').click();
  await page.locator('[data-edit-reminder="reminder-mobile-layout"]').click();
  await expect(page.locator('#reminderDetailPage')).toHaveClass(/active/);
  await page.locator('#reminderDetailEditBtn').click();

  const label = page.locator('#reminderDialog .reminder-notification-toggle');
  const bell = page.locator('#reminderDialog .reminder-notification-bell');
  const track = page.locator('#reminderDialog .reminder-notification-switch');
  await expect(label).toBeVisible();
  const layout = await Promise.all([bell, label.locator('> span:first-child'), track].map(locator =>
    locator.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    })
  ));
  expect(layout[0].right).toBeLessThan(layout[1].left);
  expect(layout[1].right).toBeLessThan(layout[2].left);
  expect(Math.abs((layout[1].top + layout[1].bottom) / 2 - (layout[2].top + layout[2].bottom) / 2)).toBeLessThan(8);
});


test('unmarking a paid monthly occurrence clears the paid badge', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-23T12:00:00') });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-toggle-paid',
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
    }],
    paymentEvents: [{
      id: 'event-december-paid',
      regular_item_id: 'payment-toggle-paid',
      due_date: '2026-12-30',
      snoozed_until: null,
      snooze_count: 0,
      paid_at: '2026-12-23T10:00:00.000Z',
      paid_by: 'user-1'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  await expect(row).toContainText('Zaplatené');
  await expect(row).toContainText('30.12.2026');

  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailPaidBtn')).toHaveText('Označiť ako nezaplatené');
  await page.locator('#regularDetailPaidBtn').click();
  await expect(page.locator('#regularDetailStatus')).toHaveText('Čaká na úhradu');
  await page.locator('#regularDetailBack').click();
  await expect(row).not.toContainText('Zaplatené');

  await row.click();
  await expect(page.locator('#regularDetailPaidBtn')).toHaveText('Označiť ako zaplatené');
});


test('a payment marked paid in December is not shown as paid in January even when its due date is in January', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-23T12:00:00') });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-paid-early',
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
    }],
    paymentEvents: [{
      id: 'event-paid-in-december',
      regular_item_id: 'payment-paid-early',
      due_date: '2027-01-25',
      snoozed_until: null,
      snooze_count: 0,
      paid_at: '2026-12-23T10:00:00.000Z',
      paid_by: 'user-1'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });

  await expect(row).toContainText('Zaplatené');
  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailPaidBtn')).toHaveText('Označiť ako nezaplatené');
  await page.locator('#regularDetailBack').click();

  await page.locator('#nextMonth').click();
  await expect(page.locator('#monthLabel')).toContainText('Január 2027');
  await expect(row).not.toContainText('Zaplatené');
  await expect(row).not.toContainText('25.01.2027');

  await page.locator('#prevMonth').click();
  await expect(page.locator('#monthLabel')).toContainText('December 2026');
  await expect(row).toContainText('Zaplatené');
});


test('a January occurrence paid in December is unpaid in January and can be marked paid there', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-23T12:00:00') });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-january-paid-in-december',
      name: 'Netflix',
      amount: 9.49,
      frequency: 'Mesačne',
      date: '2026-12-22',
      kind: 'payment',
      include: true,
      note: '',
      notify: true,
      notify_date: null,
      notify_time: '09:00'
    }],
    paymentEvents: [{
      id: 'event-january-paid-in-december',
      regular_item_id: 'payment-january-paid-in-december',
      due_date: '2027-01-22',
      snoozed_until: null,
      snooze_count: 0,
      paid_at: '2026-12-23T22:52:07.021Z',
      paid_by: 'user-1'
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });

  await page.locator('#nextMonth').click();
  await expect(page.locator('#monthLabel')).toContainText('Január 2027');
  await expect(row).not.toContainText('Zaplatené');
  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailPaidBtn')).toHaveText('Označiť ako zaplatené');
  await page.locator('#regularDetailBack').click();

  await page.locator('#prevMonth').click();
  await expect(page.locator('#monthLabel')).toContainText('December 2026');
  await expect(row).toContainText('Zaplatené');

  await page.locator('#nextMonth').click();
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00'));
  await row.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await page.locator('#regularDetailPaidBtn').click();
  await expect(page.locator('#regularDetailStatus')).toHaveText('Zaplatené');
  await page.locator('#regularDetailBack').click();
  await expect(row).toContainText('Zaplatené');
});


test('clicking the income balance does not jump or scroll the income page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date('2026-12-24T12:00:00') });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="income"]:visible').click();
  await expect(page.locator('#incomePage')).toBeVisible();
  const balance = page.locator('#incomeBalanceRow');
  await balance.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const before = await page.evaluate(() => window.scrollY);
  await balance.click();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => window.scrollY);
  expect(after).toBe(before);
  await expect(page.locator('#incomePage')).toBeVisible();
});


test('recurring payments have all, dated and undated tabs and monthly reminder day', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [
      { id: 'dated-1', name: 'Netflix', amount: 9.49, frequency: 'Mesačne', date: '2026-12-30', kind: 'payment', include: true, note: '', notify: false, notify_date: null, notify_time: '09:00' },
      { id: 'dated-2', name: 'Hypotéka', amount: 760, frequency: 'Mesačne', date: '2026-12-31', kind: 'payment', include: true, note: '', notify: false, notify_date: null, notify_time: '09:00' },
      { id: 'undated-1', name: 'Potraviny', amount: 300, frequency: 'Mesačne', date: null, kind: 'payment', include: true, note: '', notify: true, notify_date: '2000-01-15', notify_time: '09:00' }
    ]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();

  const tabs = page.locator('#regularList .regular-payment-tabs');
  await expect(tabs.locator('[data-regular-view="all"]')).toContainText('Všetky');
  await expect(tabs.locator('[data-regular-view="all"]')).toContainText('3');
  await expect(tabs.locator('[data-regular-view="dated"]')).toContainText('2');
  await expect(tabs.locator('[data-regular-view="undated"]')).toContainText('1');
  await expect(page.locator('#regularList [data-edit-regular="dated-1"]')).toBeVisible();
  await expect(page.locator('#regularList [data-edit-regular="undated-1"]')).toBeVisible();

  await tabs.locator('[data-regular-view="undated"]').click();
  await expect(page.locator('#regularList [data-edit-regular="undated-1"]')).toBeVisible();
  await expect(page.locator('#regularList [data-edit-regular="dated-1"]')).toHaveCount(0);

  await page.locator('#regularList [data-edit-regular="undated-1"]').click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularDialog')).toBeVisible();
  await expect(page.locator('#regularNotify')).toBeChecked();
  await page.locator('#regularNotifyStatus').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await expect(page.locator('#calendarDays [data-calendar-date$="-15"]:not(.muted-day)').first()).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date$="-18"]:not(.muted-day)').click();
  await expect(page.locator('#reminderTimeDialog')).toBeVisible();
  await page.locator('#reminderTimeForm button[type="submit"]').click();
  await expect(page.locator('#regularNotifyDay')).toHaveValue('18');
  await expect(page.locator('#regularNotifyDayLabel')).toHaveText('18. deň v mesiaci');
  await expect(page.locator('#regularNotifyDay option')).toHaveCount(31);

  await page.locator('#regularNotifyStatus').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date$="-31"]:not(.muted-day)').click();
  await expect(page.locator('#reminderTimeDialog')).toBeVisible();
  await page.locator('#reminderTimeForm button[type="submit"]').click();
  await expect(page.locator('#regularNotifyDay')).toHaveValue('31');
  await expect(page.locator('#regularNotifyDayLabel')).toHaveText('31. deň v mesiaci');

  await page.locator('#regularNotifyStatus').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date$="-31"]:not(.muted-day)').click();
  await expect(page.locator('#reminderTimeDialog')).toBeVisible();
  await page.locator('#reminderTimeInput').fill('10:30');
  await page.locator('#reminderTimeForm button[type="submit"]').click();
  await expect(page.locator('#regularNotifyTime')).toHaveValue('10:30');
  await expect(page.locator('#regularNotifyTimeLabel')).toHaveText('10:30');
});


test('fund dialog has a cancel action and dialog close icons are hidden', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });

  await page.locator('.nav-btn[data-page="savings"]:visible').click();
  await page.locator('#addSavingBtn').click();
  await expect(page.locator('#savingDialog')).toBeVisible();
  await expect(page.locator('#savingDialog .saving-modal-foot [data-close]')).toHaveText('Zrušiť');
  await expect(page.locator('#savingDialog .close-btn')).toBeHidden();
  await page.locator('#savingDialog .saving-modal-foot [data-close]').click();

  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#addRegularBtn').click();
  await expect(page.locator('#regularDialog .close-btn')).toBeHidden();
  await page.locator('#regularNotifyLabel').click();
  await expect(page.locator('#regularNotifyStatus')).toBeVisible();
  await expect(page.locator('#regularNotifyStatus')).toContainText('Upozornenie');
  const statusBorder = await page.locator('#regularNotifyStatus').evaluate(el => getComputedStyle(el).borderTopWidth);
  expect(statusBorder).toBe('0px');
});


test('reminder list shows a compact one-line notification state', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [
      { id: 'reminder-enabled', kind: 'reminder', name: 'Poistka auto', amount: 208.92, date: '2027-03-04', notify: true, notify_date: '2027-03-04', notify_time: '09:00' },
      { id: 'reminder-disabled', kind: 'reminder', name: 'Poistka byt', amount: 109.43, date: '2027-03-10', notify: false }
    ]
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="reminders"]:visible').click();
  const enabled = page.locator('#reminderList [data-edit-reminder="reminder-enabled"] .payment-status-pill');
  const disabled = page.locator('#reminderList [data-edit-reminder="reminder-disabled"] .payment-status-pill');
  await expect(enabled).toHaveText('Upozornenie zapnuté');
  await expect(disabled).toHaveText('Upozornenie vypnuté');
  await expect(enabled).toHaveCSS('white-space', 'nowrap');
});


test('reminder cards use the same compact two-column layout and status badge as regular payments', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [
      { id: 'reminder-enabled', kind: 'reminder', name: 'Poistka auto', note: 'Union', amount: 208.92, date: '2027-03-04', notify: true, notify_date: '2027-03-04', notify_time: '09:00' },
      { id: 'reminder-disabled', kind: 'reminder', name: 'Poistka byt', note: 'Uniqa', amount: 109.43, date: '2027-03-10', notify: false }
    ]
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="reminders"]:visible').click();
  const card = page.locator('#reminderList [data-edit-reminder="reminder-enabled"]');
  await expect(card.locator('.reminder-copy')).toContainText('Union · 04.03.2027');
  const status = card.locator('.payment-status-pill');
  await expect(status).toHaveText('Upozornenie zapnuté');
  await expect(status).toHaveCSS('border-radius', '999px');
  await expect(status).toHaveCSS('white-space', 'nowrap');
});


test('regular-payment notification switch label is one line and status row uses checkbox-sized text', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#addRegularBtn').click();
  const label = page.locator('#regularNotifyLabel');
  await expect(label).toHaveText('Mesačné upozornenie');
  await expect(label).toHaveCSS('white-space', 'nowrap');
  await page.locator('#regularNotifyLabel').click();
  const status = page.locator('#regularNotifyStatus');
  await expect(status).toBeVisible();
  await expect(status.locator('strong')).toHaveText('Upozornenie');
  await expect(status.locator('strong')).toHaveCSS('font-size', '11px');
  await expect(status.locator('.regular-notification-edit')).toHaveCSS('font-size', '11px');
});

test('custom recurring payment notification time is saved and restored', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-time', name: 'Netflix', amount: 9.49, frequency: 'Mesačne',
      date: '2026-12-30', kind: 'payment', include: true, note: '',
      notify: true, notify_date: null, notify_time: '09:00'
    }]
  });

  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'granted' } });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: () => {},
        register: async () => ({
          pushManager: {
            getSubscription: async () => ({
              toJSON: () => ({ endpoint: 'https://push.example.test/subscription', keys: { p256dh: 'test-p256dh', auth: 'test-auth' } })
            })
          }
        })
      }
    });
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#regularList [data-edit-regular="payment-time"]').click();
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularDialog')).toBeVisible();
  await expect(page.locator('#regularNotify')).toBeChecked();

  await page.locator('#regularNotifyStatus').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date$="-30"]:not(.muted-day)').first().click();
  await expect(page.locator('#reminderTimeDialog')).toBeVisible();
  await page.locator('#reminderTimeInput').fill('12:00');
  await page.locator('#reminderTimeForm button[type="submit"]').click();

  await expect(page.locator('#regularNotifyTime')).toHaveValue('12:00');
  await expect(page.locator('#regularNotifyTimeLabel')).toHaveText('12:00');
  await page.locator('#regularForm button[type="submit"]').click();
  await expect(page.locator('#pushPromptDialog')).toBeVisible();
  await page.locator('#pushPromptLaterBtn').click();

  await expect(page.locator('#regularDialog')).not.toBeVisible();
  await page.locator('#regularList [data-edit-regular="payment-time"]').click();
  await expect(page.locator('#regularDetailNotifyDescription')).toContainText('12:00');
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularNotifyTime')).toHaveValue('12:00');
});

test('changing a recurring payment reminder date also saves its newly selected time', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'netflix-date-time', name: 'Netflix', amount: 9.49, frequency: 'Mesačne',
      date: '2026-12-30', kind: 'payment', include: true, note: '',
      notify: true, notify_date: null, notify_time: '09:00'
    }]
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'granted' } });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: () => {},
        register: async () => ({
          pushManager: {
            getSubscription: async () => ({
              toJSON: () => ({ endpoint: 'https://push.example.test/subscription', keys: { p256dh: 'test-p256dh', auth: 'test-auth' } })
            })
          }
        })
      }
    });
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#regularList [data-edit-regular="netflix-date-time"]').click();
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularDialog')).toBeVisible();

  await page.locator('#regularNotifyStatus').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date="2026-12-28"]:not(.muted-day)').click();
  await expect(page.locator('#reminderTimeDialog')).toBeVisible();
  await page.locator('#reminderTimeInput').fill('14:11');
  await page.locator('#reminderTimeForm button[type="submit"]').click();

  await expect(page.locator('#regularNotifyDaysBefore')).toHaveValue('2');
  await expect(page.locator('#regularNotifyTime')).toHaveValue('14:11');
  await page.locator('#regularForm button[type="submit"]').click();
  await expect(page.locator('#pushPromptDialog')).toBeVisible();
  await page.locator('#pushPromptLaterBtn').click();
  await expect(page.locator('#regularDialog')).not.toBeVisible();

  await page.locator('#regularList [data-edit-regular="netflix-date-time"]').click();
  await expect(page.locator('#regularDetailNotifyDescription')).toHaveText('Upozornenie 28.12.2026 o 14:11.');
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularNotifyDaysBefore')).toHaveValue('2');
  await expect(page.locator('#regularNotifyTime')).toHaveValue('14:11');
});

test('opening a payment push notification lands on the matching payment detail', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-push', name: 'Netflix', amount: 9.49, frequency: 'Mesačne',
      date: '2026-12-30', kind: 'payment', include: true, note: '',
      notify: true, notify_date: null, notify_time: '12:00'
    }]
  });

  await page.goto('/?paymentReminder=payment-push&dueDate=2026-12-30');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailName')).toHaveText('Netflix');
  await expect(page.locator('#regularDetailDue')).toHaveText('30.12.2026');
  await expect(page.locator('#regularDetailNotificationBanner')).toBeVisible();
  await expect(page.locator('#regularDetailNotificationBannerText')).toContainText('30.12.2026');
  await expect(page.locator('#regularDetailPaidBtn')).toBeVisible();
  await expect(page.locator('#regularDetailSnoozeBtn')).toBeVisible();
  await expect(page.locator('#regularDetailNotifyDescription')).toContainText('12:00');
});


test('regular payment reminder saves a two-day lead and custom time even when push is declined', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'denied' } });
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#addRegularBtn').click();
  await page.locator('#regularName').fill('Netflix');
  await page.locator('#regularAmount').fill('9.49');
  await page.locator('#regularDate').click();
  await page.locator('#calendarDays [data-calendar-date$="-30"]:not(.muted-day)').click();
  await page.locator('#regularNotifyLabel').click();
  await expect(page.locator('#pushPromptDialog')).toBeVisible();
  await page.locator('#pushPromptLaterBtn').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date$="-28"]:not(.muted-day)').first().click();
  await expect(page.locator('#reminderTimeDialog')).toBeVisible();
  await page.locator('#reminderTimeInput').fill('12:00');
  await page.locator('#reminderTimeForm button[type="submit"]').click();
  await expect(page.locator('#regularNotifyDaysBefore')).toHaveValue('2');
  await page.locator('#regularForm button[type="submit"]').click();
  await expect(page.locator('#regularDialog')).not.toBeVisible();
  await page.locator('#regularList [data-edit-regular]').filter({ hasText: 'Netflix' }).click();
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularNotify')).toBeChecked();
  await expect(page.locator('#regularNotifyDaysBefore')).toHaveValue('2');
  await expect(page.locator('#regularNotifyTime')).toHaveValue('12:00');
  await expect(page.locator('#regularNotifyStatusText')).toContainText('12:00');
});

test('reminder Later saves the reminder date and notification time instead of clearing its notification setting', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'denied' } });
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="reminders"]:visible').click();
  await page.locator('#addReminderBtn').click();
  await page.locator('#reminderName').fill('Koniec fixácie');
  await page.locator('#reminderDate').click();
  await page.locator('#calendarDays [data-calendar-date$="-30"]:not(.muted-day)').click();
  await page.locator('#reminderNotifyLabel').click();
  await expect(page.locator('#pushPromptDialog')).toBeVisible();
  await page.locator('#pushPromptLaterBtn').click();
  await expect(page.locator('#calendarDialog')).toBeVisible();
  await page.locator('#calendarDays [data-calendar-date$="-30"]:not(.muted-day)').click();
  await expect(page.locator('#reminderTimeDialog')).toBeVisible();
  await page.locator('#reminderTimeInput').fill('12:00');
  await page.locator('#reminderTimeForm button[type="submit"]').click();
  await page.locator('#reminderForm button[type="submit"]').click();
  await expect(page.locator('#reminderDialog')).not.toBeVisible();
  await page.locator('#reminderList [data-edit-reminder]').filter({ hasText: 'Koniec fixácie' }).click();
  await expect(page.locator('#reminderDetailNotifyState')).toHaveText('Zapnuté');
  await expect(page.locator('#reminderDetailNotifyDescription')).toContainText('12:00');
});

test('disabling a recurring payment reminder clears its snooze label and resets the snooze state', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-disable-snooze',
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
    }],
    paymentEvents: [{
      id: 'event-snoozed',
      regular_item_id: 'payment-disable-snooze',
      due_date: '2026-12-30',
      snoozed_until: '2026-12-28T18:00:00.000Z',
      snooze_count: 2,
      paid_at: null,
      paid_by: null
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  const row = page.locator('#regularList .regular-payment-row').filter({ hasText: 'Netflix' });
  await expect(row).toContainText('Odložené do');

  await row.click();
  await page.locator('#regularDetailEditBtn').click();
  await expect(page.locator('#regularNotify')).toBeChecked();
  await page.locator('#regularDialog .regular-notification-toggle .regular-notification-switch').click();
  await expect(page.locator('#regularNotify')).not.toBeChecked();
  await page.locator('#regularForm button[type="submit"]').click();

  await expect(page.locator('#regularDialog')).toBeHidden();
  await expect(row).not.toContainText('Odložené do');
});

test('reminder and savings dialogs open without focusing an input or opening the keyboard', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });

  await page.locator('.nav-btn[data-page="reminders"]:visible').click();
  await page.locator('#addReminderBtn').click();
  await expect(page.locator('#reminderDialog')).toBeVisible();
  await expect(page.locator('#reminderDialog')).toBeFocused();
  await expect(page.locator('#reminderName')).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#reminderDialog')).toBeHidden();

  await page.locator('.nav-btn[data-page="savings"]:visible').click();
  await page.locator('#addSavingBtn').click();
  await expect(page.locator('#savingDialog')).toBeVisible();
  await expect(page.locator('#savingDialog')).toBeFocused();
  await expect(page.locator('#savingName')).not.toBeFocused();
});

test('monthly balance breakdown rows navigate to their matching sections', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } }
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('[data-scope="total"]').click();

  await page.locator('#totalBreakdown [data-total-breakdown-page="expenses"]').click();
  await expect(page.locator('#expensesPage')).toHaveClass(/active/);

  await page.locator('[data-scope="total"]').click();
  await page.locator('#totalBreakdown [data-total-breakdown-page="regular"]').click();
  await expect(page.locator('#regularPage')).toHaveClass(/active/);

  await page.locator('.nav-btn[data-page="expenses"]:visible').click();
  await page.locator('[data-scope="total"]').click();
  await page.locator('#totalBreakdown [data-total-breakdown-page="income"]').click();
  await expect(page.locator('#incomePage')).toHaveClass(/active/);
});

test('recurring payment rows show enabled and disabled reminder bells beside payment status', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-with-reminder',
      name: 'Netflix',
      amount: 9.49,
      frequency: 'Mesačne',
      date: '2026-12-30',
      kind: 'payment',
      include: true,
      notify: true,
      notify_time: '09:00'
    }, {
      id: 'payment-without-reminder',
      name: 'YouTube',
      amount: 8.99,
      frequency: 'Mesačne',
      date: '2026-12-31',
      kind: 'payment',
      include: true,
      notify: false
    }]
  });
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();

  const enabledRow = page.locator('#regularList [data-edit-regular="payment-with-reminder"]');
  const disabledRow = page.locator('#regularList [data-edit-regular="payment-without-reminder"]');
  await expect(enabledRow.locator('.regular-payment-notify-icon')).toHaveClass(/is-enabled/);
  await expect(enabledRow.locator('.regular-payment-notify-icon')).toHaveAttribute('aria-label', 'Upozornenie zapnuté');
  await expect(disabledRow.locator('.regular-payment-notify-icon')).toHaveClass(/is-disabled/);
  await expect(disabledRow.locator('.regular-payment-notify-icon')).toHaveAttribute('aria-label', 'Upozornenie vypnuté');

  await enabledRow.click();
  await expect(page.locator('#regularDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#regularDetailName')).toHaveText('Netflix');
});

test('opening a reminder push notification lands on the matching reminder detail', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'reminder-push', name: 'Poistka dom', amount: 202.46, frequency: 'Jednorazovo',
      date: '2027-11-10', kind: 'reminder', include: true, note: 'Uniqa',
      notify: true, notify_date: '2026-12-28', notify_time: '14:43'
    }]
  });

  await page.goto('/?reminder=reminder-push');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#reminderDetailPage')).toHaveClass(/active/);
  await expect(page.locator('#reminderDetailName')).toHaveText('Poistka dom');
  await expect(page.locator('#reminderDetailDate')).toHaveText('10.11.2027');
  await expect(page.locator('#reminderDetailNotifyState')).toHaveText('Zapnuté');
  await expect(page.locator('#reminderDetailNotifyDescription')).toContainText('28.12.2026');
  await expect(page.locator('#reminderDetailNotifyDescription')).toContainText('14:43');
  await expect(page.locator('#reminderDialog')).not.toBeVisible();
});


test('same-day recurring payment reminder keeps the due-date wording', async ({ page }) => {
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-same-day-reminder', name: 'Netflix', amount: 9.49, frequency: 'Mesačne',
      date: '2026-12-30', kind: 'payment', include: true, note: '',
      notify: true, notify_date: null, notify_time: '17:39', notify_days_before: 0
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#regularList [data-edit-regular="payment-same-day-reminder"]').click();

  await expect(page.locator('#regularDetailNotifyDescription')).toHaveText('Upozornenie v deň splatnosti o 17:39.');
});


test('recurring payment detail keeps five recent payments and opens the complete amount history', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-29T12:00:00') });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-history',
      name: 'Internet',
      amount: 29,
      frequency: 'Mesačne',
      date: '2026-12-30',
      kind: 'payment',
      include: true,
      note: '',
      notify: false
    }],
    paymentEvents: [
      { id: 'history-1', regular_item_id: 'payment-history', due_date: '2026-07-30', paid_at: '2026-07-30T10:00:00.000Z', paid_amount: 25, paidAmount: 25, amount: 25 },
      { id: 'history-2', regular_item_id: 'payment-history', due_date: '2026-08-30', paid_at: '2026-08-30T10:00:00.000Z', paid_amount: 25, paidAmount: 25, amount: 25 },
      { id: 'history-3', regular_item_id: 'payment-history', due_date: '2026-09-30', paid_at: '2026-09-30T10:00:00.000Z', paid_amount: 26, paidAmount: 26, amount: 26 },
      { id: 'history-4', regular_item_id: 'payment-history', due_date: '2026-10-30', paid_at: '2026-10-30T10:00:00.000Z', paid_amount: 27, paidAmount: 27, amount: 27 },
      { id: 'history-5', regular_item_id: 'payment-history', due_date: '2026-11-30', paid_at: '2026-11-30T10:00:00.000Z', paid_amount: 29, paidAmount: 29, amount: 29 },
      { id: 'history-6', regular_item_id: 'payment-history', due_date: '2026-12-30', paid_at: '2026-12-29T10:00:00.000Z', paid_amount: 29, paidAmount: 29, amount: 29 }
    ]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#regularList [data-edit-regular="payment-history"]').click();

  await expect(page.locator('#regularDetailHistory .regular-detail-history-row')).toHaveCount(5);
  await page.locator('#openRegularPaymentHistoryBtn').click();
  await expect(page.locator('#regularPaymentHistoryDialog')).toBeVisible();
  await expect(page.locator('#regularPaymentHistoryList .regular-payment-history-entry')).toHaveCount(6);
  await page.locator('#regularPaymentHistoryDialog [data-close]').first().click();
  await expect(page.locator('#regularPaymentHistoryDialog')).not.toBeVisible();
});


test('marking a recurring payment stores its amount in the complete payment history', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-29T12:00:00') });
  await installSupabaseMock(page, {
    session: { access_token: 'test-token', user: { id: 'user-1', email: 'owner@example.com' } },
    regularItems: [{
      id: 'payment-amount-capture',
      name: 'Internet',
      amount: 29,
      frequency: 'Mesačne',
      date: '2026-12-30',
      kind: 'payment',
      include: true,
      note: '',
      notify: false
    }]
  });

  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 10000 });
  await page.locator('.nav-btn[data-page="regular"]:visible').click();
  await page.locator('#regularList [data-edit-regular="payment-amount-capture"]').click();
  await page.locator('#regularDetailPaidBtn').click();
  await expect(page.locator('#regularDetailHistory .regular-detail-history-row')).toContainText('29,00');
  await page.locator('#openRegularPaymentHistoryBtn').click();
  await expect(page.locator('#regularPaymentHistoryList')).toContainText('29,00');
});
