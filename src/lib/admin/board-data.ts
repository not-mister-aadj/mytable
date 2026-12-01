import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { monthlyTargetCents } from "@/lib/admin/monthly-target";
import { MEMBERSHIP_PLANS } from "@/lib/membership/plans";
import { getFunnelPeople } from "@/lib/posthog/admin-stats";
import type { FunnelStep } from "@/lib/posthog/admin-stats";

/** Everything on the Board page for one month. Money in cents. Revenue has
 * two streams, always shown apart: tickets count by the month the Sunday
 * takes place (like the target in the founder's doc), memberships by the
 * month the invoice was paid. Ad cost per ticket and ROAS count by booking
 * date, the same days the ad money was spent. */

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
/** Unit economics and cohorts start with the Sunday Socials (August 2026);
 * the June and July tastings were a different product at €49. */
const SINCE = "2026-08-01";

/** future: a month still to come; its bar is what is already sold. */
export type MonthPoint = {
  month: string;
  /** Tickets plus memberships. */
  revenueCents: number;
  ticketCents: number;
  membershipCents: number;
  seats: number;
  targetCents: number | null;
  future: boolean;
  /** Guests at a Sunday that month: first time at MyTable, or back. */
  newGuests: number;
  returningGuests: number;
};
export type Kpi = { value: number | null; previous: number | null };
/** Tickets bought in a month (by the day they paid), whatever Sunday they are for. */
export type SalesMonth = { month: string; seats: number; revenueCents: number };
/** How many days before the Sunday its tickets were bought, per Sunday month. */
export type LeadTimeRow = { month: string; tickets: number; min: number; p25: number; median: number; p75: number; max: number };
export type ChannelRow = { channel: string; bookings: number; seats: number; revenueCents: number; spendCents: number | null };
export type CityRow = {
  city: string;
  held: number;
  seats: number;
  fill: number | null;
  revenueCents: number;
  waitlist: number;
  next: { date: string; sold: number; capacity: number } | null;
};
/** One city in one month, like Timeleft's city table. */
export type CityMonthRow = {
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
export type WeekPoint = { week: string; seats: number; revenueCents: number };
/** One day or one week (day is its first day). spendCents is null where the ad costs were not read in yet. */
export type DayPoint = { day: string; seats: number; spendCents: number | null };
export const BOARD_PERIODS = [7, 30, 365] as const;
export type BoardPeriod = (typeof BOARD_PERIODS)[number];
export type UpcomingRow = { id: string; city: string; date: string; sold: number; capacity: number; daysLeft: number };
export type WinBackRow = { name: string; email: string; city: string; lastAt: string; nextAt: string };
export type Share = { label: string; count: number };

export type BoardData = {
  month: string;
  previousMonth: string;
  isCurrentMonth: boolean;
  kpis: {
    /** Tickets plus memberships; the target counts against this. */
    revenueCents: Kpi;
    ticketRevenueCents: Kpi;
    membershipRevenueCents: Kpi;
    targetCents: number | null;
    /** Monthly recurring revenue at the end of the month (today for the running month). */
    mrrCents: Kpi;
    members: { active: Kpi; new: number; churned: number };
    seats: Kpi;
    projectedSeats: number | null;
    guests: Kpi;
    repeatRate: Kpi;
    fillRate: Kpi;
    costPerTicketCents: Kpi;
    roas: Kpi;
    waitlistTotal: number;
    waitlistNew: Kpi;
    cities: { planned: number; held: number };
    noShowRate: Kpi;
    answeredRate: Kpi;
    /** Guests that month at their first MyTable event ever. */
    newFaces: Kpi;
    /** Share of that month's guests who were at an earlier event. */
    returningShare: Kpi;
    /** Of guests whose first Sunday was at least 60 days ago: booked again within 60 days. */
    comeBack60: { rate: number | null; back: number; base: number };
  };
  hasAdSpend: boolean;
  /** Last day the ad costs are known for, and whether that is behind. */
  adSpendThrough: string | null;
  adSpendStale: boolean;
  months: MonthPoint[];
  /** Tickets sold per month of purchase, same months as `months` up to this one. */
  sales: SalesMonth[];
  /** Days between buying and the Sunday, per Sunday month. */
  leadTimes: LeadTimeRow[];
  /** Median days ahead over the Sundays of the last 90 days (their sales are done). */
  leadMedianRecent: { days: number; tickets: number } | null;
  /** Paid bookings by the week they were made, last 12 weeks. */
  weeks: WeekPoint[];
  /** Paid bookings and ad costs over twice the chosen period, per day (per week for a year). */
  series: { bucket: "day" | "week"; points: DayPoint[] };
  /** The chosen period (7, 30 or 365 days back from now) against the same number of days before it. */
  period: { days: BoardPeriod; seats: Kpi; revenueCents: Kpi; spendCents: number | null; costPerSeatCents: number | null };
  members: { paying: number; complimentary: number };
  retention: {
    attended: number;
    cameBack: number;
    cities: { city: string; guests: number; back: number }[];
    winBack: WinBackRow[];
    winBackTotal: number;
  };
  upcoming: UpcomingRow[];
  unit: {
    avgPriceCents: number;
    costPerTicketCents: number | null;
    contributionCents: number | null;
    ticketsPerGuest: number;
    ltvCents: number;
    cacCents: number | null;
  };
  funnel: { posthog: FunnelStep[] | null; waitlistNew: number; waitlistBooked: number };
  channels: ChannelRow[];
  cities: CityRow[];
  /** The chosen month per city. */
  cityMonth: CityMonthRow[];
  cohorts: CohortRow[];
  guests: { age: Share[]; company: Share[]; language: Share[]; newVsReturning: Share[] };
};

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function currentMonth(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date()).slice(0, 7);
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export async function getBoardData(month: string, periodDays: BoardPeriod = 30): Promise<BoardData> {
  const db = getDb();
  const prev = shiftMonth(month, -1);
  const isCurrentMonth = month === currentMonth();
  const elevenBack = shiftMonth(month, -11);
  const first = elevenBack > SINCE.slice(0, 7) ? elevenBack : SINCE.slice(0, 7);
  const last = isCurrentMonth ? shiftMonth(month, 2) : month;
  const monthCount = (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(last.slice(5)) - Number(first.slice(5)) + 1;
  const monthStart = `${month}-01`;
  const nextStart = `${shiftMonth(month, 1)}-01`;
  const prevStart = `${prev}-01`;
  const q = async <T>(query: ReturnType<typeof sql>) => (await db.execute(query)) as unknown as T[];
  const tz = sql.raw(`'Europe/Amsterdam'`);

  // ---- revenue and seats by event month, last 12 months
  const monthRows = await q<{ month: string; revenue: number; seats: number }>(sql`
    select to_char(e.starts_at at time zone ${tz}, 'YYYY-MM') as month,
           coalesce(sum(b.amount_cents), 0)::int as revenue, coalesce(sum(b.seats) filter (where b.lifecycle_status = 'active'), 0)::int as seats
    from bookings b join events e on e.id = b.event_id
    where ${sql.raw(PAID)} and e.starts_at >= ${`${first}-01`}::date and e.starts_at < ${`${shiftMonth(last, 1)}-01`}::date
    group by 1`);
  const byMonth = new Map(monthRows.map((r) => [r.month, r]));
  // Guests per month, new or back (one definition: earlierVisit).
  const guestRows = await q<{ month: string; guests: number; returning: number }>(sql`
    with g as (
      select distinct on (lower(trim(b.email)), to_char(e.starts_at at time zone ${tz}, 'YYYY-MM'))
        lower(trim(b.email)) as email, to_char(e.starts_at at time zone ${tz}, 'YYYY-MM') as month, e.starts_at
      from bookings b join events e on e.id = b.event_id
      where ${sql.raw(SEATED)} and e.experience_type in ${sql.raw(SUNDAYS)}
        and e.starts_at >= ${`${first}-01`}::date and e.starts_at < ${`${shiftMonth(last, 1)}-01`}::date
      order by lower(trim(b.email)), to_char(e.starts_at at time zone ${tz}, 'YYYY-MM'), e.starts_at
    )
    select month, count(*)::int as guests, count(*) filter (where ${sql.raw(earlierVisit("g.email", "g.starts_at"))})::int as returning
    from g group by 1`);
  const guestsByMonth = new Map(guestRows.map((r) => [r.month, r]));

  // ---- membership revenue by the month it was paid (table may not exist yet)
  const paymentRows = await q<{ month: string; cents: number }>(sql`
    select to_char(paid_at at time zone ${tz}, 'YYYY-MM') as month, sum(amount_cents)::int as cents
    from membership_payments group by 1`).catch(() => [] as { month: string; cents: number }[]);
  const membershipByMonth = new Map(paymentRows.map((r) => [r.month, r.cents]));

  const months: MonthPoint[] = Array.from({ length: monthCount }, (_, i) => {
    const key = shiftMonth(first, i);
    const r = byMonth.get(key);
    const ticketCents = r?.revenue ?? 0;
    const membershipCents = membershipByMonth.get(key) ?? 0;
    return {
      month: key,
      revenueCents: ticketCents + membershipCents,
      ticketCents,
      membershipCents,
      seats: r?.seats ?? 0,
      targetCents: monthlyTargetCents(key),
      future: key > month,
      newGuests: (guestsByMonth.get(key)?.guests ?? 0) - (guestsByMonth.get(key)?.returning ?? 0),
      returningGuests: guestsByMonth.get(key)?.returning ?? 0,
    };
  });
  // ---- tickets sold by the month they were bought, and how far ahead.
  // A sale is a paid booking that wasn't made by moving another one; free
  // tickets (gifts) are not sales. Lead time is from paying to the Sunday it was bought for.
  const SALE = sql.raw(`b.payment_status = 'paid' and b.transferred_from_booking_id is null and b.amount_cents > 0`);
  const salesRows = await q<{ month: string; seats: number; revenue: number }>(sql`
    select to_char(b.created_at at time zone ${tz}, 'YYYY-MM') as month, sum(b.seats)::int as seats, sum(b.amount_cents)::int as revenue
    from bookings b
    where ${SALE} and b.created_at >= ${`${first}-01`}::date and b.created_at < ${nextStart}::date
    group by 1`);
  const salesByMonth = new Map(salesRows.map((r) => [r.month, r]));
  const sales: SalesMonth[] = months
    .filter((m) => m.month <= month)
    .map((m) => ({ month: m.month, seats: salesByMonth.get(m.month)?.seats ?? 0, revenueCents: salesByMonth.get(m.month)?.revenue ?? 0 }));
  const leadRows = await q<{ month: string; tickets: number; min: number; p25: number; median: number; p75: number; max: number }>(sql`
    with t as (
      select to_char(e.starts_at at time zone ${tz}, 'YYYY-MM') as month, greatest(extract(epoch from (e.starts_at - b.created_at)) / 86400, 0) as days
      from bookings b join events e on e.id = b.event_id
      where ${SALE} and e.starts_at >= ${`${first}-01`}::date and e.starts_at < ${`${shiftMonth(last, 1)}-01`}::date
    )
    select month, count(*)::int as tickets, min(days)::float as min, max(days)::float as max,
      percentile_cont(0.25) within group (order by days)::float as p25,
      percentile_cont(0.5) within group (order by days)::float as median,
      percentile_cont(0.75) within group (order by days)::float as p75
    from t group by 1 order by 1`);
  const leadTimes: LeadTimeRow[] = leadRows.map((r) => ({
    month: r.month,
    tickets: r.tickets,
    min: Math.round(r.min),
    p25: Math.round(r.p25),
    median: Math.round(r.median),
    p75: Math.round(r.p75),
    max: Math.round(r.max),
  }));
  const [recent] = await q<{ tickets: number; median: number | null }>(sql`
    select count(*)::int as tickets, percentile_cont(0.5) within group (order by extract(epoch from (e.starts_at - b.created_at)) / 86400)::float as median
    from bookings b join events e on e.id = b.event_id
    where ${SALE} and e.starts_at < now() and e.starts_at >= now() - interval '90 days'`);
  const leadMedianRecent = recent && recent.tickets > 0 && recent.median !== null ? { days: Math.round(recent.median), tickets: recent.tickets } : null;

  const cur = byMonth.get(month);
  const before = byMonth.get(prev);
  const curMembership = membershipByMonth.get(month) ?? 0;
  const prevMembership = membershipByMonth.get(prev) ?? 0;

  // ---- members and MRR. A membership counts from created_at until it is
  // canceled (updated_at of a canceled row); MRR is each plan's monthly price.
  const mrrCase = sql.raw(
    `case when complimentary then 0 else case plan ${Object.values(MEMBERSHIP_PLANS)
      .map((p) => `when '${p.id}' then ${p.monthlyCents}`)
      .join(" ")} else 0 end end`,
  );
  const membersAt = async (at: string) => {
    const [row] = await q<{ active: number; mrr: number }>(sql`
      select count(*)::int as active, coalesce(sum(${mrrCase}), 0)::int as mrr
      from memberships
      where created_at < ${at}::timestamptz and (status <> 'canceled' or updated_at >= ${at}::timestamptz)`);
    return row ?? { active: 0, mrr: 0 };
  };
  const membersEnd = await membersAt(isCurrentMonth ? new Date().toISOString() : `${nextStart} 00:00 Europe/Amsterdam`);
  const membersStart = await membersAt(`${monthStart} 00:00 Europe/Amsterdam`);
  const [memberMoves] = await q<{ new_members: number; churned: number }>(sql`
    select count(*) filter (where created_at >= ${`${monthStart} 00:00 Europe/Amsterdam`}::timestamptz and created_at < ${`${nextStart} 00:00 Europe/Amsterdam`}::timestamptz)::int as new_members,
           count(*) filter (where status = 'canceled' and updated_at >= ${`${monthStart} 00:00 Europe/Amsterdam`}::timestamptz and updated_at < ${`${nextStart} 00:00 Europe/Amsterdam`}::timestamptz)::int as churned
    from memberships`);

  // ---- per-month facts for this month and the one before
  const facts = async (start: string, end: string) => {
    const [row] = await q<{
      guests: number;
      returning: number;
      held_sold: number;
      held_capacity: number;
      held_seats: number;
      no_shows: number;
      bookings: number;
      answered: number;
      planned_cities: number;
      held_cities: number;
      open_capacity: number;
    }>(sql`
      with m as (
        select b.*, e.starts_at, e.city, e.capacity
        from bookings b join events e on e.id = b.event_id
        where ${sql.raw(PAID)} and e.starts_at >= ${start}::date and e.starts_at < ${end}::date
      ), g as (
        select lower(trim(b.email)) as email, min(e.starts_at) as starts_at
        from bookings b join events e on e.id = b.event_id
        where ${sql.raw(SEATED)} and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at >= ${start}::date and e.starts_at < ${end}::date
        group by 1
      )
      select
        (select count(*) from g)::int as guests,
        (select count(*) from g where ${sql.raw(earlierVisit("g.email", "g.starts_at"))})::int as returning,
        (select coalesce(sum(spots_sold), 0) from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
          and starts_at >= ${start}::date and starts_at < ${end}::date and starts_at < now())::int as held_sold,
        (select coalesce(sum(capacity), 0) from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
          and starts_at >= ${start}::date and starts_at < ${end}::date and starts_at < now())::int as held_capacity,
        (select coalesce(sum(seats), 0) from m where starts_at < now())::int as held_seats,
        (select coalesce(sum(seats), 0) from m where no_show_at is not null)::int as no_shows,
        (select count(*) from m where amount_cents > 0 or membership_id is not null)::int as bookings,
        (select count(*) from m where coalesce(nullif(trim(intro_ask_me_about), ''), nullif(trim(intro_favorite_spot), ''), nullif(trim(intro_into_now), '')) is not null)::int as answered,
        (select count(distinct city) from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
          and starts_at >= ${start}::date and starts_at < ${end}::date)::int as planned_cities,
        (select count(distinct city) from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
          and starts_at >= ${start}::date and starts_at < ${end}::date and starts_at < now())::int as held_cities,
        (select coalesce(sum(greatest(capacity - spots_sold, 0)), 0) from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
          and starts_at >= greatest(now(), ${start}::date) and starts_at < ${end}::date)::int as open_capacity`);
    return row!;
  };
  const [f, fp] = await Promise.all([facts(monthStart, nextStart), facts(prevStart, monthStart)]);

  // ---- repeat rate: all guests up to the end of the month, 2+ different Sundays
  const repeat = async (end: string) => {
    const [r] = await q<{ total: number; repeaters: number }>(sql`
      select count(*)::int as total, count(*) filter (where n >= 2)::int as repeaters
      from (select lower(b.email), count(distinct b.event_id) as n
            from bookings b join events e on e.id = b.event_id
            where ${sql.raw(PAID)} and e.starts_at < ${end}::date group by 1) t`);
    return r ? ratio(r.repeaters, r.total) : null;
  };

  // ---- everyone who signed up anywhere, counted from their first signup
  const [wl] = await q<{ total: number; new_month: number; new_prev: number }>(sql`
    with firsts as (select email, min(at) as created_at from ${sql.raw(PEOPLE)} p group by 1)
    select count(*)::int as total,
           count(*) filter (where created_at >= ${monthStart}::date and created_at < ${nextStart}::date)::int as new_month,
           count(*) filter (where created_at >= ${prevStart}::date and created_at < least(${monthStart}::date,
             ${prevStart}::date + (now() - ${monthStart}::date)))::int as new_prev
    from firsts where created_at < ${nextStart}::date`);

  // ---- ad spend (by spend date) vs tickets booked (by booking date)
  const spendRows = await q<{ month: string; spend: number }>(sql`
    select to_char(day, 'YYYY-MM') as month, sum(spend_cents)::int as spend from ad_spend_daily group by 1`).catch(() => []);
  const spendByMonth = new Map(spendRows.map((r) => [r.month, r.spend]));
  const hasAdSpend = spendRows.length > 0;
  const booked = await q<{ month: string; seats: number; revenue: number }>(sql`
    select to_char(b.created_at at time zone ${tz}, 'YYYY-MM') as month, sum(b.seats)::int as seats, sum(b.amount_cents)::int as revenue
    from bookings b where b.payment_status = 'paid' and b.amount_cents > 0 group by 1`);
  const bookedByMonth = new Map(booked.map((r) => [r.month, r]));
  const cpt = (m: string) => {
    const s = spendByMonth.get(m);
    const t = bookedByMonth.get(m)?.seats ?? 0;
    return hasAdSpend && s !== undefined && t > 0 ? s / t : null;
  };
  const roas = (m: string) => {
    const s = spendByMonth.get(m);
    return hasAdSpend && s ? (bookedByMonth.get(m)?.revenue ?? 0) / s : null;
  };

  // ---- unit economics, all time
  const [u] = await q<{ seats: number; revenue: number; guests: number }>(sql`
    select coalesce(sum(b.seats), 0)::int as seats, coalesce(sum(b.amount_cents), 0)::int as revenue, count(distinct lower(b.email))::int as guests
    from bookings b where b.payment_status = 'paid' and b.amount_cents > 0 and b.created_at >= ${SINCE}::date`);
  const totalSpend = spendRows.reduce((sum, r) => sum + r.spend, 0);
  const firstSpendMonth = spendRows.map((r) => r.month).sort()[0];
  const [acquired] = firstSpendMonth
    ? await q<{ n: number }>(sql`
        select count(*)::int as n from (
          select lower(email), min(created_at) as first_at from bookings where payment_status = 'paid' and amount_cents > 0 group by 1
        ) t where first_at >= ${`${firstSpendMonth}-01`}::date`)
    : [{ n: 0 }];
  const avgPrice = u && u.seats > 0 ? u.revenue / u.seats : 1000;
  const ticketsPerGuest = u && u.guests > 0 ? u.seats / u.guests : 0;
  const curCpt = cpt(month);

  // ---- funnel: PostHog (30 days) and waitlist -> first booking
  const until = new Date();
  const since = new Date(until.getTime() - 30 * 86_400_000);
  const [posthog, [wf]] = await Promise.all([
    getFunnelPeople(since.toISOString().slice(0, 19).replace("T", " "), until.toISOString().slice(0, 19).replace("T", " ")).catch(() => null),
    q<{ signups: number; booked: number }>(sql`
      select count(distinct lower(w.email))::int as signups,
             count(distinct lower(w.email)) filter (where exists (
               select 1 from bookings b where lower(b.email) = lower(w.email) and b.payment_status = 'paid' and b.amount_cents > 0 and b.created_at >= w.created_at))::int as booked
      from waitlist_signups w where w.created_at > now() - interval '30 days'`),
  ]);

  // ---- channels this month (by booking date), from the stored attribution
  const channelRows = await q<{ channel: string; campaign: string | null; bookings: number; seats: number; revenue: number }>(sql`
    with t as (
      select b.id, b.seats, b.amount_cents,
        coalesce(u.payload->'attribution'->'last', c.attribution->'last') as last,
        u.payload->>'utm_campaign' as utm_campaign, u.payload->>'utm_source' as utm_source, u.payload->>'utm_medium' as utm_medium
      from bookings b
      left join customers c on lower(c.email) = lower(b.email)
      left join lateral (select payload from booking_events be where be.booking_id = b.id and be.type = 'checkout_utm' limit 1) u on true
      where b.payment_status = 'paid' and b.amount_cents > 0
        and b.created_at > now() - make_interval(days => ${periodDays}::int)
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
    where day > current_date - ${periodDays}::int group by 1, 2`).catch(() => []);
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
    const label = meta
      ? `Meta: ${hit?.name ?? r.campaign ?? "onbekende campagne"}`
      : r.channel === "E-mail" && r.campaign
        ? `E-mail: ${r.campaign}`
        : r.channel;
    const row = channelMap.get(label) ?? { channel: label, bookings: 0, seats: 0, revenueCents: 0, spendCents: meta ? (hit?.spend ?? null) : null };
    row.bookings += r.bookings;
    row.seats += r.seats;
    row.revenueCents += r.revenue;
    channelMap.set(label, row);
  }
  // Campaigns that spent but sold nothing this month still belong on the list.
  for (const c of campaignSpend) {
    const label = `Meta: ${c.campaign_name}`;
    if (!channelMap.has(label) && c.spend > 0) channelMap.set(label, { channel: label, bookings: 0, seats: 0, revenueCents: 0, spendCents: c.spend });
  }
  const channels = [...channelMap.values()].sort((a, b) => b.seats - a.seats || (b.spendCents ?? 0) - (a.spendCents ?? 0));

  // ---- cities
  const cityRows = await q<{
    city: string;
    held: number;
    held_sold: number;
    held_capacity: number;
    seats: number;
    revenue: number;
    waitlist: number;
    next_at: Date | null;
    next_sold: number | null;
    next_capacity: number | null;
  }>(sql`
    with cities as (select distinct city from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)})
    select ci.city,
      (select count(*) from events e where e.city = ci.city and e.workflow_status = 'published' and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at < now())::int as held,
      (select coalesce(sum(spots_sold), 0) from events e where e.city = ci.city and e.workflow_status = 'published' and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at < now())::int as held_sold,
      (select coalesce(sum(capacity), 0) from events e where e.city = ci.city and e.workflow_status = 'published' and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at < now())::int as held_capacity,
      (select coalesce(sum(b.seats), 0) from bookings b join events e on e.id = b.event_id where e.city = ci.city and e.experience_type in ${sql.raw(SUNDAYS)} and ${sql.raw(PAID)})::int as seats,
      (select coalesce(sum(b.amount_cents), 0) from bookings b join events e on e.id = b.event_id where e.city = ci.city and e.experience_type in ${sql.raw(SUNDAYS)} and ${sql.raw(PAID)})::int as revenue,
      (select count(distinct p.email) from ${sql.raw(PEOPLE)} p where lower(p.city) = lower(ci.city))::int as waitlist,
      n.starts_at as next_at, n.spots_sold as next_sold, n.capacity as next_capacity
    from cities ci
    left join lateral (select starts_at, spots_sold, capacity from events e where e.city = ci.city and e.workflow_status = 'published'
      and e.experience_type in ${sql.raw(SUNDAYS)} and e.starts_at > now() order by e.starts_at limit 1) n on true
    order by seats desc`);
  const cities: CityRow[] = cityRows.map((r) => ({
    city: r.city,
    held: r.held,
    seats: r.seats,
    fill: ratio(r.held_sold, r.held_capacity),
    revenueCents: r.revenue,
    waitlist: r.waitlist,
    next: r.next_at ? { date: new Date(r.next_at).toISOString(), sold: r.next_sold ?? 0, capacity: r.next_capacity ?? 0 } : null,
  }));

  // ---- the chosen month per city
  const cityMonthRows = await q<{ city: string; sundays: number; seats: number; capacity: number; guests: number; returning: number; revenue: number; waitlist: number }>(sql`
    with ev as (
      select id, city, capacity, starts_at from events
      where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)}
        and starts_at >= ${`${monthStart} 00:00 Europe/Amsterdam`}::timestamptz and starts_at < ${`${nextStart} 00:00 Europe/Amsterdam`}::timestamptz
    ), g as (
      select distinct on (lower(trim(b.email)), ev.city) lower(trim(b.email)) as email, ev.city, ev.starts_at
      from bookings b join ev on ev.id = b.event_id where ${sql.raw(SEATED)}
      order by lower(trim(b.email)), ev.city, ev.starts_at
    )
    select c.city,
      (select count(*) from ev where ev.city = c.city)::int as sundays,
      (select coalesce(sum(capacity), 0) from ev where ev.city = c.city)::int as capacity,
      (select coalesce(sum(b.seats), 0) from bookings b join ev on ev.id = b.event_id where ev.city = c.city and ${sql.raw(SEATED)})::int as seats,
      (select coalesce(sum(b.amount_cents), 0) from bookings b join ev on ev.id = b.event_id where ev.city = c.city and ${sql.raw(PAID)})::int as revenue,
      (select count(*) from g where g.city = c.city)::int as guests,
      (select count(*) from g where g.city = c.city and ${sql.raw(earlierVisit("g.email", "g.starts_at"))})::int as returning,
      (select count(distinct p.email) from ${sql.raw(PEOPLE)} p where lower(p.city) = lower(c.city))::int as waitlist
    from (select distinct city from ev) c
    order by seats desc, c.city`);
  const cityMonth: CityMonthRow[] = cityMonthRows.map((r) => ({
    city: r.city,
    sundays: r.sundays,
    seats: r.seats,
    capacity: r.capacity,
    newFaces: r.guests - r.returning,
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

  // ---- bookings per week (12) and per day (8 weeks), by the day they were made
  const weeks = (
    await q<{ week: string; seats: number; revenue: number }>(sql`
      select to_char(w, 'YYYY-MM-DD') as week, coalesce(sum(b.seats), 0)::int as seats, coalesce(sum(b.amount_cents), 0)::int as revenue
      from generate_series(date_trunc('week', now() at time zone ${tz}) - interval '11 weeks', date_trunc('week', now() at time zone ${tz}), interval '1 week') w
      left join bookings b on b.payment_status = 'paid' and b.amount_cents > 0 and date_trunc('week', b.created_at at time zone ${tz}) = w
      group by 1 order by 1`)
  ).map((r) => ({ week: r.week, seats: r.seats, revenueCents: r.revenue }));
  // The chart shows twice the chosen period: per day, or per week for a year.
  const byWeek = periodDays > 60;
  const span = Math.max(14, periodDays * 2);
  const seriesRows = await q<{ day: string; seats: number }>(
    byWeek
      ? sql`
    select to_char(w, 'YYYY-MM-DD') as day, coalesce(sum(b.seats), 0)::int as seats
    from generate_series(date_trunc('week', now() at time zone ${tz}) - interval '51 weeks', date_trunc('week', now() at time zone ${tz}), interval '1 week') w
    left join bookings b on b.payment_status = 'paid' and b.amount_cents > 0 and date_trunc('week', b.created_at at time zone ${tz}) = w
    group by 1 order by 1`
      : sql`
    select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(b.seats), 0)::int as seats
    from generate_series((now() at time zone ${tz})::date - (${span}::int - 1), (now() at time zone ${tz})::date, interval '1 day') d
    left join bookings b on b.payment_status = 'paid' and b.amount_cents > 0 and (b.created_at at time zone ${tz})::date = d::date
    group by 1 order by 1`,
  );
  const daySpend = await q<{ day: string; spend: number }>(sql`
    select day::text as day, sum(spend_cents)::int as spend from ad_spend_daily where day >= current_date - 400 group by 1`).catch(() => []);
  // A day without ads has no row, so "known through" is the day before the last import, or the last day with spend.
  const [through] = await q<{ day: string | null; stale: boolean | null }>(sql`
    with t as (select greatest(max(day), (max(updated_at) at time zone ${tz})::date - 1) as day from ad_spend_daily)
    select day::text as day, day < (now() at time zone ${tz})::date - 2 as stale from t`).catch(() => [{ day: null, stale: null }]);
  const adSpendThrough = through?.day ?? null;
  const adSpendStale = through?.stale ?? false;
  const spendByDay = new Map(daySpend.map((r) => [r.day, r.spend]));
  const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const points: DayPoint[] = seriesRows.map((r) => {
    if (!adSpendThrough || r.day > adSpendThrough) return { day: r.day, seats: r.seats, spendCents: null };
    let spend = 0;
    for (let i = 0; i < (byWeek ? 7 : 1); i++) spend += spendByDay.get(addDays(r.day, i)) ?? 0;
    return { day: r.day, seats: r.seats, spendCents: spend };
  });
  const [pr] = await q<{ seats: number; revenue: number; seats_prev: number; revenue_prev: number }>(sql`
    select coalesce(sum(seats) filter (where created_at > now() - make_interval(days => ${periodDays}::int)), 0)::int as seats,
           coalesce(sum(amount_cents) filter (where created_at > now() - make_interval(days => ${periodDays}::int)), 0)::int as revenue,
           coalesce(sum(seats) filter (where created_at <= now() - make_interval(days => ${periodDays}::int)), 0)::int as seats_prev,
           coalesce(sum(amount_cents) filter (where created_at <= now() - make_interval(days => ${periodDays}::int)), 0)::int as revenue_prev
    from bookings where payment_status = 'paid' and amount_cents > 0 and created_at > now() - make_interval(days => ${periodDays * 2}::int)`);
  const [ps] = await q<{ spend: number | null }>(sql`
    select sum(spend_cents)::int as spend from ad_spend_daily where day > current_date - ${periodDays}::int`).catch(() => [{ spend: null }]);
  const periodSpend = adSpendThrough && !adSpendStale ? (ps?.spend ?? 0) : null;

  // ---- the Sundays still to come
  const upcoming = await q<UpcomingRow>(sql`
    select id::text as id, city, starts_at::text as date, spots_sold::int as sold, capacity::int as capacity,
      greatest(0, ceil(extract(epoch from starts_at - now()) / 86400))::int as "daysLeft"
    from events where workflow_status = 'published' and experience_type in ${sql.raw(SUNDAYS)} and starts_at > now()
    order by starts_at limit 12`);
  const [memberKinds] = await q<{ paying: number; complimentary: number }>(sql`
    select count(*) filter (where not complimentary)::int as paying, count(*) filter (where complimentary)::int as complimentary
    from memberships where status <> 'canceled'`).catch(() => [{ paying: 0, complimentary: 0 }]);

  // ---- who our guest is (last 90 days)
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
          case (select w.preferences->'ageRange'->>0 from waitlist_signups w where lower(w.email) = lower(b.email) order by w.created_at desc limit 1)
            when '25_34' then 30 when '35_44' then 40 when '45_plus' then 50 when '18_24' then 22 else null end) as age_years,
        ${sql.raw(earlierVisit("lower(trim(b.email))", "e.starts_at"))} as returning_guest
      from bookings b join events e on e.id = b.event_id
      where ${sql.raw(PAID)} and b.amount_cents > 0 and b.created_at > now() - interval '90 days'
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

  const isCurrent = isCurrentMonth;
  const fillNow = ratio(f.held_sold, f.held_capacity);
  const fillPrev = ratio(fp.held_sold, fp.held_capacity);
  // Expected seats for the month: what's sold, plus the open seats filled
  // at the average fill of every Sunday held so far.
  const heldSold = cityRows.reduce((sum, r) => sum + r.held_sold, 0);
  const heldCapacity = cityRows.reduce((sum, r) => sum + r.held_capacity, 0);
  const overallFill = ratio(heldSold, heldCapacity);
  const projected = isCurrent && overallFill !== null ? Math.round((cur?.seats ?? 0) + f.open_capacity * overallFill) : null;

  return {
    month,
    previousMonth: prev,
    isCurrentMonth: isCurrent,
    kpis: {
      revenueCents: { value: (cur?.revenue ?? 0) + curMembership, previous: (before?.revenue ?? 0) + prevMembership },
      ticketRevenueCents: { value: cur?.revenue ?? 0, previous: before?.revenue ?? 0 },
      membershipRevenueCents: { value: curMembership, previous: prevMembership },
      targetCents: monthlyTargetCents(month),
      mrrCents: { value: membersEnd.mrr, previous: membersStart.mrr },
      members: {
        active: { value: membersEnd.active, previous: membersStart.active },
        new: memberMoves?.new_members ?? 0,
        churned: memberMoves?.churned ?? 0,
      },
      seats: { value: cur?.seats ?? 0, previous: before?.seats ?? 0 },
      projectedSeats: projected,
      guests: { value: f.guests, previous: fp.guests },
      repeatRate: { value: await repeat(nextStart), previous: await repeat(monthStart) },
      fillRate: { value: fillNow, previous: fillPrev },
      costPerTicketCents: { value: curCpt, previous: cpt(prev) },
      roas: { value: roas(month), previous: roas(prev) },
      waitlistTotal: wl?.total ?? 0,
      waitlistNew: { value: wl?.new_month ?? 0, previous: wl?.new_prev ?? 0 },
      cities: { planned: f.planned_cities, held: f.held_cities },
      noShowRate: { value: ratio(f.no_shows, f.held_seats), previous: ratio(fp.no_shows, fp.held_seats) },
      answeredRate: { value: ratio(f.answered, f.bookings), previous: ratio(fp.answered, fp.bookings) },
      newFaces: { value: f.guests - f.returning, previous: fp.guests - fp.returning },
      returningShare: { value: ratio(f.returning, f.guests), previous: ratio(fp.returning, fp.guests) },
      comeBack60: (() => {
        const ripe = cohorts.filter((c) => c.matured >= 60);
        const base = ripe.reduce((sum, c) => sum + c.guests, 0);
        const back = ripe.reduce((sum, c) => sum + c.back60, 0);
        return { rate: ratio(back, base), back, base };
      })(),
    },
    hasAdSpend,
    adSpendThrough,
    adSpendStale,
    months,
    sales,
    leadTimes,
    leadMedianRecent,
    weeks,
    series: { bucket: byWeek ? "week" : "day", points },
    period: {
      days: periodDays,
      seats: { value: pr?.seats ?? 0, previous: pr?.seats_prev ?? 0 },
      revenueCents: { value: pr?.revenue ?? 0, previous: pr?.revenue_prev ?? 0 },
      spendCents: periodSpend,
      costPerSeatCents: periodSpend !== null && periodSpend > 0 && (pr?.seats ?? 0) > 0 ? Math.round(periodSpend / pr!.seats) : null,
    },
    members: { paying: memberKinds?.paying ?? 0, complimentary: memberKinds?.complimentary ?? 0 },
    retention: {
      attended: cohorts.reduce((sum, c) => sum + c.guests, 0),
      cameBack: cohorts.reduce((sum, c) => sum + c.backEver, 0),
      cities: retentionCities,
      winBack: winBackAll.slice(0, 40),
      winBackTotal: winBackAll.length,
    },
    upcoming,
    unit: {
      avgPriceCents: Math.round(avgPrice),
      costPerTicketCents: curCpt,
      contributionCents: curCpt !== null ? Math.round(avgPrice - curCpt) : null,
      ticketsPerGuest,
      ltvCents: Math.round(ticketsPerGuest * avgPrice),
      cacCents: hasAdSpend && acquired && acquired.n > 0 ? Math.round(totalSpend / acquired.n) : null,
    },
    funnel: { posthog, waitlistNew: wf?.signups ?? 0, waitlistBooked: wf?.booked ?? 0 },
    channels,
    cities,
    cityMonth,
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
    },
  };
}
