import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import type { Range } from "@/lib/admin/board-data";

/** Instroom on the Cijfers overview: bookings and waitlist sign-ups per day,
 * week or month of the chosen range, by the moment they happened. */

export type IntakeUnit = "day" | "week" | "month";
export const INTAKE_UNITS: IntakeUnit[] = ["day", "week", "month"];

/** A sign-up that booked within this long counts as "direct geboekt". */
export const DIRECT_HOURS = 24;

export type IntakeRow = {
  /** First day of the day, week (Monday) or month. */
  key: string;
  /** Paid bookings made then, not moved from another Sunday. */
  bookings: number;
  /** Of those: seats from a club membership. */
  memberBookings: number;
  seats: number;
  /** People on a city waitlist for the first time (one per email, whatever the cities). */
  newPeople: number;
  /** Of those: booked within DIRECT_HOURS of signing up, and never booked before. */
  direct: number;
  /** Sign-ups on the waitlist of one Sunday. */
  sundayWaitlist: number;
};

const TZ = "Europe/Amsterdam";
const NOT_TEST = (col: string) =>
  `${col} !~ '@example\\.(com|org|net)$' and ${col} !~ '\\.(invalid|test|example|localhost)$' and split_part(${col}, '@', 1) !~ '(\\+test|^test[-._+0-9])'`;
const BOOKED = `b.payment_status = 'paid' and b.transferred_from_booking_id is null`;

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const nextMonth = (iso: string) => {
  const [y, m] = iso.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
};

function unitOf(day: string, u: IntakeUnit): string {
  if (u === "day") return day;
  if (u === "month") return `${day.slice(0, 7)}-01`;
  const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}
const nextUnit = (key: string, u: IntakeUnit) => (u === "day" ? addDays(key, 1) : u === "week" ? addDays(key, 7) : nextMonth(key));

/** One row per day, week or month of the range, up to today, newest first. */
export async function getIntake(range: Range, unit: IntakeUnit): Promise<IntakeRow[]> {
  const db = getDb();
  const q = async <T>(query: ReturnType<typeof sql>) => (await db.execute(query)) as unknown as T[];
  const now = today();
  const start = `${range.from}-01`;
  const endMonth = nextMonth(`${range.to}-01`);
  const lastDay = endMonth <= now ? addDays(endMonth, -1) : now;
  if (lastDay < start) return [];

  const keys: string[] = [];
  for (let k = unitOf(start, unit); k <= lastDay; k = nextUnit(k, unit)) keys.push(k);
  // Whole weeks and months, also where they stick out of the range.
  const from = `${keys[0]} 00:00 ${TZ}`;
  const until = `${nextUnit(keys[keys.length - 1]!, unit)} 00:00 ${TZ}`;
  const key = (col: string) => sql.raw(`to_char(date_trunc('${unit}', ${col} at time zone '${TZ}'), 'YYYY-MM-DD')`);

  const [bookingRows, peopleRows, sundayRows] = await Promise.all([
    q<{ key: string; bookings: number; members: number; seats: number }>(sql`
      select ${key("b.created_at")} as key, count(*)::int as bookings,
             count(*) filter (where b.membership_id is not null)::int as members, sum(b.seats)::int as seats
      from bookings b
      where ${sql.raw(BOOKED)} and ${sql.raw(NOT_TEST("lower(b.email)"))}
        and b.created_at >= ${from}::timestamptz and b.created_at < ${until}::timestamptz
      group by 1`),
    q<{ key: string; people: number; direct: number }>(sql`
      with first as (
        select lower(trim(email)) as email, min(created_at) as at from waitlist_signups group by 1
      )
      select ${key("f.at")} as key, count(*)::int as people,
        count(*) filter (where
          exists (select 1 from bookings b where lower(trim(b.email)) = f.email and ${sql.raw(BOOKED)}
                    and b.created_at >= f.at - interval '1 hour' and b.created_at < f.at + ${sql.raw(`interval '${DIRECT_HOURS} hours'`)})
          and not exists (select 1 from bookings b where lower(trim(b.email)) = f.email and b.payment_status = 'paid'
                    and b.created_at < f.at - interval '1 hour')
        )::int as direct
      from first f
      where ${sql.raw(NOT_TEST("f.email"))} and f.at >= ${from}::timestamptz and f.at < ${until}::timestamptz
      group by 1`),
    q<{ key: string; n: number }>(sql`
      select ${key("n.created_at")} as key, count(*)::int as n
      from event_notify_signups n
      where ${sql.raw(NOT_TEST("lower(n.email)"))} and n.created_at >= ${from}::timestamptz and n.created_at < ${until}::timestamptz
      group by 1`),
  ]);

  const bookingsBy = new Map(bookingRows.map((r) => [r.key, r]));
  const peopleBy = new Map(peopleRows.map((r) => [r.key, r]));
  const sundayBy = new Map(sundayRows.map((r) => [r.key, r.n]));
  return keys
    .map((k) => ({
      key: k,
      bookings: bookingsBy.get(k)?.bookings ?? 0,
      memberBookings: bookingsBy.get(k)?.members ?? 0,
      seats: bookingsBy.get(k)?.seats ?? 0,
      newPeople: peopleBy.get(k)?.people ?? 0,
      direct: peopleBy.get(k)?.direct ?? 0,
      sundayWaitlist: sundayBy.get(k) ?? 0,
    }))
    .reverse();
}
