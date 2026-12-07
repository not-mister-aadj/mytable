/**
 * "Jouw tafel" Sunday Table series, the pure part: which dates a series has,
 * given its rhythm, the pauses and the dates an admin removed. Dates are
 * "YYYY-MM-DD" (Amsterdam calendar days) throughout.
 */

import { isPublicHoliday } from "@/lib/dutch-holidays";

/** How far ahead tables are created: 10 weeks, so every city always has
 * its next two dates (JOUW_TAFEL_DATES_PER_CITY), also when a series starts
 * a few weeks from now. */
export const SERIES_HORIZON_DAYS = 70;

/** A table still "Binnenkort" this close to its date gets flagged in admin. */
export const SERIES_WARN_DAYS = 21;

export type SeriesRhythm = {
  firstDate: string;
  intervalWeeks: number;
  active: boolean;
};

export type SeriesPause = { startsOn: string; endsOn: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** `iso` plus `days` calendar days. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

export function isPaused(date: string, pauses: readonly SeriesPause[]): boolean {
  return pauses.some((p) => date >= p.startsOn && date <= p.endsOn);
}

/** A Sunday the rotation uses: not in a pause and not a public holiday. */
export function isOpenSunday(date: string, pauses: readonly SeriesPause[] = []): boolean {
  return !isPaused(date, pauses) && !isPublicHoliday(date);
}

/**
 * The dates a series should have a table on, from `from` up to and
 * including `to`: every `intervalWeeks`-th open Sunday from its first date.
 * A Sunday in a pause or on a public holiday does not count, so the series
 * moves a week later and so does every city after it: with all cities one
 * week apart and the interval equal to the number of cities, every Sunday
 * has exactly one city (rotation since 7 Dec 2026). A date an admin removed still
 * counts, it just gets no table. Nothing for an inactive series.
 */
export function seriesDates(
  series: SeriesRhythm,
  window: { from: string; to: string },
  pauses: readonly SeriesPause[] = [],
  skipped: ReadonlySet<string> = new Set(),
): string[] {
  if (!series.active || !isIsoDate(series.firstDate)) return [];
  const every = Math.max(1, Math.floor(series.intervalWeeks));
  const out: string[] = [];
  let open = 0;
  for (let date = series.firstDate; date <= window.to; date = addDays(date, 7)) {
    if (!isOpenSunday(date, pauses)) continue;
    if (open % every === 0 && date >= window.from && !skipped.has(date)) out.push(date);
    open += 1;
  }
  return out;
}

/** The window the cron fills: today (a table today is still made, unless it
 * exists) up to SERIES_HORIZON_DAYS ahead. */
export function seriesWindow(today: string, horizonDays = SERIES_HORIZON_DAYS): { from: string; to: string } {
  return { from: today, to: addDays(today, horizonDays) };
}

/** How many upcoming dates every series always has (the dates shown per
 * city), however far a pause pushes them. */
export const SERIES_MIN_UPCOMING = 2;

/**
 * The dates the cron makes for a series: every date within the window,
 * and at least its next SERIES_MIN_UPCOMING dates even past the window (a
 * break or a later start would otherwise leave a city with one date).
 */
export function datesToCreate(
  series: SeriesRhythm,
  window: { from: string; to: string },
  pauses: readonly SeriesPause[] = [],
  skipped: ReadonlySet<string> = new Set(),
  minUpcoming: number = SERIES_MIN_UPCOMING,
): string[] {
  const inWindow = seriesDates(series, window, pauses, skipped);
  if (inWindow.length >= minUpcoming) return inWindow;
  // Look up to a year ahead for the missing ones.
  const ahead = seriesDates(series, { from: window.from, to: addDays(window.from, 365) }, pauses, skipped);
  return ahead.slice(0, Math.max(minUpcoming, inWindow.length));
}

/** "14:00" style, 00:00 to 23:59. */
export function isStartTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
