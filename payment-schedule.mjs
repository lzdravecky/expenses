export function nextPaymentDate(date, frequency, fromDate = new Date(), paidDates = []) {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return '';
  let candidate = new Date(year, month - 1, day);
  const toISO = value => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  const start = toISO(fromDate);
  const paid = new Set(paidDates);
  if (frequency === 'Jednorazovo') {
    const value = toISO(candidate);
    return value >= start && !paid.has(value) ? value : '';
  }
  const step = frequency === 'Ročne' ? 12 : frequency === 'Štvrťročne' ? 3 : 1;
  while (toISO(candidate) < start || (toISO(candidate) === start && paid.has(toISO(candidate)))) {
    const target = new Date(candidate.getFullYear(), candidate.getMonth() + step, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    candidate = new Date(target.getFullYear(), target.getMonth(), Math.min(day, lastDay));
  }
  return toISO(candidate);
}
