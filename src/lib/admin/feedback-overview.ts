import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { DISLIKED_LABELS, LIKED_LABELS, isSpendRange, type DislikedReason, type LikedReason, type SpendRange } from "@/lib/feedback-reasons";
import { sundayNumberSql } from "@/lib/admin/sunday-number";
import { REAL_REPORT_SQL } from "@/lib/feedback-report-sql";

/** The Feedback page in admin: how we score, per city and per bar, and every answer. */

type Mood = "great" | "good" | "meh" | "bad";
const REBOOK_DAYS = 60;

export type FeedbackPeriod = "30" | "90" | "all";

export type Score = {
  sundays: number;
  /** Guests who came (late cancellations and no-shows are counted apart and left out of every other number). */
  guests: number;
  /** Cancelled on their table page after the free-cancel deadline. */
  lateCancels: number;
  /** Marked "Niet gekomen" on the Sunday's page. */
  noShows: number;
  /** Guests whose Sunday had the feedback mail. */
  mailed: number;
  answered: number;
  /** NPS on "Hoe was het gezelschap?": Geweldig promotes, Leuk is neutral, Matig and Niet leuk detract. */
  promoters: number;
  detractors: number;
  /** Bar ratings (1 to 5 stars) and their sum, for the average. */
  venueRated: number;
  venueStars: number;
  /** Picked at least one tablemate. */
  picked: number;
  mutual: number;
  /** All guests, of them who booked again within REBOOK_DAYS so far, and how many are still inside that window. */
  rebookBase: number;
  rebooked: number;
  rebookOpen: number;
  reports: number;
  /** Answered "Hoeveel heb je uitgegeven?", and the sum of the middles of their ranges, in euros. */
  spendRated: number;
  spendSum: number;
};

export type FeedbackListRow = {
  bookingId: string;
  customerId: string | null;
  eventId: string;
  name: string;
  /** Their profile photo, else the one from the feedback form. */
  photoUrl: string | null;
  /** The how-manieth Sunday this was for them. */
  sundayNumber: number | null;
  startsAt: string;
  city: string;
  venue: string | null;
  group: number | null;
  mood: Mood | null;
  venueMood: Mood | null;
  venueRating: number | null;
  spend: SpendRange | null;
  wants: string[];
  liked: string[];
  disliked: string[];
  highlight: string | null;
  improve: string | null;
  /** Our reaction to this feedback, added by hand. */
  reply: { note: string | null; at: string } | null;
  reported: boolean;
  /** What they reported about others at this Sunday, oldest first. */
  reports: FeedbackReportItem[];
  /** When they finished the form; when they started it if not finished. */
  filledAt: string | null;
  /** Started but not finished. */
  filledPartly: boolean;
  next: NextBooking | null;
};

export type FeedbackReportItem = {
  /** Guests by name, the bar, "iemand anders" with their note. */
  about: string[];
  body: string;
  contactOk: boolean;
  email: string;
  createdAt: string;
  withdrawnAt: string | null;
  id: string;
  /** Our reaction added by hand: what we said, and when. */
  reply: { note: string | null; at: string } | null;
  /** A mail we wrote ourselves after the melding (sent by script): the first one. */
  mail: { subject: string; at: string; text: string; event: string | null } | null;
};

/** Their first booking for a later Sunday, and how it came about. */
export type NextBooking = { startsAt: string; city: string; how: "ticket" | "member" | "free"; early: boolean };

export type FeedbackOverview = {
  cities: string[];
  total: Score;
  perCity: (Score & { city: string })[];
  perVenue: (Score & { venue: string; city: string })[];
  rows: FeedbackListRow[];
};

type VisitRow = {
  booking_id: string;
  email: string;
  name: string | null;
  customer_id: string | null;
  event_id: string;
  starts_at: Date;
  city: string;
  venue: string | null;
  group_number: number | null;
  mood: Mood | null;
  venue_mood: Mood | null;
  venue_rating: number | null;
  spend_range: string | null;
  liked: string[] | null;
  disliked: string[] | null;
  highlight: string | null;
  improve: string | null;
  reply_note: string | null;
  replied_at: Date | string | null;
  want_names: string[] | null;
  want_ids: string[] | null;
  mailed: boolean;
  rebooked: boolean;
  next: { starts_at: string; city: string; member: boolean; free: boolean; early: boolean } | null;
  reports: number;
  report_items: {
    about: string[] | null;
    venue: boolean;
    other: boolean;
    other_note: string | null;
    body: string;
    contact_ok: boolean;
    created_at: string;
    withdrawn_at: string | null;
    id: string;
    reply_note: string | null;
    replied_at: string | null;
    mail: { subject: string; sent_at: string; event: string | null; text: string } | null;
  }[] | null;
  no_show: boolean;
  late_cancel: boolean;
  filled_started: Date | null;
  filled_done: Date | null;
  photo_url: string | null;
  sunday_number: number | null;
};

function emptyScore(): Score {
  return { sundays: 0, guests: 0, lateCancels: 0, noShows: 0, mailed: 0, answered: 0, promoters: 0, detractors: 0, venueRated: 0, venueStars: 0, picked: 0, mutual: 0, rebookBase: 0, rebooked: 0, rebookOpen: 0, reports: 0, spendRated: 0, spendSum: 0 };
}

/** period: days back from now, or a from/until window (until capped at now). */
export async function loadFeedbackOverview(
  period: FeedbackPeriod | { since: Date; until: Date },
  city: string | null,
  now = new Date(),
): Promise<FeedbackOverview> {
  const since = typeof period === "object" ? period.since : period === "all" ? new Date(0) : new Date(now.getTime() - Number(period) * 86_400_000);
  const until = typeof period === "object" && period.until < now ? period.until : now;
  const rows = await getDb().execute<VisitRow>(sql`
    select b.id as booking_id, b.email, b.customer_name as name, c.id as customer_id, e.id as event_id, e.starts_at, e.city,
      coalesce(fv.name, gv.name, (select v.name from event_venues ev join venues v on v.id = ev.venue_id where ev.event_id = e.id order by ev.position limit 1)) as venue,
      g.number as group_number, f.mood, f.venue_mood, f.venue_rating, f.spend_range, f.liked, f.disliked, f.highlight, f.improve, f.reply_note, f.replied_at,
      (select array_agg(split_part(coalesce(tb.customer_name, 'Gast'), ' ', 1)) from jsonb_array_elements_text(coalesce(f.want_to_see, '[]'::jsonb)) w(id) join bookings tb on tb.id::text = w.id) as want_names,
      (select array_agg(w.id) from jsonb_array_elements_text(coalesce(f.want_to_see, '[]'::jsonb)) w(id)) as want_ids,
      exists (select 1 from email_log l where l.customer_id = b.customer_id and l.sent_at > e.starts_at
        and (l.subject ilike 'hoe was het vanmiddag%' or l.subject ilike 'how was this afternoon%' or l.subject ilike '%hoe was je middag%' or l.subject ilike '%how was your afternoon%')) as mailed,
      exists (select 1 from bookings nb join events ne on ne.id = nb.event_id where nb.customer_id = b.customer_id and nb.id <> b.id
        and nb.payment_status = 'paid' and ne.starts_at > e.starts_at
        and nb.created_at < e.starts_at + make_interval(days => ${REBOOK_DAYS})) as rebooked,
      (select json_build_object('starts_at', ne.starts_at, 'city', ne.city, 'member', nb.membership_id is not null, 'free', nb.amount_cents = 0, 'early', nb.created_at < e.starts_at)
        from bookings nb join events ne on ne.id = nb.event_id
        where nb.customer_id = b.customer_id and nb.id <> b.id and nb.payment_status = 'paid' and nb.lifecycle_status = 'active' and ne.starts_at > e.starts_at
        order by ne.starts_at limit 1) as next,
      (select count(*)::int from feedback_reports r where r.booking_id = b.id and ${sql.raw(REAL_REPORT_SQL)}) as reports,
      (select json_agg(json_build_object(
          'about', (select array_agg(coalesce(nullif(trim(ab.customer_name), ''), ab.email)) from jsonb_array_elements_text(r.about) a(id) join bookings ab on ab.id::text = a.id),
          'venue', r.about_venue, 'other', r.about_other, 'other_note', r.about_other_note, 'body', r.body,
          'contact_ok', r.contact_ok, 'created_at', r.created_at, 'withdrawn_at', r.withdrawn_at,
          'id', r.id, 'reply_note', r.reply_note, 'replied_at', r.replied_at,
          'mail', (select json_build_object('subject', l.subject, 'sent_at', l.sent_at, 'event', l.last_event,
                     'text', regexp_replace(coalesce(l.html, ''), '<[^>]+>', '', 'g'))
                   from email_log l
                   where (l.customer_id = b.customer_id or l.email_normalized = lower(trim(b.email)))
                     and l.sent_at > r.created_at and l.source = 'script' and l.template = 'E-mail'
                   order by l.sent_at limit 1)) order by r.created_at)
        from feedback_reports r where r.booking_id = b.id and (jsonb_array_length(r.about) > 0 or r.about_venue or r.about_other)) as report_items,
      b.no_show_at is not null as no_show,
      b.cancelled_late_at is not null as late_cancel,
      f.created_at as filled_started,
      f.completed_at as filled_done,
      coalesce(c.photo_url, f.photo_url) as photo_url,
      ${sundayNumberSql(sql`b.email`, sql`e.starts_at`)} as sunday_number
    from bookings b
    join events e on e.id = b.event_id
    left join customers c on c.id = b.customer_id
    left join booking_feedback f on f.booking_id = b.id
    left join venues fv on fv.id = f.venue_id
    left join event_groups g on g.id = b.group_id
    left join venues gv on gv.id = g.venue_id
    where b.payment_status = 'paid' and b.lifecycle_status = 'active'
      and e.experience_type in (${SUNDAY_SOCIAL_TYPE}, ${JOUW_TAFEL_TYPE})
      and e.starts_at < ${until.toISOString()}::timestamptz and e.starts_at >= ${since.toISOString()}::timestamptz
    order by e.starts_at desc, b.customer_name`);

  const cities = [...new Set(rows.map((r) => r.city))].sort();
  const scoped = city ? rows.filter((r) => r.city === city) : rows;
  // Mutual: they picked someone at their Sunday who picked them back.
  const picksOf = new Map(scoped.filter((r) => !r.no_show && !r.late_cancel).map((r) => [r.booking_id, new Set(r.want_ids ?? [])]));
  const isMutual = (r: VisitRow) => (r.want_ids ?? []).some((id) => picksOf.get(id)?.has(r.booking_id));
  const rebookOpen = (r: VisitRow) => !r.rebooked && new Date(r.starts_at).getTime() >= now.getTime() - REBOOK_DAYS * 86_400_000;

  const tally = (list: VisitRow[]): Score => {
    const s = emptyScore();
    s.sundays = new Set(list.map((r) => r.event_id)).size;
    for (const r of list) {
      if (r.late_cancel) {
        s.lateCancels++;
        continue;
      }
      if (r.no_show) {
        s.noShows++;
        continue;
      }
      s.guests++;
      if (r.mailed || r.mood) s.mailed++;
      if (r.mood) {
        s.answered++;
        if (r.mood === "great") s.promoters++;
        if (r.mood === "meh" || r.mood === "bad") s.detractors++;
      }
      if (r.venue_rating) {
        s.venueRated++;
        s.venueStars += r.venue_rating;
      }
      // Klik is a share of who answered: someone who only got as far as picking would push it past 100%.
      if (r.mood && (r.want_ids ?? []).length > 0) s.picked++;
      if (r.mood && isMutual(r)) s.mutual++;
      const spend = isSpendRange(r.spend_range) ? SPEND_MIDDLE[r.spend_range] : null;
      if (spend !== null) {
        s.spendRated++;
        s.spendSum += spend;
      }
      s.rebookBase++;
      if (r.rebooked) s.rebooked++;
      if (rebookOpen(r)) s.rebookOpen++;
      s.reports += r.reports;
    }
    return s;
  };
  const group = <K extends string>(by: (r: VisitRow) => K | null) => {
    const m = new Map<K, VisitRow[]>();
    for (const r of scoped) {
      const k = by(r);
      if (k) m.set(k, [...(m.get(k) ?? []), r]);
    }
    return m;
  };

  return {
    cities,
    total: tally(scoped),
    perCity: [...group((r) => r.city)].map(([c, list]) => ({ city: c, ...tally(list) })).sort((a, b) => b.guests - a.guests),
    perVenue: [...group((r) => (r.venue ? `${r.venue}|${r.city}` : null))]
      .map(([k, list]) => ({ venue: k.split("|")[0]!, city: k.split("|")[1]!, ...tally(list) }))
      .sort((a, b) => b.guests - a.guests),
    rows: scoped
      .filter((r) => r.mood || r.reports > 0)
      .map((r) => ({
        bookingId: r.booking_id,
        customerId: r.customer_id,
        eventId: r.event_id,
        name: r.name?.trim() || r.email,
        photoUrl: r.photo_url,
        sundayNumber: r.sunday_number,
        startsAt: new Date(r.starts_at).toISOString(),
        city: r.city,
        venue: r.venue,
        group: r.group_number,
        mood: r.mood,
        venueMood: r.venue_mood,
        venueRating: r.venue_rating,
        spend: isSpendRange(r.spend_range) ? r.spend_range : null,
        wants: r.want_names ?? [],
        liked: (r.liked ?? []).map((k) => LIKED_LABELS.nl[k as LikedReason] ?? k),
        disliked: (r.disliked ?? []).map((k) => DISLIKED_LABELS.nl[k as DislikedReason] ?? k),
        highlight: r.highlight,
        improve: r.improve,
        reply: r.replied_at ? { note: r.reply_note, at: new Date(r.replied_at).toISOString() } : null,
        reported: r.reports > 0,
        reports: (r.report_items ?? []).map((x) => ({
          about: [
            ...(x.about ?? []),
            ...(x.venue ? [r.venue ?? "de bar"] : []),
            ...(x.other ? [x.other_note ? `iemand anders: ${x.other_note}` : "iemand anders"] : []),
          ],
          body: x.body,
          contactOk: x.contact_ok,
          email: r.email,
          createdAt: new Date(x.created_at).toISOString(),
          withdrawnAt: x.withdrawn_at ? new Date(x.withdrawn_at).toISOString() : null,
          id: x.id,
          reply: x.replied_at ? { note: x.reply_note, at: new Date(x.replied_at).toISOString() } : null,
          mail: x.mail ? { subject: x.mail.subject, at: new Date(x.mail.sent_at).toISOString(), text: decodeEntities(x.mail.text).trim(), event: x.mail.event } : null,
        })),
        filledAt: r.filled_done ? new Date(r.filled_done).toISOString() : r.filled_started ? new Date(r.filled_started).toISOString() : null,
        filledPartly: !r.filled_done && Boolean(r.filled_started),
        next: r.next
          ? { startsAt: new Date(r.next.starts_at).toISOString(), city: r.next.city, how: r.next.member ? "member" : r.next.free ? "free" : "ticket", early: r.next.early }
          : null,
      })),
  };
}

/** -100 to +100: share of promoters minus share of detractors; null without answers. */
export function nps(s: Pick<Score, "answered" | "promoters" | "detractors">): number | null {
  return s.answered ? Math.round(((s.promoters - s.detractors) / s.answered) * 100) : null;
}

/** Average bar stars, or null without ratings. */
const SPEND_MIDDLE: Record<SpendRange, number> = { "0-20": 10, "20-40": 30, "40-60": 50, "60-80": 70, "80+": 90 };
export const avgSpend = (s: Pick<Score, "spendRated" | "spendSum">) => (s.spendRated ? s.spendSum / s.spendRated : null);
export const avgStars = (s: Pick<Score, "venueRated" | "venueStars">) => (s.venueRated ? s.venueStars / s.venueRated : null);

/** The few entities a plain-text mail turned into HTML carries. */
function decodeEntities(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}
