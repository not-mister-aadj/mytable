import { cache } from "react";
import { sql } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/db/index";
import { computeGuestScores, isAnchor, SURE_RATERS, type GuestScore, type ScoreBooking, type ScoreReport } from "@/lib/guest-score/logic";

export { badgeData, type ScoreBadgeData } from "@/lib/guest-score/logic";

/** The key of a person across Sundays: their customer id, else the email. */
export function scorePerson(customerId: string | null, email: string): string {
  return customerId ?? `email:${email.trim().toLowerCase()}`;
}

export type GuestScores = {
  /** By scorePerson(...). */
  byPerson: Map<string, GuestScore>;
  /** The same scores by lowercased email, for views that only know the email. */
  byEmail: Map<string, GuestScore>;
  /** City per event id, for a guest's history. */
  eventCity: Map<string, string>;
};

type Row = {
  booking_id: string;
  customer_id: string | null;
  email: string;
  event_id: string;
  city: string;
  starts_at: Date | string;
  group_id: string | null;
  came: boolean;
  gave: boolean;
  want_to_see: string[] | null;
};

const loadRaw = cache(async () => {
  if (!isDbConfigured()) return { rows: [] as Row[], reports: [] as { booking_id: string; about: string[] }[] };
  const db = getDb();
  const rows = (await db.execute(sql`
    select b.id as booking_id, b.customer_id, b.email, b.event_id, e.city, e.starts_at, b.group_id,
           (b.payment_status = 'paid' and b.lifecycle_status = 'active' and b.no_show_at is null) as came,
           (f.id is not null) as gave,
           f.want_to_see
      from bookings b
      join events e on e.id = b.event_id
      left join booking_feedback f on f.booking_id = b.id
     where e.starts_at < now() and e.experience_type in ('jouw-tafel', 'sunday-table')
  `)) as unknown as Row[];
  const reports = (await db.execute(sql`
    select booking_id, about from feedback_reports where jsonb_array_length(about) > 0
  `)) as unknown as { booking_id: string; about: string[] }[];
  return { rows, reports };
});

/** Every guest's score from all past Sunday Socials, once per request. */
export const loadGuestScores = cache(async (): Promise<GuestScores> => {
  const { rows, reports } = await loadRaw();
  const bookings: ScoreBooking[] = rows.map((r) => ({
    bookingId: r.booking_id,
    person: scorePerson(r.customer_id, r.email),
    eventId: r.event_id,
    startsAt: new Date(r.starts_at).toISOString(),
    groupId: r.group_id,
    came: Boolean(r.came),
    gave: Boolean(r.gave),
    wantToSee: r.want_to_see ?? [],
  }));
  const byPerson = computeGuestScores(
    bookings,
    reports.map((r): ScoreReport => ({ reporterBookingId: r.booking_id, about: r.about ?? [] })),
  );
  const byEmail = new Map<string, GuestScore>();
  for (const r of rows) {
    const s = byPerson.get(scorePerson(r.customer_id, r.email));
    if (s) byEmail.set(r.email.trim().toLowerCase(), s);
  }
  const eventCity = new Map(rows.map((r) => [r.event_id, r.city]));
  return { byPerson, byEmail, eventCity };
});

export type GuestScoreStats = {
  guests: number;
  sure: number;
  anchors: number;
  anchorsByCity: { city: string; anchors: number; guests: number }[];
  flagged: number;
  /** 25-point buckets, lowest first: { from, count }. */
  spread: { from: number; count: number }[];
  /** Per Sunday: who came and how many filled in feedback, and picked someone. */
  perSunday: { startsAt: string; city: string; came: number; gave: number; picked: number }[];
};

/** The Gastscore block in Cijfers: all Sundays so far. */
export const loadGuestScoreStats = cache(async (): Promise<GuestScoreStats> => {
  const [{ rows }, scores] = await Promise.all([loadRaw(), loadGuestScores()]);
  // A guest's city: where they last came.
  const lastCity = new Map<string, { at: string; city: string }>();
  const sundays = new Map<string, GuestScoreStats["perSunday"][number]>();
  for (const r of rows) {
    if (!r.came) continue;
    const at = new Date(r.starts_at).toISOString();
    const person = scorePerson(r.customer_id, r.email);
    const prev = lastCity.get(person);
    if (!prev || prev.at < at) lastCity.set(person, { at, city: r.city });
    const s = sundays.get(r.event_id) ?? { startsAt: at, city: r.city, came: 0, gave: 0, picked: 0 };
    s.came += 1;
    if (r.gave) s.gave += 1;
    if (r.gave && (r.want_to_see?.length ?? 0) > 0) s.picked += 1;
    sundays.set(r.event_id, s);
  }
  const people = [...scores.byPerson.entries()].filter(([p]) => lastCity.has(p));
  const byCity = new Map<string, { city: string; anchors: number; guests: number }>();
  const buckets = new Map<number, number>();
  let sure = 0;
  let anchors = 0;
  let flagged = 0;
  for (const [person, s] of people) {
    const city = lastCity.get(person)!.city;
    const c = byCity.get(city) ?? { city, anchors: 0, guests: 0 };
    c.guests += 1;
    if (s.raters >= SURE_RATERS) sure += 1;
    if (isAnchor(s)) {
      anchors += 1;
      c.anchors += 1;
    }
    if (s.reports > 0) flagged += 1;
    byCity.set(city, c);
    const from = Math.floor(s.score / 25) * 25;
    buckets.set(from, (buckets.get(from) ?? 0) + 1);
  }
  const froms = [...buckets.keys()];
  const spread: GuestScoreStats["spread"] = [];
  if (froms.length) for (let f = Math.min(...froms); f <= Math.max(...froms); f += 25) spread.push({ from: f, count: buckets.get(f) ?? 0 });
  return {
    guests: people.length,
    sure,
    anchors,
    anchorsByCity: [...byCity.values()].sort((a, b) => a.city.localeCompare(b.city)),
    flagged,
    spread,
    perSunday: [...sundays.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
  };
});

/** One guest's score for a view: null when they never came. */
export function scoreFor(scores: GuestScores, customerId: string | null, email: string): GuestScore | null {
  return scores.byPerson.get(scorePerson(customerId, email)) ?? scores.byEmail.get(email.trim().toLowerCase()) ?? null;
}
