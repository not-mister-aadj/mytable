import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { CHURN_AHEAD, CHURN_DAYS, type Growth, type GrowthDay } from "@/lib/admin/growth-types";

const TZ = "Europe/Amsterdam";
const REAL = (col: string) =>
  `${col} !~ '@example\\.(com|org|net)$' and ${col} !~ '\\.(invalid|test|example|localhost)$' and split_part(${col}, '@', 1) !~ '(\\+test|^test[-._+0-9])'`;

/**
 * Growth since the first account or payment, one row per day through today.
 * Paid: a seat that cost money (not one moved from another booking) or a club
 * membership payment; free memberships and gifted seats don't count.
 * Churned: paid before, then CHURN_DAYS without a payment, a booked Sunday
 * or a running club period.
 */
export async function getGrowth(): Promise<Growth> {
  const db = getDb();
  const rows = (await db.execute(sql`
    with acc as (
      select (created_at at time zone ${sql.raw(`'${TZ}'`)})::date as day from auth.users
      where email is not null and ${sql.raw(REAL("lower(email)"))}
    ),
    pay as (
      select lower(trim(email)) as email, created_at as at from bookings
      where payment_status = 'paid' and amount_cents > 0 and transferred_from_booking_id is null
      union all
      select lower(trim(email)), coalesce(paid_at, created_at) from membership_payments where amount_cents > 0
    ),
    ranked as (
      select email, (at at time zone ${sql.raw(`'${TZ}'`)})::date as day, row_number() over (partition by email order by at) as n
      from pay where ${sql.raw(REAL("email"))}
    ),
    -- Last sign of life of everyone who paid: a payment, a Sunday they booked, the end of a club period.
    active as (
      select lower(trim(b.email)) as email, greatest(b.created_at, e.starts_at) as at
      from bookings b join events e on e.id = b.event_id
      where b.payment_status = 'paid' and b.lifecycle_status = 'active'
      union all
      select lower(trim(email)), coalesce(period_end, paid_at, created_at) from membership_payments where amount_cents > 0
    ),
    churn as (
      select (max(a.at) at time zone ${sql.raw(`'${TZ}'`)})::date + ${sql.raw(String(CHURN_DAYS))} as day
      from active a where a.email in (select email from ranked)
      group by a.email
    ),
    days as (
      select generate_series(
        least((select min(day) from acc), (select min(day) from ranked)),
        (now() at time zone ${sql.raw(`'${TZ}'`)})::date + ${sql.raw(String(CHURN_AHEAD))}, interval '1 day')::date as day
    )
    select to_char(d.day, 'YYYY-MM-DD') as day,
      (select count(*) from acc a where a.day = d.day)::int as accounts,
      (select count(*) from ranked r where r.day = d.day and r.n = 1)::int as "firstPaid",
      (select count(*) from ranked r where r.day = d.day and r.n = 2)::int as "secondPaid",
      (select count(*) from churn c where c.day = d.day)::int as churned
    from days d order by d.day`)) as unknown as GrowthDay[];
  return {
    days: rows.slice(0, rows.length - CHURN_AHEAD),
    churnAhead: rows.slice(rows.length - CHURN_AHEAD).map((r) => r.churned),
  };
}
