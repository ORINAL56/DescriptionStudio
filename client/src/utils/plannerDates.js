export const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
export const THAI_WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

export const PLANNER_STATUS_CONFIG = {
  Published: {
    value: 'Published',
    label: 'โพสต์แล้ว',
    englishLabel: 'Published',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
    ringClass: 'ring-emerald-200',
  },
  Scheduled: {
    value: 'Scheduled',
    label: 'กำหนดเวลาแล้ว',
    englishLabel: 'Scheduled',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
    dotClass: 'bg-orange-500',
    ringClass: 'ring-orange-200',
  },
  Planned: {
    value: 'Planned',
    label: 'วางแผนไว้',
    englishLabel: 'Planned',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    dotClass: 'bg-sky-500',
    ringClass: 'ring-sky-200',
  },
  Draft: {
    value: 'Draft',
    label: 'ฉบับร่าง',
    englishLabel: 'Draft',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    dotClass: 'bg-slate-400',
    ringClass: 'ring-slate-200',
  },
};

export function toDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateKey(dateKey) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return new Date();
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getTodayKey() {
  return toDateKey(new Date());
}

export function getMonthKey(date) {
  const d = date instanceof Date ? date : parseDateKey(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function addDaysToDate(date, days) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return next;
}

export function getWeekDates(anchorDate) {
  const base = anchorDate instanceof Date ? anchorDate : parseDateKey(anchorDate);
  const sunday = addDaysToDate(base, -base.getDay());
  return Array.from({ length: 7 }, (_, i) => addDaysToDate(sunday, i));
}

export function getMonthGridDates(anchorDate) {
  const base = anchorDate instanceof Date ? anchorDate : parseDateKey(anchorDate);
  const firstOfMonth = new Date(base.getFullYear(), base.getMonth(), 1);
  const lastOfMonth = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  const gridStart = addDaysToDate(firstOfMonth, -firstOfMonth.getDay());
  const gridEnd = addDaysToDate(lastOfMonth, 6 - lastOfMonth.getDay());

  const dates = [];
  let cursor = gridStart;
  while (cursor <= gridEnd) {
    dates.push(cursor);
    cursor = addDaysToDate(cursor, 1);
  }
  return dates;
}

export function formatThaiDate(dateKey) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey).slice(0, 10))) return '-';
  const [y, m, d] = String(dateKey).slice(0, 10).split('-').map(Number);
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

export function formatThaiShortDate(dateKey) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey).slice(0, 10))) return '-';
  const [y, m, d] = String(dateKey).slice(0, 10).split('-').map(Number);
  const beShort = String(y + 543).slice(-2);
  return `${d} ${THAI_MONTHS_SHORT[m - 1]} ${beShort}`;
}

export function formatWeekRangeThai(weekDates) {
  if (!Array.isArray(weekDates) || weekDates.length < 7) return '';
  const start = weekDates[0];
  const end = weekDates[6];
  const startBe = start.getFullYear() + 543;
  const endBe = end.getFullYear() + 543;

  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()} – ${end.getDate()} ${THAI_MONTHS[start.getMonth()]} ${startBe}`;
  }
  if (start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()} ${THAI_MONTHS_SHORT[start.getMonth()]} – ${end.getDate()} ${THAI_MONTHS_SHORT[end.getMonth()]} ${endBe}`;
  }
  return `${start.getDate()} ${THAI_MONTHS_SHORT[start.getMonth()]} ${startBe} – ${end.getDate()} ${THAI_MONTHS_SHORT[end.getMonth()]} ${endBe}`;
}

export function formatMonthTitleThai(anchorDate) {
  const d = anchorDate instanceof Date ? anchorDate : parseDateKey(anchorDate);
  return `${THAI_MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`;
}
