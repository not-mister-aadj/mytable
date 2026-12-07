// Dutch public holidays, as "YYYY-MM-DD" calendar days. Shared by the invite
// send window and the Sunday Social rotation.

/** Easter Sunday (Gregorian, anonymous algorithm) as YYYY-MM-DD. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The public holidays: New Year, Easter (Sunday and Monday), King's Day
 * (the 26th when the 27th is a Sunday), Liberation Day, Ascension,
 * Pentecost (Sunday and Monday) and Christmas (both days).
 */
export function isPublicHoliday(day: string): boolean {
  const year = Number(day.slice(0, 4));
  const easter = easterSunday(year);
  const kingsDay = new Date(`${year}-04-27T12:00:00Z`).getUTCDay() === 0 ? `${year}-04-26` : `${year}-04-27`;
  return new Set([
    `${year}-01-01`,
    easter,
    shiftDay(easter, 1),
    kingsDay,
    `${year}-05-05`,
    shiftDay(easter, 39),
    shiftDay(easter, 49),
    shiftDay(easter, 50),
    `${year}-12-25`,
    `${year}-12-26`,
  ]).has(day);
}

/** Public holidays plus Good Friday, Christmas Eve and New Year's Eve. */
export function isHolidayOrEve(day: string): boolean {
  const year = Number(day.slice(0, 4));
  const extra = [shiftDay(easterSunday(year), -2), `${year}-12-24`, `${year}-12-31`];
  return isPublicHoliday(day) || extra.includes(day);
}
