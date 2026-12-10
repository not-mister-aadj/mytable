import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";

/**
 * One past Sunday at a bar: the month it fell in, the guests who came, the
 * customers who booked those seats and the extra seats they brought along.
 */
export type VenueMapEdition = { month: string; guests: number; customers: string[]; extra: number };

/** The map counts Sundays from this date on. */
export const VENUE_MAP_FROM = "2026-10-25";

export type VenueMapRow = {
  id: string;
  name: string;
  city: string;
  address: string | null;
  imageUrl: string | null;
  partner: boolean;
  lat: number;
  lng: number;
  /** Past Sundays with at least one paid guest, oldest first. */
  editions: VenueMapEdition[];
  firstAt: string | null;
  lastAt: string | null;
  /** The next Sunday planned at this bar, if any. */
  nextAt: string | null;
  /** Average bar rating from feedback (1 to 5) and how many rated it. */
  stars: number | null;
  rated: number;
  /** Feedback with a mood, and how many of those were "good" or "great". */
  moods: number;
  happy: number;
  contactName: string | null;
  email: string | null;
  website: string | null;
  mapsUrl: string | null;
};

/**
 * Every bar where a Sunday took place, for the map in Cijfers. Guests count
 * where they really sat (as in partners-data): the bar they rated, else
 * their group's bar, else the event's first bar. Bars with only a planned
 * Sunday are in too. Bars without coordinates are left out.
 */
export async function getVenueMap(): Promise<VenueMapRow[]> {
  const rows = (await getDb().execute(sql`
    with seat as (
      select b.seats, b.customer_id, e.id as event_id, e.starts_at, f.venue_rating, f.mood,
        b.no_show_at is null and b.cancelled_late_at is null as came,
        coalesce(f.venue_id, g.venue_id,
          (select ev.venue_id from event_venues ev where ev.event_id = e.id order by ev.position limit 1)) as venue_id
      from bookings b
      join events e on e.id = b.event_id
      left join booking_feedback f on f.booking_id = b.id
      left join event_groups g on g.id = b.group_id
      where b.payment_status = 'paid' and b.lifecycle_status = 'active' and e.starts_at < now()
        and e.starts_at >= (${VENUE_MAP_FROM}::date::timestamp at time zone 'Europe/Amsterdam')
    ),
    held as (
      select venue_id, event_id, min(starts_at) as starts_at,
        coalesce(sum(seats) filter (where came), 0)::int as guests,
        coalesce(json_agg(distinct customer_id) filter (where came and customer_id is not null), '[]') as customers,
        coalesce(sum(seats - 1) filter (where came), 0)::int as extra
      from seat group by 1, 2
    )
    select v.id, v.name, v.city, v.address, v.image_url as "imageUrl", v.partner,
      v.latitude::float as lat, v.longitude::float as lng,
      (select json_agg(json_build_object(
          'month', to_char(h.starts_at at time zone 'Europe/Amsterdam', 'YYYY-MM'),
          'guests', h.guests, 'customers', h.customers, 'extra', h.extra) order by h.starts_at)
        from held h where h.venue_id = v.id) as editions,
      (select min(h.starts_at) from held h where h.venue_id = v.id) as "firstAt",
      (select max(h.starts_at) from held h where h.venue_id = v.id) as "lastAt",
      (select min(e.starts_at) from events e join event_venues ev on ev.event_id = e.id
        where ev.venue_id = v.id and e.starts_at >= now()) as "nextAt",
      (select round(avg(s.venue_rating)::numeric, 1)::float from seat s where s.venue_id = v.id) as stars,
      (select count(s.venue_rating)::int from seat s where s.venue_id = v.id) as rated,
      (select count(s.mood)::int from seat s where s.venue_id = v.id) as moods,
      (select count(*)::int from seat s where s.venue_id = v.id and s.mood in ('good', 'great')) as happy,
      p.contact_name as "contactName", p.email, p.website, p.maps_url as "mapsUrl"
    from venues v
    left join lateral (
      select op.contact_name, op.email, op.website, op.maps_url from outreach_prospects op
      where op.city = v.city and lower(op.name) like '%' || lower(v.name) || '%'
      order by op.updated_at desc limit 1
    ) p on true
    where v.latitude is not null and v.longitude is not null
      and (exists (select 1 from held h where h.venue_id = v.id)
        or exists (select 1 from events e join event_venues ev on ev.event_id = e.id
          where ev.venue_id = v.id and e.starts_at >= now()))
    order by "firstAt" nulls last
  `)) as unknown as (Omit<VenueMapRow, "firstAt" | "lastAt" | "nextAt"> & {
    firstAt: Date | string | null;
    lastAt: Date | string | null;
    nextAt: Date | string | null;
  })[];

  const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

  return rows.map((r) => ({
    ...r,
    editions: r.editions ?? [],
    firstAt: iso(r.firstAt),
    lastAt: iso(r.lastAt),
    nextAt: iso(r.nextAt),
  }));
}

/** The cities we hold Sundays in: prospects elsewhere stay off the map. */
const PROSPECT_CITIES = ["Rotterdam", "Den Haag", "Utrecht", "Amsterdam", "Eindhoven"];

/** A bar from outreach that could host a Sunday: above 4 stars or newly opened, with a wine list worth it, or one that said no. */
export type ProspectMapRow = {
  id: string;
  name: string;
  city: string;
  address: string | null;
  website: string | null;
  mapsUrl: string | null;
  lat: number;
  lng: number;
  /** goed, basis or onbekend. */
  wineList: string;
  wineListNote: string | null;
  rating: string | null;
  reviews: number | null;
  status: string;
  category: string | null;
  /** wijnbar, bistro (bistro, brasserie, bar, eetcafé) or restaurant, by Google category or name. */
  kind: "wijnbar" | "bistro" | "restaurant";
  /** When it opened (YYYY-MM or YYYY), and whether that was in the last twelve months. */
  opened: string | null;
  isNew: boolean;
};

export async function getProspectMap(): Promise<ProspectMapRow[]> {
  const rows = (await getDb().execute(sql`
    select id, name, city, address, website, maps_url as "mapsUrl", lat, lng, coalesce(wine_list, 'onbekend') as "wineList",
      wine_list_note as "wineListNote", rating, reviews_count as reviews, status, category,
      case
        when coalesce(category, '') ~* '(wijnbar|wine bar|wijnproeverij|wijnlokaal)' or name ~* '(wijn ?bar|wine ?bar|wijnlokaal|vinoteca|enoteca)' then 'wijnbar'
        when coalesce(category, '') ~* '(bistro|brasserie|bar|eetcaf|caf[eé]|gastropub|pub|tapas)' or name ~* '(bistro|brasserie|bar\M|eetcaf)' then 'bistro'
        else 'restaurant'
      end as kind,
      opened, coalesce(opened >= to_char(now() - interval '12 months', 'YYYY-MM'), false) as "isNew"
    from outreach_prospects
    where lat is not null and lng is not null and status <> 'partner'
      and city in (${sql.join(PROSPECT_CITIES.map((c) => sql`${c}`), sql`, `)})
      and (nullif(replace(rating, ',', '.'), '')::numeric > 4 or opened is not null)
      and (coalesce(wine_list, 'onbekend') <> 'geen' or status = 'not_interested')
    order by city, name
  `)) as unknown as ProspectMapRow[];
  return rows.map((r) => ({ ...r, lat: Number(r.lat), lng: Number(r.lng) }));
}
