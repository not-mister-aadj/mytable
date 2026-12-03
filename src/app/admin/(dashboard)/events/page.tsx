import { asc, sql } from "drizzle-orm";
import { events } from "@/db/schema";
import { getDb, isDbConfigured } from "@/db/index";
import { requireAdmin } from "@/lib/admin-auth";
import { loadUpcomingSundays } from "@/lib/admin/today-data";
import { EventsList } from "@/components/admin/EventsList";

export default async function AdminEventsPage() {
  await requireAdmin();
  if (!isDbConfigured()) {
    return <p>Database niet geconfigureerd.</p>;
  }
  const db = getDb();
  const [rows, venueRows, upcoming] = await Promise.all([
    db.select().from(events).orderBy(asc(events.startsAt)),
    db.execute(sql`
      select ev.event_id, array_agg(v.name order by ev.position) as names
      from event_venues ev join venues v on v.id = ev.venue_id group by ev.event_id`) as unknown as Promise<Array<{ event_id: string; names: string[] }>>,
    loadUpcomingSundays(null),
  ]);
  const venues = Object.fromEntries(venueRows.map((r) => [r.event_id, r.names]));
  const stats = Object.fromEntries(upcoming.map((s) => [s.id, s]));

  return <EventsList events={rows} venues={venues} stats={stats} />;
}
