/**
 * The guest score, the pure part (agreed 7 Dec 2026, reworked 8 Dec 2026;
 * admin only, never shown to guests). It says how often tablemates pick you
 * ("wie wil je vaker zien"), compared with the average guest: picked by more
 * of your tablemates than average and you rise above 1000, by fewer and you
 * sink a little below. Coming often does not lift you by itself.
 *
 * - Raters: tablemates who gave feedback while sitting with you (or picked
 *   you from another table).
 * - A pick counts fully when the picker chose one or two people, less when
 *   they chose more, and a little more from a picker with a high score.
 * - Everyone starts with PRIOR imagined raters at the average pick rate, so
 *   a new guest stands at 1000 and one lucky pick does not shoot them up.
 * - Meldingen: the first is a flag only; from the second reporter on,
 *   points go off.
 */

export const START = 1000;
/** Points per melding, from the second reporter on (times the reporter's score / START). */
export const K = 32;
/** Fewer raters than this: the score is "thin". */
export const SURE_RATERS = 5;
/** An anchor for the seating: this score with SURE_RATERS raters or more. */
export const ANCHOR_SCORE = 1100;
/** Imagined raters at the average pick rate everyone starts with. */
export const PRIOR = 5;
/** Points per unit of pick rate above or below average. */
export const SCALE = 500;
/** Picks up to this many count fully; more and each counts less. */
export const FULL_PICKS = 2;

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
  /** Picks after weighting (how many the picker chose, the picker's score). */
  weightedPicks: number;
  /** Different people who reported them. */
  reports: number;
  /** Per Sunday they came: how the score moved. */
  history: { eventId: string; startsAt: string; gain: number; raters: number; picks: number }[];
};

/** What one pick weighs: less when the picker chose many, more from a high scorer. */
export function pickWeight(input: { picked: number; pickerScore: number }): number {
  return Math.min(1, FULL_PICKS / Math.max(1, input.picked)) * (input.pickerScore / START);
}

/** The score from weighted picks and raters, against the average pick rate. */
export function rateScore(input: { weightedPicks: number; raters: number; baseRate: number }): number {
  const rate = (input.weightedPicks + PRIOR * input.baseRate) / (input.raters + PRIOR);
  return START + SCALE * (rate - input.baseRate);
}

export function isAnchor(s: Pick<GuestScore, "score" | "raters">): boolean {
  return s.score >= ANCHOR_SCORE && s.raters >= SURE_RATERS;
}

type Giving = { giver: ScoreBooking; chosen: ScoreBooking[]; rated: ScoreBooking[] };

/** Per Sunday, oldest first: who gave feedback, whom they picked and whom they rated. */
function sundaysOf(bookings: readonly ScoreBooking[], byId: Map<string, ScoreBooking>) {
  const sundays = new Map<string, ScoreBooking[]>();
  for (const b of bookings) {
    if (!b.came) continue;
    const list = sundays.get(b.eventId) ?? [];
    list.push(b);
    sundays.set(b.eventId, list);
  }
  return [...sundays.values()]
    .sort((a, b) => a[0]!.startsAt.localeCompare(b[0]!.startsAt))
    .map((here) => ({
      here,
      givings: here
        .filter((b) => b.gave)
        .map((giver): Giving => {
          const chosen = [...new Set(giver.wantToSee)]
            .map((id) => byId.get(id))
            .filter((x): x is ScoreBooking => Boolean(x && x.came && x.eventId === giver.eventId && x.person !== giver.person));
          const chosenPeople = new Set(chosen.map((x) => x.person));
          const rated = here.filter(
            (mate) => mate.person !== giver.person && ((giver.groupId ? mate.groupId === giver.groupId : true) || chosenPeople.has(mate.person)),
          );
          return { giver, chosen, rated };
        }),
    }));
}

/** Every guest's score from all Sundays, oldest first. */
export function computeGuestScores(bookings: readonly ScoreBooking[], reports: readonly ScoreReport[] = []): Map<string, GuestScore> {
  const byId = new Map(bookings.map((b) => [b.bookingId, b]));
  const sundays = sundaysOf(bookings, byId);

  // The average pick rate over everything: what "average" means for the score.
  let allRaters = 0;
  let allPicks = 0;
  for (const { givings } of sundays)
    for (const g of givings) {
      allRaters += g.rated.length;
      allPicks += g.chosen.length * Math.min(1, FULL_PICKS / Math.max(1, g.chosen.length));
    }
  const baseRate = allRaters > 0 ? allPicks / allRaters : 0;

  const out = new Map<string, GuestScore>();
  const of = (person: string) => {
    let s = out.get(person);
    if (!s) out.set(person, (s = { score: START, raters: 0, picks: 0, weightedPicks: 0, reports: 0, history: [] }));
    return s;
  };

  for (const { here, givings } of sundays) {
    // Everyone's score before this Sunday: one Sunday's picks do not feed each other.
    const before = new Map(here.map((b) => [b.person, of(b.person).score]));
    const add = new Map<string, { raters: number; picks: number; weighted: number }>();
    const at = (person: string) => {
      let a = add.get(person);
      if (!a) add.set(person, (a = { raters: 0, picks: 0, weighted: 0 }));
      return a;
    };
    for (const b of here) at(b.person);
    for (const { giver, chosen, rated } of givings) {
      for (const mate of rated) at(mate.person).raters += 1;
      const weight = pickWeight({ picked: chosen.length, pickerScore: before.get(giver.person)! });
      for (const x of chosen) {
        at(x.person).picks += 1;
        at(x.person).weighted += weight;
      }
    }
    for (const [person, a] of add) {
      const s = of(person);
      s.raters += a.raters;
      s.picks += a.picks;
      s.weightedPicks += a.weighted;
      const next = rateScore({ weightedPicks: s.weightedPicks, raters: s.raters, baseRate });
      s.history.push({ eventId: here[0]!.eventId, startsAt: here[0]!.startsAt, gain: next - s.score, raters: a.raters, picks: a.picks });
      s.score = next;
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
export type ScoreBadgeData = { score: number; raters: number; picks: number; reports: number; anchor: boolean };

export function badgeData(s: GuestScore | null): ScoreBadgeData | null {
  return s ? { score: Math.round(s.score), raters: s.raters, picks: s.picks, reports: s.reports, anchor: isAnchor(s) } : null;
}
