import { sql } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/db/index";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { feedbackUrl } from "@/lib/feedback";
import { normalizeEmail } from "@/lib/customers/normalize";

/** One Sunday someone really sat at a table: where, when, and their stars. */
export type VisitedBar = {
  bookingId: string;
  startsAt: string;
  city: string;
  venue: string | null;
  imageUrl: string | null;
  /** Their 1 to 5 stars for the bar, or null. */
  rating: number | null;
  /** Filled in the feedback form (with or without stars). */
  answered: boolean;
  /** The feedback form of that Sunday, when nothing was filled in yet. */
  reviewPath: string | null;
};

/**
 * "Geschiedenis" in Mijn tafels: the Sundays this address was at, newest
 * first. Only where they really came (paid, not moved, no late cancel, no
 * no-show). The bar is their group's, else the Sunday's first.
 */
export async function loadVisitedBars(email: string, locale: "nl" | "en", now = new Date()): Promise<VisitedBar[]> {
  if (!isDbConfigured() || !email) return [];
  const rows = (await getDb().execute(sql`
    select b.id as booking_id, e.starts_at, e.city,
      coalesce(gv.name, fv.name) as venue, coalesce(gv.image_url, fv.image_url) as image_url,
      f.venue_rating as rating, (f.mood is not null) as answered
    from bookings b
    join events e on e.id = b.event_id
    left join event_groups g on g.id = b.group_id
    left join venues gv on gv.id = g.venue_id
    left join lateral (
      select v.name, v.image_url from event_venues ev join venues v on v.id = ev.venue_id
      where ev.event_id = e.id order by ev.position limit 1
    ) fv on true
    left join booking_feedback f on f.booking_id = b.id
    where lower(trim(b.email)) = ${normalizeEmail(email)}
      and b.payment_status = 'paid' and b.lifecycle_status = 'active'
      and b.no_show_at is null and b.cancelled_late_at is null
      and e.experience_type in (${SUNDAY_SOCIAL_TYPE}, ${JOUW_TAFEL_TYPE})
      and e.starts_at < ${now.toISOString()}::timestamptz
    order by e.starts_at desc
    limit 50`)) as unknown as Array<{
    booking_id: string;
    starts_at: Date | string;
    city: string;
    venue: string | null;
    image_url: string | null;
    rating: number | null;
    answered: boolean;
  }>;
  return Promise.all(
    rows.map(async (r) => ({
      bookingId: r.booking_id,
      startsAt: new Date(r.starts_at).toISOString(),
      city: r.city,
      venue: r.venue,
      imageUrl: r.image_url,
      rating: r.rating,
      answered: Boolean(r.answered),
      reviewPath: r.answered ? null : await feedbackUrl(r.booking_id, locale, ""),
    })),
  );
}
