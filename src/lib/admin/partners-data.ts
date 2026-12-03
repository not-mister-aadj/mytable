import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";

export type PartnerRow = {
  id: string;
  name: string;
  city: string;
  area: string | null;
  imageUrl: string | null;
  partner: boolean;
  /** Events held there (with at least one paid guest). */
  held: number;
  /** Seats of guests who came (no late cancel, no no-show). */
  guests: number;
  /** Guests who sat there on two or more events. */
  returning: number;
  upcoming: number;
  upcomingGuests: number;
  lastAt: string | null;
  nextAt: string | null;
  /** Average bar rating from feedback (1 to 5) and how many rated it. */
  stars: number | null;
  rated: number;
  /** Average spend per guest from feedback (middle of the chosen range) and how many said. */
  spend: number | null;
  spendN: number;
};

/**
 * Per bar: where guests really sat. The bar they rated in feedback, else
 * their group's bar, else the event's first bar.
 */
export async function getPartners(): Promise<PartnerRow[]> {
  const rows = (await getDb().execute(sql`
    with seat as (
      select b.seats, e.id as event_id, e.starts_at, coalesce(b.customer_id::text, lower(b.email)) as who,
        f.venue_rating, f.spend_range,
        b.no_show_at is null and b.cancelled_late_at is null as came,
        coalesce(f.venue_id, g.venue_id,
          (select ev.venue_id from event_venues ev where ev.event_id = e.id order by ev.position limit 1)) as venue_id
      from bookings b
      join events e on e.id = b.event_id
      left join booking_feedback f on f.booking_id = b.id
      left join event_groups g on g.id = b.group_id
      where b.payment_status = 'paid' and b.lifecycle_status = 'active'
    ),
    again as (
      select venue_id, count(*)::int as n from (
        select venue_id, who from seat where starts_at < now() and came group by 1, 2 having count(distinct event_id) >= 2
      ) x group by 1
    )
    select v.id, v.name, v.city, v.area, v.image_url as "imageUrl", v.partner,
      count(distinct s.event_id) filter (where s.starts_at < now())::int as held,
      coalesce(sum(s.seats) filter (where s.starts_at < now() and s.came), 0)::int as guests,
      coalesce(max(a.n), 0)::int as returning,
      count(distinct s.event_id) filter (where s.starts_at >= now())::int as upcoming,
      coalesce(sum(s.seats) filter (where s.starts_at >= now() and s.came), 0)::int as "upcomingGuests",
      max(s.starts_at) filter (where s.starts_at < now()) as "lastAt",
      min(s.starts_at) filter (where s.starts_at >= now()) as "nextAt",
      round(avg(s.venue_rating)::numeric, 1)::float as stars,
      count(s.venue_rating)::int as rated,
      round(avg(case s.spend_range when '0-20' then 10 when '20-40' then 30 when '40-60' then 50 when '60-80' then 70 when '80+' then 90 end)::numeric)::float as spend,
      count(s.spend_range)::int as "spendN"
    from venues v
    left join seat s on s.venue_id = v.id
    left join again a on a.venue_id = v.id
    group by v.id
    order by v.city, v.name`)) as unknown as Array<Omit<PartnerRow, "lastAt" | "nextAt"> & { lastAt: Date | string | null; nextAt: Date | string | null }>;
  return rows.map((r) => ({
    ...r,
    lastAt: r.lastAt ? new Date(r.lastAt).toISOString() : null,
    nextAt: r.nextAt ? new Date(r.nextAt).toISOString() : null,
  }));
}
