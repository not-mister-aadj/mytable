import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { getDb } from "@/db/index";
import { events } from "@/db/schema";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { amsterdamDateIso } from "@/lib/sunday-wine-table";
import { sundaySocialSlugFromCity } from "@/lib/sunday-social-cities";

/** Published Sunday Socials still to come, one per city and date, for the sitemap. */
export async function getUpcomingSundaySocialDates(): Promise<{ citySlug: string; date: string; updatedAt: Date | null }[]> {
  const rows = await getDb()
    .select({ city: events.city, startsAt: events.startsAt, updatedAt: events.updatedAt })
    .from(events)
    .where(
      and(
        eq(events.workflowStatus, "published"),
        inArray(events.experienceType, [SUNDAY_SOCIAL_TYPE, JOUW_TAFEL_TYPE]),
        gt(events.startsAt, new Date()),
      ),
    )
    .orderBy(asc(events.startsAt));
  const seen = new Set<string>();
  const out: { citySlug: string; date: string; updatedAt: Date | null }[] = [];
  for (const r of rows) {
    const citySlug = sundaySocialSlugFromCity(r.city);
    if (!citySlug) continue;
    const date = amsterdamDateIso(r.startsAt);
    const key = `${citySlug}/${date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ citySlug, date, updatedAt: r.updatedAt ?? null });
  }
  return out;
}
