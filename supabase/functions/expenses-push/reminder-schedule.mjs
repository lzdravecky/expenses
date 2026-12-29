function addDaysToDate(date, days) {
  const [year, month, day] = String(date || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  const value = new Date(Date.UTC(year, month - 1, day + Number(days || 0)));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
}

function paymentDueDate(date, frequency, today) {
  if (!date) return null;
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return null;
  const iso = value => `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
  let candidate = new Date(Date.UTC(year, month - 1, day));
  if (frequency === 'Jednorazovo') return iso(candidate) >= today ? iso(candidate) : null;
  const step = frequency === 'Ročne' ? 12 : frequency === 'Štvrťročne' ? 3 : 1;
  while (iso(candidate) < today) {
    const target = new Date(Date.UTC(candidate.getUTCFullYear(), candidate.getUTCMonth() + step, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    candidate = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, lastDay)));
  }
  return iso(candidate);
}

function monthlyNotificationDate(notifyDate, today) {
  const [year, month] = today.split('-').map(Number);
  if (!year || !month) return null;
  const requestedDay = Number(String(notifyDate || '2000-01-10').slice(-2)) || 10;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.max(1, Math.min(lastDay, requestedDay));
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function paymentNotificationSchedule({ date, frequency, notifyDate, notifyDaysBefore = 0, notifyRepeat = true, today }) {
  if (!today) return { dueDate: null, notificationDate: null };
  if (!date) {
    const notificationDate = monthlyNotificationDate(notifyDate, today);
    if (!notifyRepeat && notificationDate < today) return { dueDate: null, notificationDate: null };
    return {
      dueDate: notificationDate ? `${today.slice(0, 7)}-01` : null,
      notificationDate
    };
  }
  const dueDate = !notifyRepeat && date && frequency !== 'Jednorazovo'
    ? (date >= today ? date : null)
    : paymentDueDate(date, frequency, today);
  const daysBefore = Math.max(0, Math.min(30, Number(notifyDaysBefore) || 0));
  return {
    dueDate,
    notificationDate: dueDate ? addDaysToDate(dueDate, -daysBefore) : null
  };
}


function reminderNotificationDate({ notifyDate, frequency, today }) {
  if (!notifyDate || !today) return null;
  if (!frequency || frequency === 'Jednorazovo') return notifyDate;
  const step = frequency === 'Mesačne' ? 1
    : frequency === 'Štvrťročne' ? 3
    : frequency === 'Ročne' ? 12
    : frequency === 'Každé 2 roky' ? 24
    : frequency === 'Každé 3 roky' ? 36
    : frequency === 'Každých 5 rokov' ? 60 : 12;
  const [year, month, day] = notifyDate.split('-').map(Number);
  if (!year || !month || !day) return null;
  let candidate = new Date(Date.UTC(year, month - 1, day));
  const iso = value => value.getUTCFullYear() + '-' + String(value.getUTCMonth() + 1).padStart(2, '0') + '-' + String(value.getUTCDate()).padStart(2, '0');
  while (iso(candidate) < today) {
    const target = new Date(Date.UTC(candidate.getUTCFullYear(), candidate.getUTCMonth() + step, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    candidate = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, lastDay)));
  }
  return iso(candidate);
}

export { addDaysToDate, paymentDueDate, monthlyNotificationDate, paymentNotificationSchedule, reminderNotificationDate };
