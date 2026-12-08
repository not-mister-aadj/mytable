import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { monthlyTargetCents } from "@/lib/admin/monthly-target";
import { MEMBERSHIP_PLANS } from "@/lib/membership/plans";
import { getFunnelPeople } from "@/lib/posthog/admin-stats";
import type { FunnelStep } from "@/lib/posthog/admin-stats";

/** Everything on the Cijfers tabs for a chosen range of months. Money in
 * cents. Revenue has two streams, always shown apart: tickets count by the
 * date of the Sunday (like the target in the founder's doc), memberships by
 * the day the invoice was paid. Ad cost per ticket and ROAS count by booking
 * date, the same days the ad money was spent. Charts show all history in
 * weeks, months or quarters, with the chosen range highlighted. */

const SUNDAYS = `('${SUNDAY_SOCIAL_TYPE}', '${JOUW_TAFEL_TYPE}')`;
const PAID = `b.payment_status = 'paid' and b.lifecycle_status in ('active', 'transferred')`;
/** Everyone who signed up anywhere, one row per email, city and moment (test addresses left out). */
const PEOPLE = String.raw`(
  select email, city, at from (
    select lower(email) as email, city, created_at as at from waitlist_signups
    union all select lower(b.email), e.city, b.created_at from bookings b join events e on e.id = b.event_id where b.payment_status = 'paid'
    union all select lower(n.email), e.city, n.created_at from event_notify_signups n join events e on e.id = n.event_id
    union all select lower(email), state->'answers'->>'city', created_at from jouw_tafel_guests where email is not null
    union all select lower(email), coalesce(raw_user_meta_data->>'city', raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'city'), created_at
      from auth.users where email is not null
  ) s
  where email !~ '@example\.(com|org|net)$' and email !~ '\.(invalid|test|example|localhost)$'
    and split_part(email, '@', 1) !~ '(\+test|^test[-._+0-9])'
)`;
/** The one definition of a returning guest: they sat at an earlier MyTable
 * event (any format, also the summer tastings), so a paid booking that wasn't
 * moved away, cancelled late or missed. `email` and `startsAt` are SQL. */
export const earlierVisit = (email: string, startsAt: string) => `exists (
  select 1 from bookings p join events pe on pe.id = p.event_id
  where lower(trim(p.email)) = ${email} and p.payment_status = 'paid' and p.lifecycle_status = 'active'
    and p.no_show_at is null and p.cancelled_late_at is null and pe.starts_at < ${startsAt})`;
/** Seats and guests count active bookings only: a moved booking is counted at its new Sunday. */
const SEATED = `b.payment_status = 'paid' and b.lifecycle_status = 'active'`;
/** A sale: a paid booking that wasn't made by moving another one; free tickets (gifts) are not sales. */
const SALE = `b.payment_status = 'paid' and b.transferred_from_booking_id is null and b.amount_cents > 0`;
/** Unit economics, cohorts and charts start with the Sunday Socials (August
 * 2026); the June and July tastings were a different product at €49. */
const SINCE = "2026-08-01";
/** The first month with any paid event ("Alles"). */
export const FIRST_MONTH = "2026-06";
const TZ = "Europe/Amsterdam";

export type Bucket = "week" | "month" | "quarter";
export const BUCKETS: Bucket[] = ["week", "month", "quarter"];
/** Months, both ends included (YYYY-MM). */
export type Range = { from: string; to: string };

/** One bar on a chart. key is the first day of the week, month or quarter. */
export type Point = {
  key: string;
  /** Overlaps the chosen range. */
  inRange: boolean;
  /** Starts after today: its bar is what is already sold. */
  future: boolean;
  /** Tickets plus memberships. */
  revenueCents: number;
  ticketCents: number;
  membershipCents: number;
  seats: number;
  targetCents: number | null;
  /** Guests at a Sunday then: first time at MyTable, or back. */
  newGuests: number;
  returningGuests: number;
};
export type Kpi = { value: number | null; previous: number | null };
/** Tickets bought in a week, month or quarter (by the day they paid), whatever Sunday they are for. */
export type SalesPoint = { key: string; inRange: boolean; seats: number; revenueCents: number };
/** How many days before the Sunday its tickets were bought, per month or quarter of the Sunday. */
export type LeadTimeRow = { key: string; inRange: boolean; tickets: number; min: number; p25: number; median: number; p75: number; max: number };
/** One campaign or kind of mail; `group` is the channel it belongs to (Meta ads, E-mail, ...), `name` the part within it. */
export type ChannelRow = { channel: string; group: string; name: string | null; bookings: number; seats: number; revenueCents: number; spendCents: number | null };
/** One city over the chosen range. */
export type CityRangeRow = {
  city: string;
  sundays: number;
  seats: number;
  capacity: number;
  newFaces: number;
  returning: number;
  revenueCents: number;
  waitlist: number;
};
/** Guests by the month of their first Sunday at the table, and how many booked another Sunday. */
export type CohortRow = { month: string; guests: number; back30: number; back60: number; back90: number; backEver: number; matured: number };
/** One day or one week (day is its first day). spendCents is null where the ad costs were not read in yet. */
export type DayPoint = { day: string; inRange: boolean; seats: number; revenueCents: number; spendCents: number | null };
/** recent: seats sold for it in the last 14 days. */
export type UpcomingRow = { id: string; city: string; date: string; sold: number; capacity: number; daysLeft: number; recent: number };
/** promoters/detractors over answered make the NPS; spendAvg is the middle of the ranges, in euros. */
export type HeldRow = {
  id: string;
  city: string;
  date: string;
  venue: string | null;
  sold: number;
  capacity: number;
  noShows: number;
  revenueCents: number;
  answered: number;
  promoters: number;
  detractors: number;
  stars: number | null;
  spendAvg: number | null;
};
export type WinBackRow = { name: string; email: string; city: string; lastAt: string; nextAt: string };
export type Share = { label: string; count: number };

export type BoardData = {
  range: Range;
  /** The same number of months right before; null before the first Sunday Socials. */
  previous: Range | null;
  /** The range runs through today. */
  includesNow: boolean;
  bucket: Bucket;
  kpis: {
    /** Tickets plus memberships; the target counts against this. */
    revenueCents: Kpi;
    ticketRevenueCents: Kpi;
    membershipRevenueCents: Kpi;
    targetCents: number | null;
    /** Monthly recurring revenue at the end of the range (today if it runs through today). */
    mrrCents: Kpi;
    members: { active: Kpi; new: number; churned: number };
    seats: Kpi;
    projectedSeats: number | null;
    guests: Kpi;
    fillRate: Kpi;
    roas: Kpi;
    waitlistTotal: number;
    waitlistNew: Kpi;
    noShowRate: Kpi;
    answeredRate: Kpi;
    /** Guests in the range at their first MyTable event ever. */
    newFaces: Kpi;
    /** Guests in the range who were at an earlier event before their last Sunday in it. */
    returning: number;
    /** Share of the range's guests who were at an earlier event (before their last Sunday in the range). */
    returningShare: Kpi;
    /** Of everyone who sat at a table: booked another Sunday within 60 days (so far). open: still inside their 60 days, not booked yet. */
    comeBack: { rate: number | null; back: number; base: number; open: number };
  };
  hasAdSpend: boolean;
  /** Last day the ad costs are known for, and whether that is behind. */
  adSpendThrough: string | null;
  adSpendStale: boolean;
  points: Point[];
  sales: SalesPoint[];
  leadBucket: "month" | "quarter";
  leadTimes: LeadTimeRow[];
  /** Median days ahead over the Sundays in the range that already took place. */
  leadMedianRange: { days: number; tickets: number } | null;
  /** Paid bookings and ad costs in the range, per day (per week over more than three months). */
  /** Per day; the chart starts on "day" for a short range, "week" for a longer one. */
  series: { bucket: "day" | "week"; points: DayPoint[] };
  /** Bookings made in the range against the range before. */
  booked: { seats: Kpi; revenueCents: Kpi; spendCents: number | null; costPerSeatCents: number | null };
  members: { paying: number; complimentary: number };
  retention: {
    cities: { city: string; guests: number; back: number }[];
    winBack: WinBackRow[];
    winBackTotal: number;
  };
  upcoming: UpcomingRow[];
  held: HeldRow[];
  unit: {
    avgPriceCents: number;
    contributionCents: number | null;
    ticketsPerGuest: number;
    ltvCents: number;
    cacCents: number | null;
  };
  funnel: { posthog: FunnelStep[] | null; waitlistNew: number; waitlistBooked: number };
  channels: ChannelRow[];
  cities: CityRangeRow[];
  cohorts: CohortRow[];
  guests: {
    age: Share[];
    company: Share[];
    language: Share[];
    newVsReturning: Share[];
    /** Per guest who booked in the range, from their waitlist and quiz answers. */
    people: number;
    gender: Share[];
    why: Share[];
    heardFrom: Share[];
    wine: Share[];
    conversation: Share[];
    tableType: Share[];
    dietary: Share[];
  };
};

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function currentMonth(): string {
  return today().slice(0, 7);
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
export const monthsIn = (r: Range) => (Number(r.to.slice(0, 4)) - Number(r.from.slice(0, 4))) * 12 + Number(r.to.slice(5)) - Number(r.from.slice(5)) + 1;
const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** First day of the week (Monday), month or quarter a day falls in. */
function bucketOf(day: string, b: Bucket): string {
  if (b === "month") return `${day.slice(0, 7)}-01`;
  if (b === "quarter") {
    const q = Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1;
    return `${day.slice(0, 4)}-${String(q).padStart(2, "0")}-01`;
  }
  const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}
const nextBucket = (key: string, b: Bucket) =>
  b === "week" ? addDays(key, 7) : `${shiftMonth(key.slice(0, 7), b === "month" ? 1 : 3)}-01`;
function bucketKeys(start: string, endExclusive: string, b: Bucket): string[] {
  const keys: string[] = [];
  for (let k = bucketOf(start, b); k < endExclusive; k = nextBucket(k, b)) keys.push(k);
  return keys;
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export async function getBoardData(range: Range, bucket: Bucket = "month"): Promise<BoardData> {
  const db = getDb();
  const q = async <T>(query: ReturnType<typeof sql>) => (await db.execute(query)) as unknown as T[];
  const tz = sql.raw(`'${TZ}'`);
  const now = today();
  const span = monthsIn(range);
  const prevRange: Range = { from: shiftMonth(range.from, -span), to: shiftMonth(range.from, -1) };
  const previous = prevRange.to >= SINCE.slice(0, 7) ? prevRange : null;
  const start = `${range.from}-01`;
  const end = `${shiftMonth(range.to, 1)}-01`;
  const prevStart = `${prevRange.from}-01`;
  const includesNow = start <= now && now < end;
  const at = (day: string) => `${day} 00:00 ${TZ}`;
  const keyExpr = (col: string, b: Bucket = bucket) => sql.raw(`to_char(date_trunc('${b}', ${col} at time zone '${TZ}'), 'YYYY-MM-DD')`);

  // ---- the chart axis: from the first Sunday Socials (or the range) to two months ahead
  const chartStart = start < SINCE ? start : SINCE;
  const ahead = `${shiftMonth(now.slice(0, 7), 3)}-01`;
  const chartEnd = end > ahead ? end : ahead;
  const keys = bucketKeys(chartStart, chartEnd, bucket);
  const inRange = (key: string, b: Bucket = bucket) => key < end && nextBucket(key, b) > start;

  const pointRows = await q<{ key: string; revenue: number; seats: number }>(sql`
    select ${keyExpr("e.starts_at")} as key,
           coalesce(sum(b.amount_cents), 0)::int as revenue, coalesce(sum(b.seats) filter (where b.lifecycle_status = 'active'), 0)::int as seats
    from bookings b join events e on e.id = b.event_id
    where ${sql.raw(PAID)} and e.starts_at >= ${at(keys[0] ?? chartStart)}::timestamptz and e.starts_at < ${at(chartEnd)}::timestamptz
    group by 1`);
  const byKey = new Map(pointRows.map((r) => [r.key, r]));
  // Guests per bucket, new or back (one definition: earlierVisit).
  const guestRows = await q<{ key: string; guests: number; returning: number }>(sql`
    with g as (
      select distinct on (lower(trim(b.email)), ${keyExpr("e.starts_at")})
        lower(trim(b.email)) as email, ${keyExpr("e.starts_at")} as key, e.starts_at
      from bookings b join events e on e.id = b.event_id
      where ${sql.raw(SEATED)} and e.experience_type in ${sql.raw(SUNDAYS)}
        and e.starts_at >= ${at(keys[0] ?? chartStart)}::timestamptz and e.starts_at < ${at(chartEnd)}::timestamptz
      order by lower(trim(b.email)), ${keyExpr("e.starts_at")}, e.starts_at
    )
    select key, count(*)::int as guests, count(*) filter (where ${sql.raw(earlierVisit("g.email", "g.starts_at"))})::int as returning
    from g group by 1`);
  const guestsByKey = new Map(guestRows.map((r) => [r.key, r]));
  // Membership revenue by the day it was paid (table may not exist yet).
  const paymentRows = await q<{ key: string; cents: number }>(sql`
    select ${keyExpr("paid_at")} as key, sum(amount_cents)::int as cents
    from membership_payments group by 1`).catch(() => [] as { key: string; cents: number }[]);
  const membershipByKey = new Map(paymentRows.map((r) => [r.key, r.cents]));

  const targetFor = (key: string): number | null => {
    if (bucket === "week") return null;
    const months = bucket === "month" ? [key.slice(0, 7)] : [0, 1, 2].map((i) => shiftMonth(key.slice(0, 7), i));
    const t = months.map(monthlyTargetCents).filter((v): v is number => v !== null);
    return t.length ? t.reduce((s, v) => s + v, 0) : null;
  };
  const points: Point[] = keys.map((key) => {
    const r = byKey.get(key);
    const g = guestsByKey.get(key);
    const ticketCents = r?.revenue ?? 0;
    const membershipCents = membershipByKey.get(key) ?? 0;
    return {
      key,
      inRange: inRange(key),
      future: key > now,
      revenueCents: ticketCents + membershipCents,
      ticketCents,
      membershipCents,
      seats: r?.seats ?? 0,
      targetCents: targetFor(key),
      newGuests: (g?.guests ?? 0) - (g?.returning ?? 0),
      returningGuests: g?.returning ?? 0,
    };
  });

  // ---- tickets sold by the day they were bought, and how far ahead
  const salesRows = await q<{ key: string; seats: number; revenue: number }>(sql`
    select ${keyExpr("b.created_at")} as key, sum(b.seats)::int as seats, sum(b.amount_cents)::int as revenue
    from bookings b
    where ${sql.raw(SALE)} and b.created_at >= ${at(keys[0] ?? chartStart)}::timestamptz
    group by 1`);
  const salesByKey = new Map(salesRows.map((r) => [r.key, r]));
  const sales: SalesPoint[] = keys
    .filter((k) => k <= now)
    .map((key) => ({ key, inRange: inRange(key), seats: salesByKey.get(key)?.seats ?? 0, revenueCents: salesByKey.get(key)?.revenue ?? 0 }));
  // A boxplot per week is too thin to read; weeks show per month.
  const leadBucket: "month" | "quarter" = bucket === "quarter" ? "quarter" : "month";
  const leadRows = await q<{ key: string; tickets: number; min: number; p25: number; median: number; p75: number; max: number }>(sql`
    with t as (
      select ${keyExpr("e.starts_at", leadBucket)} as key, greatest(extract(epoch from (e.starts_at - b.created_at)) / 86400, 0) as days
      from bookings b join events e on e.id = b.event_id
      where ${sql.raw(SALE)} and e.starts_at >= ${at(bucketOf(chartStart, leadBucket))}::timestamptz and e.starts_at < ${at(chartEnd)}::timestamptz
    )
    select key, count(*)::int as tickets, min(days)::float as min, max(days)::float as max,
      percentile_cont(0.25) within group (order by days)::float as p25,
      percentile_cont(0.5) within group (order by days)::float as median,
      percentile_cont(0.75) within group (order by days)::float as p75
    from t group by 1 order by 1`);
  const leadTimes: LeadTimeRow[] = leadRows.map((r) => ({
    key: r.key,
    inRange: inRange(r.key, leadBucket),
    tickets: r.tickets,
    min: Math.round(r.min),
    p25: Math.round(r.p25),
    median: Math.round(r.median),
    p75: Math.round(r.p75),
    max: Math.round(r.max),
  }));
  const [lead] = await q<{ tickets: number; median: number | null }>(sql`
    select count(*)::int as tickets, percentile_cont(0.5) within group (order by extract(epoch from (e.starts_at - b.created_at)) / 86400)::float as median
    from bookings b join events e on e.id = b.event_id
    where ${sql.raw(SALE)} and e.starts_at < now() and e.starts_at >= ${at(start)}::timestamptz and e.starts_at < ${at(end)}::timestamptz`);
  const leadMedianRange = lead && lead.tickets > 0 && lead.median !== null ? { days: Math.round(lead.median), tickets: lead.tickets } : null;

  // ---- money and seats over the range and the one before
  const totals = async (from: string, to: string) => {
    const [row] = await q<{ tickets: number; seats: number; membership: number; booked_seats: number; booked_revenue: number; spend: number | null }>(sql`
      select
        (select coalesce(sum(b.amount_cents), 0) from bookings b join events e on e.id = b.event_id
          where ${sql.raw(PAID)} and e.starts_at >= ${at(from)}::timestamptz and e.starts_at < ${at(to)}::timestamptz)::int as tickets,
        (select coalesce(sum(b.seats) filter (where b.lifecycle_status = 'active'), 0) from bookings b join events e on e.id = b.event_id
          where ${sql.raw(PAID)} and e.starts_at >= ${at(from)}::timestamptz and e.starts_at < ${at(to)}::timestamptz)::int as seats,
        (select coalesce(sum(b.seats), 0) from bookings b
          where b.payment_status = 'paid' and b.amount_cents > 0 and b.created_at >= ${at(from)}::timestamptz and b.created_at < ${at(to)}::timestamptz)::int as booked_seats,
        (select coalesce(sum(b.amount_cents), 0) from bookings b
          where b.payment_status = 'paid' and b.amount_cents > 0 and b.created_at >= ${at(from)}::timestamptz and b.created_at < ${at(to)}::timestamptz)::int as booked_revenue`);
    const [m] = await q<{ cents: number }>(sql`
      select coalesce(sum(amount_cents), 0)::int as cents from membership_payments
      where paid_at >= ${at(from)}::timestamptz and paid_at < ${at(to)}::timestamptz`).catch(() => [{ cents: 0 }]);
    const [s] = await q<{ spend: number | null }>(sql`
      select sum(spend_cents)::int as spend from ad_spend_daily where day >= ${from}::date and day < ${to}::date`).catch(() => [{ spend: null }]);
    return { ...row!, membership: m?.cents ?? 0, spend: s?.spend ?? null };
  };
  const [cur, before] = await Promise.all([totals(start, end), totals(prevStart, start)]);
  const prevOr = <T>(v: T) => (previous ? v : null);

  // ---- members and MRR. A membership counts from created_at until it is
  // canceled (updated_at of a canceled row); MRR is each plan's monthly price.
  const mrrCase = sql.raw(
    `case when complimentary then 0 else case plan ${Object.values(MEMBERSHIP_PLANS)
      .map((p) => `when '${p.id}' then ${p.monthlyCents}`)
      .join(" ")} else 0 end end`,
  );
  const membersAt = async (when: string) => {
    const [row] = await q<{ active: number; mrr: number }>(sql`
      select count(*)::int as active, coalesce(sum(${mrrCase}), 0)::int as mrr
      from memberships
      where created_at < ${when}::timestamptz and (status <> 'canceled' or updated_at >= ${when}::timestamptz)`);
    return row ?? { active: 0, mrr: 0 };
  };
  const membersEnd = await membersAt(end > now ? new Date().toISOString() : at(end));
  const membersStart = await membersAt(at(start));
  const [memberMoves] = await q<{ new_members: number; churned: number }>(sql`
    select count(*) filter (where created_at >= ${at(start)}::timestamptz and created_at < ${at(end)}::timestamptz)::int as new_members,
           count(*) filter (where status = 'canceled' and updated_at >= ${at(start)}::timestamptz and updated_at < ${at(end)}::timestamptz)::int as churned
    from memberships`);

  // ---- facts for the range and the one before
  const facts = async (from: string, to: string) => {
    const [row] = await q<{
      guests: number;
      new_faces: number;
      returning: number;
      held_sold: number;
      held_capacity: number;
      held_seats: number;
      no_shows: number;
      bookings: number;
      answered: number;
      open_capacity: number;
    }>(sql`
      with m as (
        select b.*, e.starts_at, e.city, e.capacity
        from bookings b join events e on e.id = b.event_id
        where ${sql.raw(PAID)} and e.starts_at >= ${at(from)}::timestamptz and e.starts_at < ${at(to)}::timestamptz
      ), g as (
        select lower(trim(b.email)) as email, min(e.starts_at) as first_at, max(e.starts_at) as last_at
        from bookings b join events e on e.id = b.event_id
        where ${sql.raw(SEATED)} and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at >= ${at(from)}::timestamptz and e.starts_at < ${at(to)}::timestamptz
        group by 1
      ), ev as (
        select * from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
          and starts_at >= ${at(from)}::timestamptz and starts_at < ${at(to)}::timestamptz
      )
      select
        (select count(*) from g)::int as guests,
        (select count(*) from g where not ${sql.raw(earlierVisit("g.email", "g.first_at"))})::int as new_faces,
        (select count(*) from g where ${sql.raw(earlierVisit("g.email", "g.last_at"))})::int as returning,
        (select coalesce(sum(spots_sold), 0) from ev where starts_at < now())::int as held_sold,
        (select coalesce(sum(capacity), 0) from ev where starts_at < now())::int as held_capacity,
        (select coalesce(sum(seats), 0) from m where starts_at < now())::int as held_seats,
        (select coalesce(sum(seats), 0) from m where no_show_at is not null)::int as no_shows,
        (select count(*) from m where amount_cents > 0 or membership_id is not null)::int as bookings,
        (select count(*) from m where coalesce(nullif(trim(intro_ask_me_about), ''), nullif(trim(intro_favorite_spot), ''), nullif(trim(intro_into_now), '')) is not null)::int as answered,
        (select coalesce(sum(greatest(capacity - spots_sold, 0)), 0) from ev where starts_at >= now())::int as open_capacity`);
    return row!;
  };
  const [f, fp] = await Promise.all([facts(start, end), facts(prevStart, start)]);

  // ---- everyone who signed up anywhere, counted from their first signup.
  // While the range runs, the range before counts the same number of days.
  const [wl] = await q<{ total: number; new_range: number; new_prev: number }>(sql`
    with firsts as (select email, min(at) as created_at from ${sql.raw(PEOPLE)} p group by 1)
    select count(*)::int as total,
           count(*) filter (where created_at >= ${at(start)}::timestamptz and created_at < ${at(end)}::timestamptz)::int as new_range,
           count(*) filter (where created_at >= ${at(prevStart)}::timestamptz and created_at < least(${at(start)}::timestamptz,
             ${at(prevStart)}::timestamptz + (now() - ${at(start)}::timestamptz)))::int as new_prev
    from firsts where created_at < ${at(end)}::timestamptz`);

  // ---- ad spend (by spend date) vs tickets booked (by booking date)
  const daySpend = await q<{ day: string; spend: number }>(sql`
    select day::text as day, sum(spend_cents)::int as spend from ad_spend_daily group by 1`).catch(() => [] as { day: string; spend: number }[]);
  const hasAdSpend = daySpend.length > 0;
  // A day without ads has no row, so "known through" is the day before the last import, or the last day with spend.
  const [through] = await q<{ day: string | null; stale: boolean | null }>(sql`
    with t as (select greatest(max(day), (max(updated_at) at time zone ${tz})::date - 1) as day from ad_spend_daily)
    select day::text as day, day < (now() at time zone ${tz})::date - 2 as stale from t`).catch(() => [{ day: null, stale: null }]);
  const adSpendThrough = through?.day ?? null;
  const adSpendStale = through?.stale ?? false;
  const spendKnown = hasAdSpend && !(includesNow && adSpendStale);
  const roasOf = (t: { booked_revenue: number; spend: number | null }) => (hasAdSpend && t.spend ? t.booked_revenue / t.spend : null);
  const cptRange = spendKnown && cur.spend !== null && cur.booked_seats > 0 ? cur.spend / cur.booked_seats : null;

  // ---- unit economics, all time
  const [u] = await q<{ seats: number; revenue: number; guests: number }>(sql`
    select coalesce(sum(b.seats), 0)::int as seats, coalesce(sum(b.amount_cents), 0)::int as revenue, count(distinct lower(b.email))::int as guests
    from bookings b where b.payment_status = 'paid' and b.amount_cents > 0 and b.created_at >= ${SINCE}::date`);
  const totalSpend = daySpend.reduce((sum, r) => sum + r.spend, 0);
  const firstSpendDay = daySpend.map((r) => r.day).sort()[0];
  const [acquired] = firstSpendDay
    ? await q<{ n: number }>(sql`
        select count(*)::int as n from (
          select lower(email), min(created_at) as first_at from bookings where payment_status = 'paid' and amount_cents > 0 group by 1
        ) t where first_at >= ${firstSpendDay}::date`)
    : [{ n: 0 }];
  const avgPrice = u && u.seats > 0 ? u.revenue / u.seats : 1000;
  const ticketsPerGuest = u && u.guests > 0 ? u.seats / u.guests : 0;

  // ---- funnel over the range (up to now): PostHog and waitlist -> first booking
  const until = new Date(Math.min(Date.now(), new Date(`${end}T00:00:00Z`).getTime()));
  const since = new Date(`${start}T00:00:00Z`);
  const stamp = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
  const [posthog, [wf]] = await Promise.all([
    getFunnelPeople(stamp(since), stamp(until)).catch(() => null),
    q<{ signups: number; booked: number }>(sql`
      select count(distinct lower(w.email))::int as signups,
             count(distinct lower(w.email)) filter (where exists (
               select 1 from bookings b where b.customer_id = w.customer_id and b.payment_status = 'paid' and b.amount_cents > 0 and b.created_at >= w.created_at))::int as booked
      from waitlist_signups w where w.created_at >= ${at(start)}::timestamptz and w.created_at < ${at(end)}::timestamptz`),
  ]);

  // ---- channels in the range (by booking date), from the stored attribution
  const channelRows = await q<{ channel: string; campaign: string | null; bookings: number; seats: number; revenue: number }>(sql`
    with t as (
      select b.id, b.seats, b.amount_cents,
        coalesce(u.payload->'attribution'->'last', c.attribution->'last') as last,
        u.payload->>'utm_campaign' as utm_campaign, u.payload->>'utm_source' as utm_source, u.payload->>'utm_medium' as utm_medium
      from bookings b
      left join customers c on c.id = b.customer_id
      left join lateral (select payload from booking_events be where be.booking_id = b.id and be.type = 'checkout_utm' limit 1) u on true
      where b.payment_status = 'paid' and b.amount_cents > 0
        and b.created_at >= ${at(start)}::timestamptz and b.created_at < ${at(end)}::timestamptz
    )
    select
      case
        when coalesce(utm_medium, last->>'medium') = 'paid' or coalesce(utm_source, last->>'source') in ('fb', 'ig', 'facebook', 'instagram') then 'meta'
        when utm_medium = 'feedback' then 'Feedback'
        when coalesce(utm_medium, last->>'medium') = 'email' then 'E-mail'
        when last->>'referrer' is not null and last->>'referrer' not ilike '%accounts.google%' then 'Organisch'
        else 'Direct of onbekend'
      end as channel,
      coalesce(utm_campaign, last->>'campaign') as campaign,
      count(*)::int as bookings, sum(seats)::int as seats, sum(amount_cents)::int as revenue
    from t group by 1, 2`);
  const campaignSpend = await q<{ campaign_id: string; campaign_name: string; spend: number }>(sql`
    select campaign_id, campaign_name, sum(spend_cents)::int as spend from ad_spend_daily
    where day >= ${start}::date and day < ${end}::date group by 1, 2`).catch(() => []);
  const spendFor = (campaign: string | null) => {
    if (!campaign) return undefined;
    const hit = campaignSpend.find((c) => c.campaign_id === campaign || c.campaign_name === campaign);
    return hit ? { name: hit.campaign_name, spend: hit.spend } : undefined;
  };
  const channelMap = new Map<string, ChannelRow>();
  for (const r of channelRows) {
    const meta = r.channel === "meta";
    const hit = meta ? spendFor(r.campaign) : undefined;
    // Mail per kind of mail ("E-mail: welkom", see src/lib/email/mail-utm.ts).
    const group = meta ? "Meta ads" : r.channel;
    // An ad link whose {{campaign.name}} was never filled in, or an id we have no spend for.
    const campaign = r.campaign && !r.campaign.includes("{{") && !/^\d{6,}$/.test(r.campaign) ? r.campaign : null;
    const name = meta ? (hit?.name ?? campaign ?? "onbekende campagne") : r.channel === "E-mail" ? (r.campaign ?? "overig") : null;
    const label = name ? `${meta ? "Meta" : r.channel}: ${name}` : r.channel;
    const row = channelMap.get(label) ?? { channel: label, group, name, bookings: 0, seats: 0, revenueCents: 0, spendCents: meta ? (hit?.spend ?? null) : null };
    row.bookings += r.bookings;
    row.seats += r.seats;
    row.revenueCents += r.revenue;
    channelMap.set(label, row);
  }
  // Campaigns that spent but sold nothing still belong on the list.
  for (const c of campaignSpend) {
    const label = `Meta: ${c.campaign_name}`;
    if (!channelMap.has(label) && c.spend > 0)
      channelMap.set(label, { channel: label, group: "Meta ads", name: c.campaign_name, bookings: 0, seats: 0, revenueCents: 0, spendCents: c.spend });
  }
  const channels = [...channelMap.values()].sort((a, b) => b.seats - a.seats || (b.spendCents ?? 0) - (a.spendCents ?? 0));

  // ---- fill over every Sunday held so far (for the expected seats)
  const [allHeld] = await q<{ sold: number; capacity: number }>(sql`
    select coalesce(sum(spots_sold), 0)::int as sold, coalesce(sum(capacity), 0)::int as capacity from events
    where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)} and starts_at < now()`);

  // ---- per city over the range
  const cityRows = await q<{ city: string; sundays: number; seats: number; capacity: number; guests: number; new_faces: number; returning: number; revenue: number; waitlist: number }>(sql`
    with ev as (
      select id, city, capacity, starts_at from events
      where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
        and starts_at >= ${at(start)}::timestamptz and starts_at < ${at(end)}::timestamptz
    ), g as (
      select lower(trim(b.email)) as email, ev.city, min(ev.starts_at) as first_at, max(ev.starts_at) as last_at
      from bookings b join ev on ev.id = b.event_id where ${sql.raw(SEATED)}
      group by 1, 2
    )
    select c.city,
      (select count(*) from ev where ev.city = c.city)::int as sundays,
      (select coalesce(sum(capacity), 0) from ev where ev.city = c.city)::int as capacity,
      (select coalesce(sum(b.seats), 0) from bookings b join ev on ev.id = b.event_id where ev.city = c.city and ${sql.raw(SEATED)})::int as seats,
      (select coalesce(sum(b.amount_cents), 0) from bookings b join ev on ev.id = b.event_id where ev.city = c.city and ${sql.raw(PAID)})::int as revenue,
      (select count(*) from g where g.city = c.city)::int as guests,
      (select count(*) from g where g.city = c.city and not ${sql.raw(earlierVisit("g.email", "g.first_at"))})::int as new_faces,
      (select count(*) from g where g.city = c.city and ${sql.raw(earlierVisit("g.email", "g.last_at"))})::int as returning,
      (select count(distinct p.email) from ${sql.raw(PEOPLE)} p where lower(p.city) = lower(c.city))::int as waitlist
    from (select distinct city from ev) c
    order by seats desc, c.city`);
  const cities: CityRangeRow[] = cityRows.map((r) => ({
    city: r.city,
    sundays: r.sundays,
    seats: r.seats,
    capacity: r.capacity,
    newFaces: r.new_faces,
    returning: r.returning,
    revenueCents: r.revenue,
    waitlist: r.waitlist,
  }));

  // ---- do they come back: guests who sat at a table, and whether they
  // booked another (later) Sunday. Cohorts by the month of the first Sunday.
  const SAT = `with sat as (
      select lower(b.email) as email, min(e.starts_at) as first_at, max(e.starts_at) as last_at
      from bookings b join events e on e.id = b.event_id
      where ${PAID} and e.experience_type in ${SUNDAYS} and e.starts_at < now() and e.starts_at >= '${SINCE}'
      group by 1
    ), again as (
      select s.*, (select min(b.created_at) from bookings b join events e on e.id = b.event_id
        where lower(b.email) = s.email and ${PAID} and e.starts_at > s.first_at) as again_at,
        (select e.city from bookings b join events e on e.id = b.event_id
          where lower(b.email) = s.email and ${PAID} and e.starts_at = s.last_at limit 1) as city,
        exists (select 1 from bookings b join events e on e.id = b.event_id
          where lower(b.email) = s.email and ${PAID} and e.starts_at > now()) as has_next
      from sat s
    )`;
  const cohorts = await q<CohortRow>(sql`
    ${sql.raw(SAT)}
    select to_char(first_at at time zone ${tz}, 'YYYY-MM') as month, count(*)::int as guests,
      count(*) filter (where again_at <= first_at + interval '30 days')::int as "back30",
      count(*) filter (where again_at <= first_at + interval '60 days')::int as "back60",
      count(*) filter (where again_at <= first_at + interval '90 days')::int as "back90",
      count(*) filter (where again_at is not null)::int as "backEver",
      max(extract(day from now() - first_at))::int as matured
    from again group by 1 order by 1`);
  // Everyone who sat at a table: did they book another Sunday within 60
  // days? Known as soon as they book; those still inside their 60 days can still come.
  const [cb] = await q<{ base: number; back: number; open: number }>(sql`
    ${sql.raw(SAT)}
    select count(*)::int as base,
      count(*) filter (where again_at <= first_at + interval '60 days')::int as back,
      count(*) filter (where again_at is null and first_at > now() - interval '60 days')::int as open
    from again`);
  const comeBack = { back: cb?.back ?? 0, base: cb?.base ?? 0, open: cb?.open ?? 0, rate: ratio(cb?.back ?? 0, cb?.base ?? 0) };
  const retentionCities = await q<{ city: string; guests: number; back: number }>(sql`
    ${sql.raw(SAT)}
    select city, count(*)::int as guests, count(*) filter (where again_at is not null)::int as back
    from again where city is not null group by 1 order by 2 desc`);
  const winBackAll = await q<WinBackRow>(sql`
    ${sql.raw(SAT)}
    select coalesce((select b.customer_name from bookings b where lower(b.email) = a.email and b.customer_name is not null order by b.created_at desc limit 1), '') as name,
      a.email, a.city, a.last_at::text as "lastAt", n.starts_at::text as "nextAt"
    from again a
    join lateral (select starts_at from events e where e.city = a.city and e.workflow_status = 'published'
      and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at > now() and e.spots_sold < e.capacity order by e.starts_at limit 1) n on true
    where not a.has_next and a.email !~ '@example\.(com|org|net)$'
    order by a.last_at desc, a.email`);

  // ---- bookings and ad costs per day, a year back at least; the chart groups them by day, week or month.
  const byWeek = span > 3;
  const seriesEnd = end < addDays(now, 1) ? end : addDays(now, 1);
  const yearBack = addDays(seriesEnd, -366);
  const seriesStart = start < yearBack ? start : yearBack;
  const seriesRows =
    seriesStart < seriesEnd
      ? await q<{ day: string; seats: number; revenue: number }>(sql`
    select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(b.seats), 0)::int as seats, coalesce(sum(b.amount_cents), 0)::int as revenue
    from generate_series(least(date_trunc('month', ${seriesStart}::date), date_trunc('week', ${seriesStart}::date)), ${addDays(seriesEnd, -1)}::date, interval '1 day') d
    left join bookings b on b.payment_status = 'paid' and b.amount_cents > 0 and (b.created_at at time zone ${tz})::date = d::date
    group by 1 order by 1`)
      : [];
  const spendByDay = new Map(daySpend.map((r) => [r.day, r.spend]));
  const series: DayPoint[] = seriesRows.map((r) => ({
    day: r.day,
    inRange: r.day >= start && r.day < end,
    seats: r.seats,
    revenueCents: r.revenue,
    spendCents: !adSpendThrough || r.day > adSpendThrough ? null : (spendByDay.get(r.day) ?? 0),
  }));
  const rangeSpend = spendKnown ? (cur.spend ?? 0) : null;

  // ---- the Sundays still to come, and the ones held in the range
  const upcoming = await q<UpcomingRow>(sql`
    select id::text as id, city, starts_at::text as date, spots_sold::int as sold, capacity::int as capacity,
      greatest(0, ceil(extract(epoch from starts_at - now()) / 86400))::int as "daysLeft",
      (select coalesce(sum(b.seats), 0) from bookings b where b.event_id = events.id and b.payment_status = 'paid'
        and b.created_at >= now() - interval '14 days')::int as recent
    from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)} and starts_at > now()
    order by starts_at limit 12`);
  const held = await q<HeldRow>(sql`
    select e.id::text as id, e.city, e.starts_at::text as date, e.spots_sold::int as sold, e.capacity::int as capacity,
      (select v.name from event_venues ev join venues v on v.id = ev.venue_id where ev.event_id = e.id order by ev.position limit 1) as venue,
      (select coalesce(sum(b.seats), 0) from bookings b where b.event_id = e.id and ${sql.raw(SEATED)} and b.no_show_at is not null)::int as "noShows",
      (select coalesce(sum(b.amount_cents), 0) from bookings b where b.event_id = e.id and ${sql.raw(SALE)})::int as "revenueCents",
      f.answered, f.promoters, f.detractors, f.stars, f.spend_avg as "spendAvg"
    from events e
    left join lateral (
      select count(*) filter (where bf.mood is not null)::int as answered,
        count(*) filter (where bf.mood = 'great')::int as promoters,
        count(*) filter (where bf.mood in ('meh', 'bad'))::int as detractors,
        avg(bf.venue_rating)::float as stars,
        avg(case bf.spend_range when '0-20' then 10 when '20-40' then 30 when '40-60' then 50 when '60-80' then 70 when '80+' then 90 end)::float as spend_avg
      from booking_feedback bf join bookings b on b.id = bf.booking_id where b.event_id = e.id
    ) f on true
    where e.workflow_status = 'published' and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at < now()
      and e.starts_at >= ${at(start)}::timestamptz and e.starts_at < ${at(end)}::timestamptz
    order by e.starts_at desc`);
  const [memberKinds] = await q<{ paying: number; complimentary: number }>(sql`
    select count(*) filter (where not complimentary)::int as paying, count(*) filter (where complimentary)::int as complimentary
    from memberships where status <> 'canceled'`).catch(() => [{ paying: 0, complimentary: 0 }]);

  // ---- their answers (waitlist, else the quiz), once per guest who booked in the range
  const answerRows = await q<{ prefs: Record<string, unknown> | null; quiz: Record<string, unknown> | null }>(sql`
    with r as (
      select distinct lower(trim(b.email)) as email from bookings b
      where ${sql.raw(PAID)} and b.amount_cents > 0 and b.created_at >= ${at(start)}::timestamptz and b.created_at < ${at(end)}::timestamptz
    )
    select
      (select w.preferences from waitlist_signups w where lower(trim(w.email)) = r.email order by w.created_at desc limit 1) as prefs,
      coalesce(
        (select u.raw_user_meta_data->'jouw_tafel_quiz'->'answers' from auth.users u where lower(trim(u.email)) = r.email limit 1),
        (select jg.state->'answers' from jouw_tafel_guests jg where lower(trim(jg.email)) = r.email order by jg.created_at desc limit 1)
      ) as quiz
    from r`);
  const pick = (row: (typeof answerRows)[number], waitlistKey: string, quizKey = waitlistKey): unknown => {
    const fromWaitlist = row.prefs?.[waitlistKey];
    const empty = fromWaitlist === undefined || fromWaitlist === null || fromWaitlist === "" || (Array.isArray(fromWaitlist) && fromWaitlist.length === 0);
    return empty ? row.quiz?.[quizKey] : fromWaitlist;
  };
  const tally = (values: unknown[], labels: Record<string, string>, multi = false): Share[] => {
    const counts = new Map<string, number>();
    let unknown = 0;
    for (const v of values) {
      const list = (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]).map(String).filter((x) => x && x !== "other_text");
      if (list.length === 0) {
        unknown++;
        continue;
      }
      for (const item of multi ? list : list.slice(0, 1)) {
        const label = labels[item] ?? labels.other ?? item;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    const sorted = [...counts].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 5).map(([label, count]) => ({ label, count }));
    const rest = sorted.slice(5).reduce((n, [, c]) => n + c, 0);
    return [...top, ...(rest > 0 ? [{ label: "Overig", count: rest }] : []), ...(unknown > 0 ? [{ label: "Onbekend", count: unknown }] : [])];
  };
  // The quiz answers "why" in its own words; the waitlist keeps the older ones.
  const WHY: Record<string, string> = {
    discover_wines: "Wijn ontdekken",
    wines: "Wijn ontdekken",
    discover_flavours: "Nieuwe smaken",
    discover_places: "Nieuwe plekken",
    places: "Nieuwe plekken",
    no_organise: "Niet zelf regelen",
    treat: "Zichzelf trakteren",
    new_city: "Nieuw in de stad",
    new_people: "Nieuwe mensen",
    just_fun: "Gewoon gezellig",
    cosy: "Gewoon gezellig",
    other: "Anders",
  };
  const answers = {
    people: answerRows.length,
    gender: tally(answerRows.map((r) => pick(r, "gender")), { female: "Vrouw", male: "Man", other: "Anders", unspecified: "Zegt liever niet" }),
    why: tally(answerRows.map((r) => pick(r, "why")), WHY, true),
    heardFrom: tally(answerRows.map((r) => pick(r, "heardFrom")), {
      instagram: "Instagram",
      facebook: "Facebook",
      friends: "Via vrienden",
      google: "Google",
      ai: "AI (zoals ChatGPT)",
      meetup: "Meetup",
      other: "Anders",
    }),
    wine: tally(answerRows.map((r) => pick(r, "wine")), { red: "Rood", white: "Wit", bubbles: "Bubbels", none: "Geen wijn" }),
    conversation: tally(answerRows.map((r) => pick(r, "conversationStyle", "conversation")), { talker: "Prater", listener: "Luisteraar", both: "Allebei" }),
    tableType: tally(answerRows.map((r) => pick(r, "tableType")), { mixed: "Gemengd", girls_only: "Girls only", no_preference: "Geen voorkeur" }),
    dietary: tally(answerRows.map((r) => pick(r, "dietary")), {
      none: "Geen",
      vegetarian: "Vegetarisch",
      vegan: "Veganistisch",
      gluten_free: "Glutenvrij",
      lactose_free: "Lactosevrij",
      nut_allergy: "Notenallergie",
      other: "Anders",
    }, true),
  };

  // ---- who our guest is (bookings made in the range)
  const [g] = await q<{
    a_lt30: number;
    a_30s: number;
    a_40s: number;
    a_50p: number;
    a_unknown: number;
    solo: number;
    plus: number;
    l_nl: number;
    l_en: number;
    l_both: number;
    l_unknown: number;
    new_guests: number;
    returning: number;
  }>(sql`
    with r as (
      select b.*, e.starts_at,
        coalesce(date_part('year', age(e.starts_at, b.birth_date)),
          case (select w.preferences->'ageRange'->>0 from waitlist_signups w where w.customer_id = b.customer_id order by w.created_at desc limit 1)
            when '25_34' then 30 when '35_44' then 40 when '45_plus' then 50 when '18_24' then 22 else null end) as age_years,
        ${sql.raw(earlierVisit("lower(trim(b.email))", "e.starts_at"))} as returning_guest
      from bookings b join events e on e.id = b.event_id
      where ${sql.raw(PAID)} and b.amount_cents > 0 and b.created_at >= ${at(start)}::timestamptz and b.created_at < ${at(end)}::timestamptz
    )
    select
      count(*) filter (where age_years < 30)::int as a_lt30,
      count(*) filter (where age_years >= 30 and age_years < 40)::int as a_30s,
      count(*) filter (where age_years >= 40 and age_years < 50)::int as a_40s,
      count(*) filter (where age_years >= 50)::int as a_50p,
      count(*) filter (where age_years is null)::int as a_unknown,
      count(*) filter (where seats = 1)::int as solo,
      count(*) filter (where seats >= 2)::int as plus,
      count(*) filter (where table_language_preference = 'prefer_dutch')::int as l_nl,
      count(*) filter (where table_language_preference = 'prefer_english')::int as l_en,
      count(*) filter (where table_language_preference = 'both_fine')::int as l_both,
      count(*) filter (where table_language_preference is null)::int as l_unknown,
      count(*) filter (where not returning_guest)::int as new_guests,
      count(*) filter (where returning_guest)::int as returning
    from r`);

  // Expected seats while the range runs: what's sold, plus the open seats
  // filled at the average fill of every Sunday held so far.
  const overallFill = ratio(allHeld?.sold ?? 0, allHeld?.capacity ?? 0);
  const projected = end > now && overallFill !== null && f.open_capacity > 0 ? Math.round(cur.seats + f.open_capacity * overallFill) : null;
  const targets = Array.from({ length: span }, (_, i) => monthlyTargetCents(shiftMonth(range.from, i))).filter((v): v is number => v !== null);

  return {
    range,
    previous,
    includesNow,
    bucket,
    kpis: {
      revenueCents: { value: cur.tickets + cur.membership, previous: prevOr(before.tickets + before.membership) },
      ticketRevenueCents: { value: cur.tickets, previous: prevOr(before.tickets) },
      membershipRevenueCents: { value: cur.membership, previous: prevOr(before.membership) },
      targetCents: targets.length ? targets.reduce((s, v) => s + v, 0) : null,
      mrrCents: { value: membersEnd.mrr, previous: membersStart.mrr },
      members: {
        active: { value: membersEnd.active, previous: membersStart.active },
        new: memberMoves?.new_members ?? 0,
        churned: memberMoves?.churned ?? 0,
      },
      seats: { value: cur.seats, previous: prevOr(before.seats) },
      projectedSeats: projected,
      guests: { value: f.guests, previous: prevOr(fp.guests) },
      fillRate: { value: ratio(f.held_sold, f.held_capacity), previous: prevOr(ratio(fp.held_sold, fp.held_capacity)) },
      roas: { value: spendKnown ? roasOf(cur) : null, previous: prevOr(roasOf(before)) },
      waitlistTotal: wl?.total ?? 0,
      waitlistNew: { value: wl?.new_range ?? 0, previous: prevOr(wl?.new_prev ?? 0) },
      noShowRate: { value: ratio(f.no_shows, f.held_seats), previous: prevOr(ratio(fp.no_shows, fp.held_seats)) },
      answeredRate: { value: ratio(f.answered, f.bookings), previous: prevOr(ratio(fp.answered, fp.bookings)) },
      newFaces: { value: f.new_faces, previous: prevOr(fp.new_faces) },
      returning: f.returning,
      returningShare: { value: ratio(f.returning, f.guests), previous: prevOr(ratio(fp.returning, fp.guests)) },
      comeBack,
    },
    hasAdSpend,
    adSpendThrough,
    adSpendStale,
    points,
    sales,
    leadBucket,
    leadTimes,
    leadMedianRange,
    series: { bucket: byWeek ? "week" : "day", points: series },
    booked: {
      seats: { value: cur.booked_seats, previous: prevOr(before.booked_seats) },
      revenueCents: { value: cur.booked_revenue, previous: prevOr(before.booked_revenue) },
      spendCents: rangeSpend,
      costPerSeatCents: rangeSpend !== null && rangeSpend > 0 && cur.booked_seats > 0 ? Math.round(rangeSpend / cur.booked_seats) : null,
    },
    members: { paying: memberKinds?.paying ?? 0, complimentary: memberKinds?.complimentary ?? 0 },
    retention: {
      cities: retentionCities,
      winBack: winBackAll.slice(0, 40),
      winBackTotal: winBackAll.length,
    },
    upcoming,
    held,
    unit: {
      avgPriceCents: Math.round(avgPrice),
      contributionCents: cptRange !== null ? Math.round(avgPrice - cptRange) : null,
      ticketsPerGuest,
      ltvCents: Math.round(ticketsPerGuest * avgPrice),
      cacCents: hasAdSpend && acquired && acquired.n > 0 ? Math.round(totalSpend / acquired.n) : null,
    },
    funnel: { posthog, waitlistNew: wf?.signups ?? 0, waitlistBooked: wf?.booked ?? 0 },
    channels,
    cities,
    cohorts,
    guests: {
      age: [
        { label: "Onder 30", count: g?.a_lt30 ?? 0 },
        { label: "30-39", count: g?.a_30s ?? 0 },
        { label: "40-49", count: g?.a_40s ?? 0 },
        { label: "50+", count: g?.a_50p ?? 0 },
        { label: "Onbekend", count: g?.a_unknown ?? 0 },
      ],
      company: [
        { label: "Alleen", count: g?.solo ?? 0 },
        { label: "Met een +1", count: g?.plus ?? 0 },
      ],
      language: [
        { label: "Liever Nederlands", count: g?.l_nl ?? 0 },
        { label: "Liever Engels", count: g?.l_en ?? 0 },
        { label: "Allebei prima", count: g?.l_both ?? 0 },
        { label: "Niet gevraagd", count: g?.l_unknown ?? 0 },
      ],
      newVsReturning: [
        { label: "Nieuw", count: g?.new_guests ?? 0 },
        { label: "Terugkerend", count: g?.returning ?? 0 },
      ],
      ...answers,
    },
  };
}
