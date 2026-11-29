/**
 * "Ook iemand van een andere tafel gesproken?" on the feedback page: guests
 * at the other tables in the same bar. Who we sent a tip about ("aan tafel 4
 * zit Lisa") shows up front in the sheet; then the other tables.
 */

export type OtherGuest = { bookingId: string; firstName: string; photoUrl: string | null; table: number | null; tip: boolean };

/** events.extras.tips: [{ to, about }], booking ids; `to` got a tip about `about`. */
export function tipsFor(extras: unknown, bookingId: string): Set<string> {
  const raw = extras && typeof extras === "object" ? (extras as Record<string, unknown>).tips : null;
  if (!Array.isArray(raw)) return new Set();
  return new Set(
    raw
      .filter((t): t is { to: string; about: string } => Boolean(t) && typeof t.to === "string" && typeof t.about === "string")
      .filter((t) => t.to === bookingId)
      .map((t) => t.about),
  );
}

/** Tips first, then by table, then by name. */
export function orderOthers(others: OtherGuest[]): OtherGuest[] {
  return [...others].sort(
    (a, b) =>
      Number(b.tip) - Number(a.tip) ||
      (a.table ?? 999) - (b.table ?? 999) ||
      a.firstName.localeCompare(b.firstName),
  );
}
