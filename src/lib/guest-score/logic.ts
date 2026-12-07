/**
 * The guest score, the pure part (agreed 7 Dec 2026, admin only, never shown
 * to guests). Elo-like: everyone starts at 1000; the only plus is a tablemate
 * picking you in feedback ("wie wil je vaker zien"), worth more from a picker
 * with a high score, more from a picker who picked few people, and less the
 * higher you already are. Not being picked costs nothing, no-shows do not
 * count. Next to the score: how many tablemates rated you (gave feedback
 * while sitting with you), so a thin score shows as such. Meldingen: the
 * first is a flag only; from the second reporter on, points go off.
 */

export const START = 1000;
export const K = 32;
/** Fewer raters than this: picks count double, and the score is "thin". */
export const SURE_RATERS = 5;
/** An anchor for the seating: this score with SURE_RATERS raters or more. */
export const ANCHOR_SCORE = 1100;

export type ScoreBooking = {
  bookingId: string;
  /** Who it is across Sundays: the customer id, or the email without one. */
  person: string;
  eventId: string;
  startsAt: string;
  groupId: string | null;
  /** Paid, not cancelled, not a no-show. */
  came: boolean;
  /** Filled in feedback. */
  gave: boolean;
  /** Booking ids they picked to see again. */
  wantToSee: string[];
};

/** A melding about tablemates: who reported, about which bookings. */
export type ScoreReport = { reporterBookingId: string; about: string[] };

export type GuestScore = {
  score: number;
  /** Tablemates who gave feedback while sitting with them (or picked them). */
  raters: number;
  /** Times picked. */
  picks: number;
  /** Different people who reported them. */
  reports: number;
  /** Per Sunday they came: what it added. */
  history: { eventId: string; startsAt: string; gain: number; raters: number; picks: number }[];
};

/** The chance-like expectation of a score against the start (Elo). */
export function expected(score: number): number {
  return 1 / (1 + 10 ** ((START - score) / 400));
}

/** What one pick adds. */
export function pickGain(input: { pickerScore: number; picked: number; receiverScore: number; receiverRaters: number }): number {
  const k = input.receiverRaters < SURE_RATERS ? 2 * K : K;
  return (k * (input.pickerScore / START) * (1 - expected(input.receiverScore))) / Math.max(1, input.picked);
}

export function isAnchor(s: Pick<GuestScore, "score" | "raters">): boolean {
  return s.score >= ANCHOR_SCORE && s.raters >= SURE_RATERS;
}

/** Every guest's score from all Sundays, oldest first. */
export function computeGuestScores(bookings: readonly ScoreBooking[], reports: readonly ScoreReport[] = []): Map<string, GuestScore> {
  const out = new Map<string, GuestScore>();
  const of = (person: string) => {
    let s = out.get(person);
    if (!s) out.set(person, (s = { score: START, raters: 0, picks: 0, reports: 0, history: [] }));
    return s;
  };
  const byId = new Map(bookings.map((b) => [b.bookingId, b]));
  const sundays = new Map<string, ScoreBooking[]>();
  for (const b of bookings) {
    if (!b.came) continue;
    const list = sundays.get(b.eventId) ?? [];
    list.push(b);
    sundays.set(b.eventId, list);
  }
  const ordered = [...sundays.values()].sort((a, b) => a[0]!.startsAt.localeCompare(b[0]!.startsAt));

  for (const here of ordered) {
    // Everyone's standing before this Sunday: one Sunday's picks do not feed each other.
    const before = new Map(here.map((b) => [b.person, { score: of(b.person).score, raters: of(b.person).raters }]));
    const gain = new Map<string, { gain: number; raters: number; picks: number }>();
    const at = (person: string) => {
      let g = gain.get(person);
      if (!g) gain.set(person, (g = { gain: 0, raters: 0, picks: 0 }));
      return g;
    };
    for (const b of here) at(b.person);
    for (const giver of here.filter((b) => b.gave)) {
      const chosen = [...new Set(giver.wantToSee)]
        .map((id) => byId.get(id))
        .filter((x): x is ScoreBooking => Boolean(x && x.came && x.eventId === giver.eventId && x.person !== giver.person));
      const chosenPeople = new Set(chosen.map((x) => x.person));
      for (const mate of here) {
        if (mate.person === giver.person) continue;
        const sameTable = giver.groupId ? mate.groupId === giver.groupId : true;
        if (sameTable || chosenPeople.has(mate.person)) at(mate.person).raters += 1;
      }
      for (const x of chosen) {
        const receiver = before.get(x.person)!;
        at(x.person).gain += pickGain({ pickerScore: before.get(giver.person)!.score, picked: chosen.length, receiverScore: receiver.score, receiverRaters: receiver.raters });
        at(x.person).picks += 1;
      }
    }
    for (const [person, g] of gain) {
      const s = of(person);
      s.score += g.gain;
      s.raters += g.raters;
      s.picks += g.picks;
      s.history.push({ eventId: here[0]!.eventId, startsAt: here[0]!.startsAt, gain: g.gain, raters: g.raters, picks: g.picks });
    }
  }

  // Meldingen: per person the different reporters; from the second one, points off.
  const reporters = new Map<string, string[]>();
  for (const r of reports) {
    const reporter = byId.get(r.reporterBookingId)?.person ?? r.reporterBookingId;
    for (const id of new Set(r.about)) {
      const about = byId.get(id);
      // A melding about someone who did not come is about the empty chair, not about them.
      if (!about || !about.came || about.person === reporter) continue;
      const person = about.person;
      const list = reporters.get(person) ?? [];
      if (!list.includes(reporter)) list.push(reporter);
      reporters.set(person, list);
    }
  }
  for (const [person, list] of reporters) {
    const s = of(person);
    s.reports = list.length;
    for (const reporter of list.slice(1)) s.score -= K * ((out.get(reporter)?.score ?? START) / START);
  }
  return out;
}

/** The small, serialisable form a list row needs. */
export type ScoreBadgeData = { score: number; raters: number; reports: number; anchor: boolean };

export function badgeData(s: GuestScore | null): ScoreBadgeData | null {
  return s ? { score: Math.round(s.score), raters: s.raters, reports: s.reports, anchor: isAnchor(s) } : null;
}
