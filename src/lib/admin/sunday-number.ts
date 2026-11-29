import { sql, type SQL } from "drizzle-orm";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";

/**
 * The how-manieth Sunday this is for the guest: their Sundays up to and
 * including this one where they really sat at the table (paid, not moved,
 * no late cancel, no no-show). `email` and `startsAt` are the columns of the
 * booking and its event in the outer query.
 */
export function sundayNumberSql(email: SQL | unknown, startsAt: SQL | unknown): SQL<number> {
  return sql<number>`(
    select count(*)::int from bookings sb join events se on se.id = sb.event_id
    where lower(trim(sb.email)) = lower(trim(${email}))
      and sb.payment_status = 'paid' and sb.lifecycle_status = 'active'
      and sb.no_show_at is null and sb.cancelled_late_at is null
      and se.experience_type in (${SUNDAY_SOCIAL_TYPE}, ${JOUW_TAFEL_TYPE})
      and se.starts_at <= ${startsAt}
  )`;
}
