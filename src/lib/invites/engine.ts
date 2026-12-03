import { randomBytes } from "node:crypto";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { inviteClicks, inviteRuns, inviteSends, inviteSubscribers } from "@/db/schema";
import { notDeletedBefore } from "@/lib/auth/deleted-accounts";
import { getSiteUrl } from "@/lib/admin-url";
import { amsterdamDistrict, cleanDistricts, isAmsterdam, outsideDistricts } from "@/lib/jouw-tafel/districts";
import { getEmailFrom, getResendClient, withMailMeta } from "@/lib/email/resend";
import {
  CHECKIN_WAIT_DAYS,
  ENGAGE_DAYS,
  INVITE_LEAD_DAYS,
  isTestAddress,
  inviteWhy,
  isInSendWindow,
  type InviteWhy,
  amsterdamParts,
  checkinMail,
  dailyCap,
  engagement,
  fitsBracket,
  inviteMail,
  matchMail,
  nextAllowedAt,
  nextSlot,
  nextSundayAt,
  nudgeMail,
  pausedFor,
  pauseRunning,
  scarcityLine,
  type CityPref,
  type Engagement,
  type InviteLocale,
  type MailEvent,
} from "@/lib/invites/logic";
import { declinedAfter, loadDeclines, nextAfterDecline, type Decline } from "@/lib/invites/declines";
import { getInviteSettings, needsApproval, saveInviteSettings, type InviteSettings } from "@/lib/invites/settings";
import {
  JOUW_TAFEL_SEAT_PRICE_CENTS,
  bracketFromEventName,
  jouwTafelBookingWindow,
  memberBookingOpensAt,
  supportedCity,
} from "@/lib/jouw-tafel/logic";
import { emailKind } from "@/lib/email/email-kind";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { MATCH_MAIL_GAP_MS } from "@/lib/tafelvrienden/logic";
import { loadMutualMatches } from "@/lib/tafelvrienden/server";

const DAY = 24 * 60 * 60 * 1000;

function getAdminBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_ADMIN_URL ?? "https://dashboard.mytable.club").replace(/\/$/, "");
}
const FROM_ADDRESS = "hallo@tafels.mytable.club";
const FROM = `MyTable <${FROM_ADDRESS}>`;
const REPLY_TO = "info@mytable.club";
/** Plans no further ahead than this. */
export const PLAN_DAYS = 7;
/** An invite is not sent for a Sunday closer than this. */
export const MIN_DAYS_BEFORE = 3;
/** No invite in the first this many days after someone first signed up. */
export const NEW_SIGNUP_WAIT_DAYS = 7;
/** A click older than this gets no reminder any more. */
export const NUDGE_UNTIL_DAYS = 14;
/** A reminder that could not go out within this long after 14:00 is dropped (its text says "it's 14:00"). */
const NUDGE_LATE_MS = 2 * 60 * 60 * 1000;

export type InvitePerson = {
  email: string;
  name: string | null;
  locale: InviteLocale;
  signedUpAt: Date;
  /** Cities they follow (waitlist), before their preferences. */
  cities: string[];
  prefs: Record<string, CityPref>;
  token: string;
  member: boolean;
  suppressed: boolean;
  /** Kept from booking for a while after missed Sundays (missed-sundays/). */
  blocked: boolean;
  ageRange: string | null;
  birthDate: Date | null;
  /** Hand-sent invitations (email_log), for the monthly maximum. */
  manualInvites: Date[];
  /** What they look for (latest signup or quiz that says), for the opening line. */
  why: InviteWhy | null;
  /** They said they come on their own. */
  solo: boolean;
  /** No invites about Sundays before this day (YYYY-MM-DD), set in the admin. */
  pausedUntil: string | null;
  /** The parts of Amsterdam they ticked on "Kies je zondag"; empty is all of the city. */
  districts: string[];
};

export type InviteEvent = {
  id: string;
  city: string;
  startsAt: string;
  capacity: number;
  sold: number;
  priceCents: number;
  membersFrom: Date;
  everyoneFrom: Date;
  open: boolean;
  lastSoldOut: boolean;
  bracket: "20-39" | "35+" | null;
  /** Amsterdam with a venue linked: the part of the city it is in. */
  district: string | null;
};

type SendRow = typeof inviteSends.$inferSelect;

/** Match mails wait for an admin's approval until then, whatever the invite mode. */
export const MATCH_APPROVAL_UNTIL = new Date("2026-11-21T23:00:00.000Z");

/** "Bekende gezichten" goes out this long after the booking that triggers it, so a quick cancel takes it back. */
const MATCH_DELAY_MS = 60 * 60 * 1000;

/** No match mail for a Sunday this close. */
const MATCH_MIN_LEAD_MS = 2 * DAY;

/**
 * Mutual likes of `email` with a paid, active booking for this Sunday, and
 * the first names of the ones who ticked "Laat je tafelvrienden weten dat je
 * komt" at booking (the others stay unnamed).
 */
export async function bookedMatches(email: string, eventId: string, mutual: Map<string, Set<string>>): Promise<{ count: number; names: string[] }> {
  const mine = mutual.get(email);
  if (!mine || mine.size === 0) return { count: 0, names: [] };
  const rows = (await getDb().execute(sql`
    select lower(trim(b.email)) as email, bool_or(coalesce(b.tell_friends, false)) as tell,
      max(coalesce(nullif(trim(c.first_name), ''), split_part(trim(b.customer_name), ' ', 1))) as first_name
    from bookings b left join customers c on c.id = b.customer_id
    where b.event_id = ${eventId}::uuid and b.payment_status = 'paid' and b.lifecycle_status = 'active' and b.cancelled_late_at is null
    group by 1`)) as unknown as Array<{ email: string; tell: boolean; first_name: string | null }>;
  const booked = rows.filter((r) => mine.has(r.email));
  return { count: booked.length, names: booked.filter((r) => r.tell && r.first_name?.trim()).map((r) => r.first_name!.trim()) };
}

/**
 * Plans "bekende gezichten" mails: someone booked a Sunday (paid, last two
 * days), and each of their mutual likes who isn't booked there gets one mail
 * about it, once per Sunday. Replaces a planned invite or reminder (the unique
 * index allows one open mail per address); never names anyone.
 */
export async function planMatchInvites(now: Date = new Date()): Promise<{ planned: number }> {
  const settings = await getInviteSettings();
  if (!settings.enabled) return { planned: 0 };
  const db = getDb();
  const recent = (await db.execute(sql`
    select lower(trim(b.email)) as email, b.event_id, b.created_at
    from bookings b join events e on e.id = b.event_id
    where b.payment_status = 'paid' and b.lifecycle_status = 'active'
      and b.created_at > ${new Date(now.getTime() - 2 * DAY).toISOString()}::timestamptz
      and e.experience_type in (${SUNDAY_SOCIAL_TYPE}, ${JOUW_TAFEL_TYPE})
      and e.workflow_status = 'published'
      and e.starts_at > ${new Date(now.getTime() + MATCH_MIN_LEAD_MS).toISOString()}::timestamptz`)) as unknown as Array<{
    email: string;
    event_id: string;
    created_at: Date;
  }>;
  if (recent.length === 0) return { planned: 0 };
  const mutual = await loadMutualMatches();
  if (!recent.some((r) => (mutual.get(r.email)?.size ?? 0) > 0)) return { planned: 0 };

  const [people, events] = await Promise.all([loadPeople(), loadInviteEvents(now)]);
  const byEmail = new Map(people.map((p) => [p.email, p]));
  const eventIds = [...new Set(recent.map((r) => r.event_id))];
  const bookedRows = (await db.execute(sql`
    select distinct lower(trim(email)) as email, event_id from bookings
    where event_id in (${sql.join(eventIds.map((id) => sql`${id}::uuid`), sql`, `)}) and payment_status = 'paid' and lifecycle_status = 'active'`)) as unknown as Array<{
    email: string;
    event_id: string;
  }>;
  const booked = new Set(bookedRows.map((r) => `${r.email}|${r.event_id}`));
  const matchRows = await db
    .select({ email: inviteSends.emailNormalized, eventIds: inviteSends.eventIds })
    .from(inviteSends)
    .where(eq(inviteSends.kind, "match"));
  const already = new Set(matchRows.flatMap((r) => r.eventIds.map((id) => `${r.email}|${id}`)));
  // "Kan niet" for that Sunday: no "bekende gezichten" about it either.
  for (const [email, list] of await loadDeclines()) for (const d of list) already.add(`${email}|${d.eventId}`);

  let planned = 0;
  const details: Array<{ email: string; status: string }> = [];
  for (const r of recent) {
    for (const other of mutual.get(r.email) ?? []) {
      const pair = `${other}|${r.event_id}`;
      if (booked.has(pair) || already.has(pair)) continue;
      const person = byEmail.get(other);
      const event = events.find((e) => e.id === r.event_id);
      if (!person || person.suppressed || !event?.open || !followedCities(person).includes(event.city)) continue;
      if (pausedFor(person.pausedUntil, event.startsAt) || !fitsBracket(event.bracket, person, event.startsAt)) continue;
      already.add(pair);
      const [open] = await db
        .select({ id: inviteSends.id, kind: inviteSends.kind, status: inviteSends.status })
        .from(inviteSends)
        .where(and(eq(inviteSends.emailNormalized, other), inArray(inviteSends.status, ["queued", "approved", "sending"])))
        .limit(1);
      // One mail at a time: an uncertain send or another match mail waits.
      if (open && (open.status === "sending" || open.kind === "match")) continue;
      if (open) {
        await db
          .update(inviteSends)
          .set({ status: "skipped", skipReason: "vervangen door bekende gezichten", handledAt: new Date() })
          .where(and(eq(inviteSends.id, open.id), inArray(inviteSends.status, ["queued", "approved"])));
      }
      const at = new Date(Math.max(now.getTime(), new Date(r.created_at).getTime() + MATCH_DELAY_MS));
      const inserted = await db
        .insert(inviteSends)
        .values({
          code: code(),
          emailNormalized: other,
          kind: "match",
          scheduledFor: at,
          eventIds: [event.id],
          cities: followedCities(person),
          isMember: person.member,
          locale: person.locale,
        })
        .onConflictDoNothing()
        .returning({ id: inviteSends.id });
      if (inserted.length > 0) {
        planned++;
        details.push({ email: other, status: "match" });
      }
    }
  }
  if (planned > 0) await logRun({ kind: "plan", startedAt: now, planned, skipped: 0, details });
  return { planned };
}

function code(): string {
  return randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8);
}

function token(): string {
  return randomBytes(18).toString("base64url");
}

export function followedCities(person: Pick<InvitePerson, "cities" | "prefs">): string[] {
  return person.cities.filter((c) => (person.prefs[c] ?? "all") !== "none");
}

export function manageUrl(person: Pick<InvitePerson, "token" | "locale">): string {
  const site = getSiteUrl().replace(/\/$/, "");
  return `${site}${person.locale === "en" ? "/en" : ""}/uitnodigingen/${person.token}`;
}

function linkUrl(send: Pick<SendRow, "code">, index: number): string {
  return `${getSiteUrl().replace(/\/$/, "")}/r/${send.code}${index}`;
}

/** "Deze zondag kan ik niet" for the Sunday at `index` in the mail. */
function declineUrl(send: Pick<SendRow, "code" | "locale">, index: number): string {
  return `${getSiteUrl().replace(/\/$/, "")}${send.locale === "en" ? "/en" : ""}/niet/${send.code}${index}`;
}

/**
 * Everyone who signed up anywhere, with their cities, preferences and token:
 * the waitlist, paid bookings and "laat het me weten" (the city of their
 * Sunday), quiz guests and accounts (the city they gave). The first signup
 * sets their weekday and time.
 */
export async function loadPeople(options: { dryRun?: boolean } = {}): Promise<InvitePerson[]> {
  const db = getDb();
  const rows = (await db.execute(sql`
    select * from (
      select lower(w.email) as email, w.city, w.locale, w.created_at, w.preferences->>'name' as pname,
        w.preferences->'ageRange'->>0 as age_range, w.preferences->'why' as why,
        coalesce(w.preferences->'company' @> '"solo"'::jsonb, false) as solo
      from waitlist_signups w
      union all
      select lower(b.email), e.city, b.locale, b.created_at, b.customer_name, null, null, false
      from bookings b join events e on e.id = b.event_id where b.payment_status = 'paid'
      union all
      select lower(n.email), e.city, n.locale, n.created_at, null, null, null, false
      from event_notify_signups n join events e on e.id = n.event_id
      union all
      select lower(g.email), g.state->'answers'->>'city', g.locale, g.created_at, null, null, g.state->'answers'->'why',
        coalesce(g.state->'answers'->>'companion' = 'alone', false)
      from jouw_tafel_guests g where g.email is not null
    ) s where email is not null and city is not null
      and ${notDeletedBefore(sql`s.email`, sql`s.created_at`)}
    order by created_at
  `)) as unknown as Array<{
    email: string;
    city: string;
    locale: string | null;
    created_at: string | Date;
    pname: string | null;
    age_range: string | null;
    why: unknown;
    solo: boolean;
  }>;
  const accounts = (await db
    .execute(sql`
      select lower(email) as email,
        coalesce(raw_user_meta_data->>'city', raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'city') as city,
        raw_user_meta_data->>'locale' as locale, created_at, null as pname, null as age_range,
        raw_user_meta_data->'jouw_tafel_quiz'->'answers'->'why' as why,
        coalesce(raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'companion' = 'alone', false) as solo
      from auth.users
      where email is not null
        and coalesce(raw_user_meta_data->>'city', raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'city') is not null
    `)
    .catch(() => [])) as unknown as typeof rows;
  rows.push(...accounts);
  rows.sort((x, y) => new Date(x.created_at).getTime() - new Date(y.created_at).getTime());
  const births = (await db.execute(sql`
    select lower(email) as email, max(birth_date) as d from bookings where birth_date is not null group by 1
    union all
    select lower(email), max((state->'answers'->>'birthDate')::date) from jouw_tafel_guests
      where state->'answers'->>'birthDate' ~ '^\\d{4}-\\d{2}-\\d{2}' group by 1
    union all
    select lower(email), max((raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'birthDate')::date) from auth.users
      where raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'birthDate' ~ '^\\d{4}-\\d{2}-\\d{2}' group by 1
  `).catch(() => [])) as unknown as Array<{ email: string; d: string | Date | null }>;
  // Their account's answers first, then what they filled in as a guest, then
  // the waitlist row; within one source the latest.
  const parts = (await db.execute(sql`
    select * from (
      select lower(email) as email, 1 as source, updated_at as at,
        raw_user_meta_data->'jouw_tafel_quiz'->'answers'->'amsterdamDistricts' as districts
      from auth.users where email is not null and raw_user_meta_data->'jouw_tafel_quiz'->'answers' is not null
      union all
      select lower(email), 2, updated_at, state->'answers'->'amsterdamDistricts' from jouw_tafel_guests where email is not null
      union all
      select lower(email), 3, created_at, preferences->'amsterdamDistricts' from waitlist_signups
        where preferences ? 'amsterdamDistricts'
    ) s order by source, at desc
  `).catch(() => [])) as unknown as Array<{ email: string; districts: unknown }>;
  const partsBy = new Map<string, string[]>();
  for (const row of parts) if (!partsBy.has(row.email)) partsBy.set(row.email, cleanDistricts(row.districts) ?? []);
  const manual = (await db.execute(sql`
    -- Under the address the customer has now: a mail to their old one still counts.
    select coalesce(c.email_normalized, l.email_normalized) as email, l.subject, l.sent_at from email_log l
    left join customers c on c.id = l.customer_id
    where l.sent_at > now() - interval '60 days' and l.subject not like '[%'
  `)) as unknown as Array<{ email: string; subject: string; sent_at: string | Date }>;
  const names = (await db.execute(sql`
    select email_normalized as email, first_name from customers where first_name is not null
  `)) as unknown as Array<{ email: string; first_name: string }>;
  const members = (await db.execute(sql`
    select distinct lower(email) as email from memberships where status <> 'canceled'
  `)) as unknown as Array<{ email: string }>;
  const suppressed = (await db.execute(sql`
    select distinct email_normalized as email from email_log where last_event in ('bounced', 'complained', 'suppressed')
  `)) as unknown as Array<{ email: string }>;
  const blocked = (await db.execute(sql`
    select email_normalized as email from customers where booking_blocked_until > now()
  `)) as unknown as Array<{ email: string }>;
  const subs = await db.select().from(inviteSubscribers).catch(() => [] as Array<typeof inviteSubscribers.$inferSelect>);

  const nameBy = new Map(names.map((n) => [n.email, n.first_name.trim().split(" ")[0] || null]));
  const memberSet = new Set(members.map((m) => m.email));
  const suppressedSet = new Set(suppressed.map((s) => s.email));
  const blockedSet = new Set(blocked.map((b) => b.email));
  const subBy = new Map(subs.map((s) => [s.emailNormalized, s]));
  const birthBy = new Map<string, Date>();
  for (const b of births) if (b.d) birthBy.set(b.email, new Date(b.d));
  const manualBy = new Map<string, Date[]>();
  for (const m of manual) {
    if (emailKind(m.subject) !== "Uitnodiging") continue;
    manualBy.set(m.email, [...(manualBy.get(m.email) ?? []), new Date(m.sent_at)]);
  }

  const people = new Map<string, InvitePerson>();
  for (const r of rows) {
    if (isTestAddress(r.email)) continue;
    const city = supportedCity(r.city);
    if (!city) continue;
    let p = people.get(r.email);
    if (!p) {
      const sub = subBy.get(r.email);
      p = {
        email: r.email,
        name: nameBy.get(r.email) ?? (r.pname?.trim().split(" ")[0] || null),
        locale: r.locale === "en" ? "en" : "nl",
        signedUpAt: new Date(r.created_at),
        cities: [],
        prefs: (sub?.cityPrefs as Record<string, CityPref> | undefined) ?? {},
        token: sub?.token ?? "",
        member: memberSet.has(r.email),
        suppressed: suppressedSet.has(r.email),
        blocked: blockedSet.has(r.email),
        ageRange: null,
        birthDate: birthBy.get(r.email) ?? null,
        manualInvites: manualBy.get(r.email) ?? [],
        why: null,
        solo: false,
        pausedUntil: sub?.pausedUntil ?? null,
        districts: partsBy.get(r.email) ?? [],
      };
      people.set(r.email, p);
    }
    // Rows come oldest first: the latest answer wins.
    const why = inviteWhy(r.why);
    if (why) p.why = why;
    if (r.solo) p.solo = true;
    if (!p.cities.includes(city)) p.cities.push(city);
    p.locale = r.locale === "en" ? "en" : "nl";
    if (r.age_range) p.ageRange = r.age_range;
  }

  // Cities they added themselves on the settings page count as followed.
  for (const p of people.values()) {
    for (const [city, pref] of Object.entries(p.prefs)) {
      const known = supportedCity(city);
      if (known && pref !== "none" && !p.cities.includes(known)) p.cities.push(known);
    }
  }

  // Everyone needs a token for the link to their city settings.
  const missing = [...people.values()].filter((p) => !p.token);
  for (const p of missing) p.token = token();
  if (missing.length > 0 && !options.dryRun) {
    await db
      .insert(inviteSubscribers)
      .values(missing.map((p) => ({ emailNormalized: p.email, token: p.token })))
      .onConflictDoNothing();
  }
  return [...people.values()];
}

/** The Sundays that can be booked or will open, with their seats. */
export async function loadInviteEvents(now: Date = new Date()): Promise<InviteEvent[]> {
  const rows = (await getDb().execute(sql`
    select e.id, e.city, e.starts_at, e.capacity, e.price_cents, e.extras, e.experience_type, e.name_nl,
      (select coalesce(sum(b.seats), 0) from bookings b
        where b.event_id = e.id and b.payment_status = 'paid' and b.lifecycle_status = 'active')::int as sold,
      -- The latest edition before this one in the city that was held, or is
      -- already sold out while still to come: was it full?
      (select p.sold >= p.capacity from (
          select p.starts_at, p.capacity, (select coalesce(sum(b2.seats), 0) from bookings b2
            where b2.event_id = p.id and b2.payment_status = 'paid' and b2.lifecycle_status = 'active') as sold
          from events p where p.city = e.city and p.id <> e.id and p.workflow_status = 'published'
            and p.experience_type in ('jouw-tafel', 'sunday-table') and p.starts_at < e.starts_at
        ) p
        where p.starts_at < now() or p.sold >= p.capacity
        order by p.starts_at desc limit 1) as last_sold_out,
      (select v.address from event_venues ev join venues v on v.id = ev.venue_id
        where ev.event_id = e.id order by ev.position limit 1) as venue_address,
      (select v.area from event_venues ev join venues v on v.id = ev.venue_id
        where ev.event_id = e.id order by ev.position limit 1) as venue_area
    from events e
    where e.workflow_status = 'published' and e.experience_type in ('jouw-tafel', 'sunday-table')
      and e.starts_at > ${new Date(now.getTime() + MIN_DAYS_BEFORE * DAY).toISOString()}::timestamptz
      and e.starts_at < ${new Date(now.getTime() + (INVITE_LEAD_DAYS + PLAN_DAYS + 3) * DAY).toISOString()}::timestamptz
  `)) as unknown as Array<{
    id: string;
    city: string;
    starts_at: string | Date;
    capacity: number;
    price_cents: number;
    extras: Record<string, unknown> | null;
    experience_type: string;
    name_nl: string;
    sold: number;
    last_sold_out: boolean | null;
    venue_address: string | null;
    venue_area: string | null;
  }>;
  return rows.map((r) => {
    const startsAt = new Date(r.starts_at).toISOString();
    const opensAt = typeof r.extras?.bookingOpensAt === "string" ? (r.extras.bookingOpensAt as string) : null;
    const window = jouwTafelBookingWindow(startsAt, opensAt);
    // Held back by an admin ("coming soon" while the window is open).
    const heldBack = Boolean(r.extras?.comingSoon);
    return {
      id: r.id,
      city: supportedCity(r.city) ?? r.city,
      startsAt,
      capacity: r.capacity,
      sold: Number(r.sold),
      // A series table costs what the site charges for it.
      priceCents: r.experience_type === "jouw-tafel" ? JOUW_TAFEL_SEAT_PRICE_CENTS : r.price_cents || JOUW_TAFEL_SEAT_PRICE_CENTS,
      membersFrom: memberBookingOpensAt(startsAt, opensAt),
      everyoneFrom: window.everyoneFrom,
      open: !heldBack && Number(r.sold) < r.capacity,
      lastSoldOut: Boolean(r.last_sold_out),
      bracket: bracketFromEventName(r.name_nl ?? ""),
      district: isAmsterdam(r.city) ? amsterdamDistrict({ address: r.venue_address, area: r.venue_area }) : null,
    };
  });
}

/** From when this person may be invited for this Sunday. */
function inviteFrom(e: InviteEvent, member: boolean): Date {
  const opens = member ? e.membersFrom : e.everyoneFrom;
  return new Date(Math.max(opens.getTime(), Date.parse(e.startsAt) - INVITE_LEAD_DAYS * DAY));
}

type History = {
  sends: SendRow[];
  clicksBySend: Map<string, Array<{ eventId: string | null; at: Date }>>;
  bookings: Map<string, BookingRef[]>;
  /** "Kan niet" per address: those Sundays are never mentioned to them again. */
  declines: Map<string, Decline[]>;
};

/** `at` is when they booked; `attends`: still coming (not cancelled on the
 * table page, not marked as a no-show). */
type BookingRef = { eventId: string; at: Date; startsAt: Date; attends: boolean };

/** After their Sunday Social the next invite comes in the week after it. */
export const AFTER_SUNDAY_DAYS = 7;

/** The Sunday they still have to go to, or null (members don't count: they
 * book ahead and may hear about other Sundays meanwhile). */
export function upcomingSunday(bookings: BookingRef[], now: Date): Date | null {
  const next = bookings.filter((b) => b.attends && b.startsAt.getTime() > now.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return next?.startsAt ?? null;
}

/** Their most recent Sunday Social that took place, or null. */
export function lastSundayAttended(bookings: BookingRef[], now: Date): Date | null {
  const last = bookings.filter((b) => b.attends && b.startsAt.getTime() <= now.getTime()).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0];
  return last?.startsAt ?? null;
}

async function loadHistory(): Promise<History> {
  const db = getDb();
  const sends = await db.select().from(inviteSends).catch(() => [] as SendRow[]);
  const clicks = await db.select().from(inviteClicks).catch(() => [] as Array<typeof inviteClicks.$inferSelect>);
  const declines = await loadDeclines();
  const bookingRows = (await db.execute(sql`
    select lower(b.email) as email, b.event_id, b.created_at, e.starts_at,
           (b.lifecycle_status = 'active' and b.cancelled_late_at is null and b.no_show_at is null) as attends
    from bookings b join events e on e.id = b.event_id
    where b.payment_status = 'paid'
  `)) as unknown as Array<{ email: string; event_id: string; created_at: string | Date; starts_at: string | Date; attends: boolean }>;
  const clicksBySend = new Map<string, Array<{ eventId: string | null; at: Date }>>();
  for (const c of clicks) {
    const list = clicksBySend.get(c.sendId) ?? [];
    list.push({ eventId: c.eventId, at: c.clickedAt });
    clicksBySend.set(c.sendId, list);
  }
  const bookings = new Map<string, BookingRef[]>();
  for (const b of bookingRows) {
    const list = bookings.get(b.email) ?? [];
    list.push({ eventId: b.event_id, at: new Date(b.created_at), startsAt: new Date(b.starts_at), attends: Boolean(b.attends) });
    bookings.set(b.email, list);
  }
  return { sends, clicksBySend, bookings, declines };
}

/** Interest of one person from their sent invites, clicks and bookings. */
export function personEngagement(
  email: string,
  history: Pick<History, "sends" | "clicksBySend"> & {
    bookings: Map<string, Array<{ eventId: string; at: Date }>>;
    declines?: Map<string, Decline[]>;
  },
  now: Date,
): Engagement {
  const declines = history.declines?.get(email) ?? [];
  const sent = history.sends
    .filter((s) => s.emailNormalized === email && s.status === "sent" && s.sentAt)
    .map((s) => {
      const at = s.sentAt!;
      const until = at.getTime() + ENGAGE_DAYS * DAY;
      const clicked = (history.clicksBySend.get(s.id) ?? []).length > 0;
      const booked = (history.bookings.get(email) ?? []).some((b) => b.at.getTime() > at.getTime() && b.at.getTime() <= until);
      // "Kan niet" is an answer too (user's choice, 18 Nov 2026).
      const declined = declinedAfter(declines, { id: s.id, sentAt: at }, ENGAGE_DAYS * DAY);
      return { sentAt: at, kind: s.kind, engaged: clicked || booked || declined };
    });
  return engagement(sent, now);
}

function mailEvent(
  e: InviteEvent,
  send: Pick<SendRow, "code" | "kind" | "locale">,
  index: number,
  locale: InviteLocale,
): MailEvent {
  return {
    ...(send.kind === "invite" || send.kind === "nudge" ? { declineUrl: declineUrl(send, index) } : {}),
    city: e.city,
    startsAt: e.startsAt,
    priceCents: e.priceCents,
    scarcity: scarcityLine({ capacity: e.capacity, sold: e.sold, lastSoldOut: e.lastSoldOut }, locale),
    url: linkUrl(send, index),
  };
}

/**
 * The Sunday a click reminder is about: the clicked one while it has seats,
 * or, once it sold out, the next open one in that city. Booked Sundays and
 * cities they no longer follow do not count.
 */
export function nudgeTarget(
  clickedId: string,
  events: InviteEvent[],
  skip: { booked: Set<string>; cities: string[] },
): { event: InviteEvent; soldOut: InviteEvent | null } | null {
  const clicked = events.find((e) => e.id === clickedId);
  if (!clicked || skip.booked.has(clicked.id) || !skip.cities.includes(clicked.city)) return null;
  if (clicked.open) return { event: clicked, soldOut: null };
  if (clicked.sold < clicked.capacity) return null;
  const next = events
    .filter((e) => e.open && e.city === clicked.city && e.startsAt > clicked.startsAt && !skip.booked.has(e.id))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  return next ? { event: next, soldOut: clicked } : null;
}

/** Subject and text for a planned or due send, with the seats of now.
 * `eventIds` is set when a reminder moved on to the next Sunday. */
export function composeSend(
  send: SendRow,
  person: InvitePerson,
  events: InviteEvent[],
  booked: Set<string> = new Set(),
  /** "Bekende gezichten": how many mutual likes are booked on that Sunday now, and who may be named. */
  matchCount = 0,
  matchNames: string[] = [],
): { subject: string; body: string; eventIds?: string[] } | null {
  const locale: InviteLocale = send.locale === "en" ? "en" : "nl";
  const cities = followedCities(person).length > 0 ? followedCities(person) : person.cities;
  if (send.kind === "match") {
    const event = events.find((e) => e.id === send.eventIds[0]);
    if (!event || !event.open || matchCount < 1) return null;
    return matchMail({ name: person.name, cities, event: mailEvent(event, send, 1, locale), count: matchCount, names: matchNames, manageUrl: manageUrl(person), locale });
  }
  if (send.kind === "checkin") {
    return checkinMail({ name: person.name, cities, stayUrl: linkUrl(send, 0), manageUrl: manageUrl(person), locale });
  }
  if (send.kind === "nudge") {
    const clickedId = send.eventIds[0];
    const target = clickedId ? nudgeTarget(clickedId, events, { booked, cities: followedCities(person) }) : null;
    if (!target) return null;
    const eventIds = target.soldOut ? [target.soldOut.id, target.event.id] : [target.event.id];
    const mail = nudgeMail({
      name: person.name,
      cities,
      event: mailEvent(target.event, send, eventIds.length, locale),
      soldOut: target.soldOut?.startsAt ?? null,
      sentAt: send.scheduledFor,
      manageUrl: manageUrl(person),
      locale,
    });
    return { ...mail, eventIds };
  }
  const list = send.eventIds
    .map((id, i) => ({ e: events.find((x) => x.id === id), i: i + 1 }))
    .filter((x): x is { e: InviteEvent; i: number } => Boolean(x.e && x.e.open));
  if (list.length === 0) return null;
  return inviteMail({
    name: person.name,
    cities,
    events: list.map(({ e, i }) => mailEvent(e, send, i, locale)),
    member: person.member,
    manageUrl: manageUrl(person),
    locale,
    why: person.why,
    solo: person.solo,
  });
}

/**
 * Plans each person's next mail (at most one waiting per person), within
 * the coming PLAN_DAYS: an invite on their own weekday and time, a
 * reminder on the Sunday after a click without a booking (14:00), or the
 * "still interested?" mail.
 */
export async function planInvites(
  now: Date = new Date(),
  options: { dryRun?: boolean } = {},
): Promise<{ planned: number; expired: number; preview?: Array<typeof inviteSends.$inferInsert> }> {
  const settings = await getInviteSettings();
  if (!settings.enabled && !options.dryRun) return { planned: 0, expired: 0 };
  const db = getDb();

  // Not approved in time: dropped, the next round plans again.
  const expired = options.dryRun
    ? []
    : await db
        .update(inviteSends)
        .set({ status: "skipped", skipReason: "niet goedgekeurd", handledAt: new Date() })
        .where(and(eq(inviteSends.status, "queued"), lte(inviteSends.scheduledFor, new Date(now.getTime() - 20 * 60 * 60 * 1000))))
        .returning({ id: inviteSends.id });

  const [people, events, history] = await Promise.all([loadPeople(options), loadInviteEvents(now), loadHistory()]);
  const horizon = now.getTime() + PLAN_DAYS * DAY;
  const values: Array<typeof inviteSends.$inferInsert> = [];

  for (const person of people) {
    if (person.suppressed || person.blocked) continue;
    const cities = followedCities(person);
    if (cities.length === 0) continue;
    const mine = history.sends.filter((s) => s.emailNormalized === person.email);
    // An uncertain mail may have gone out: nothing new until an admin settles it.
    if (mine.some((s) => s.status === "queued" || s.status === "approved" || s.status === "sending")) continue;
    const myBookings = history.bookings.get(person.email) ?? [];
    // A Sunday still to come: nothing new until after it (the feedback mail
    // that evening offers the next one). Not for members.
    if (!person.member && upcomingSunday(myBookings, now)) continue;

    const booked = new Set(myBookings.map((b) => b.eventId));
    const myDeclines = history.declines.get(person.email) ?? [];
    const declined = new Set(myDeclines.map((d) => d.eventId));
    const invitedBefore = new Set(mine.filter((s) => s.status === "sent" && s.kind === "invite").flatMap((s) => s.eventIds));
    const base = {
      emailNormalized: person.email,
      cities,
      isMember: person.member,
      locale: person.locale,
    };

    // Clicked a Sunday in an invite and did not book it: one reminder, on the
    // first Sunday at 14:00 a day after the click and three days after any mail.
    // Reminders turned off by hand (22 Oct 2026, "herinnering uit") do not count.
    const reminded = new Set(mine.filter((s) => s.kind === "nudge" && s.skipReason !== "herinnering uit").map((s) => s.eventIds[0]));
    const lastMail = Math.max(0, ...mine.filter((s) => s.sentAt).map((s) => s.sentAt!.getTime()), ...person.manualInvites.map((d) => d.getTime()));
    const click = mine
      .filter((s) => s.status === "sent" && s.kind === "invite")
      .flatMap((s) => history.clicksBySend.get(s.id) ?? [])
      .filter((c) => c.eventId && !booked.has(c.eventId) && !declined.has(c.eventId) && !reminded.has(c.eventId))
      .filter((c) => now.getTime() - c.at.getTime() < NUDGE_UNTIL_DAYS * DAY)
      .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
    const clickedEvent = click?.eventId ? events.find((e) => e.id === click.eventId) : undefined;
    if (click && clickedEvent && cities.includes(clickedEvent.city) && !pausedFor(person.pausedUntil, clickedEvent.startsAt)) {
      const at = nextSundayAt(new Date(Math.max(now.getTime(), click.at.getTime() + DAY, lastMail + 3 * DAY)));
      const farEnough = !clickedEvent.open || (at && Date.parse(clickedEvent.startsAt) - at.getTime() >= MIN_DAYS_BEFORE * DAY);
      if (at && at.getTime() <= horizon && farEnough) {
        values.push({ ...base, code: code(), kind: "nudge", scheduledFor: at, eventIds: [clickedEvent.id] });
        continue;
      }
    }

    const interest = personEngagement(person.email, history, now);
    if (interest.status === "stopped") continue;
    const sentDates = [
      ...mine.filter((s) => s.status === "sent" && s.kind !== "nudge" && s.sentAt).map((s) => s.sentAt!),
      ...person.manualInvites,
    ];
    const lastCheckin = mine.filter((s) => s.kind === "checkin" && s.status === "sent").map((s) => s.sentAt!).sort((a, b) => b.getTime() - a.getTime())[0];

    if (interest.status === "checkin" && !lastCheckin) {
      // Not while their pause runs: the invites after it ask the same.
      if (pauseRunning(person.pausedUntil, now)) continue;
      const at = nextSlot(now, person.signedUpAt, `${person.email}:c`);
      if (at.getTime() <= horizon) values.push({ ...base, code: code(), kind: "checkin", scheduledFor: at, eventIds: [] });
      continue;
    }
    if (interest.status === "checkin" && lastCheckin && now.getTime() - lastCheckin.getTime() < CHECKIN_WAIT_DAYS * DAY) continue;

    const slowed = interest.status === "slow" || cities.every((c) => person.prefs[c] === "less");
    // Just went to a Sunday Social (no invite since): the next one in the week
    // after it, on their own weekday, whatever the monthly rhythm says.
    const lastSunday = lastSundayAttended(myBookings, now);
    const afterSunday =
      lastSunday && now.getTime() - lastSunday.getTime() < 2 * AFTER_SUNDAY_DAYS * DAY && sentDates.every((d) => d.getTime() < lastSunday.getTime())
        ? lastSunday
        : null;
    const rhythm = afterSunday ? new Date(afterSunday.getTime() + DAY) : nextAllowedAt(sentDates, cities.length, slowed);
    // A "kan niet" since their last mail: the next Sunday may come after two weeks.
    const lastSent = Math.max(0, ...sentDates.map((d) => d.getTime()));
    const afterDecline = nextAfterDecline(myDeclines.filter((d) => d.at.getTime() > lastSent));
    const allowed = rhythm && afterDecline && afterDecline.getTime() < rhythm.getTime() ? afterDecline : rhythm;
    const candidates = events.filter(
      (e) =>
        e.open &&
        cities.includes(e.city) &&
        !booked.has(e.id) &&
        !declined.has(e.id) &&
        !pausedFor(person.pausedUntil, e.startsAt) &&
        // A venue in a part of Amsterdam they left out: they see it on the site.
        !outsideDistricts(e, person.districts) &&
        // After their Sunday a date they heard about before may come again.
        (Boolean(afterSunday) || !invitedBefore.has(e.id)) &&
        fitsBracket(e.bracket, person, e.startsAt),
    );
    if (candidates.length === 0) continue;
    const earliest = Math.min(...candidates.map((e) => inviteFrom(e, person.member).getTime()));
    const settled = person.signedUpAt.getTime() + NEW_SIGNUP_WAIT_DAYS * DAY;
    const at = nextSlot(new Date(Math.max(now.getTime(), allowed?.getTime() ?? 0, earliest, settled)), person.signedUpAt, person.email);
    if (at.getTime() > horizon) continue;
    const included = candidates
      .filter((e) => inviteFrom(e, person.member).getTime() <= at.getTime())
      .filter((e) => Date.parse(e.startsAt) - at.getTime() >= MIN_DAYS_BEFORE * DAY)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    if (included.length === 0) continue;
    values.push({ ...base, code: code(), kind: "invite", scheduledFor: at, eventIds: included.map((e) => e.id) });
  }

  if (values.length > 0) {
    const byEmail = new Map(people.map((p) => [p.email, p]));
    for (const v of values) {
      const composed = composeSend(v as SendRow, byEmail.get(v.emailNormalized)!, events);
      v.subject = composed?.subject ?? null;
      v.body = composed?.body ?? null;
    }
    if (options.dryRun) return { planned: values.length, expired: 0, preview: values };
    // The unique index allows one open mail per address: a second planning
    // round at the same moment cannot add another.
    const inserted = await db.insert(inviteSends).values(values).onConflictDoNothing().returning({ email: inviteSends.emailNormalized });
    const kept = new Set(inserted.map((r) => r.email));
    values.splice(0, values.length, ...values.filter((v) => kept.has(v.emailNormalized)));
  }
  if (!options.dryRun && (values.length > 0 || expired.length > 0)) {
    await logRun({
      kind: "plan",
      startedAt: now,
      planned: values.length,
      skipped: expired.length,
      details: values.map((v) => ({ email: v.emailNormalized, status: v.kind as string })),
    });
  }
  return { planned: values.length, expired: expired.length };
}

/** Amsterdam calendar day of a moment. */
function dayOf(date: Date): string {
  return amsterdamParts(date).day;
}

export type SendRoundResult = {
  sent: number;
  skipped: number;
  failed: number;
  details: Array<{ email: string; status: string; reason?: string; subject?: string }>;
};

/** Writes one round to invite_runs (only rounds that did something). */
async function logRun(run: typeof inviteRuns.$inferInsert): Promise<void> {
  await getDb()
    .insert(inviteRuns)
    .values(run)
    .catch((error: unknown) => console.error("[invites] could not log run", error));
}

/** A failed send pauses everything and tells the team, once. */
async function pauseAfterFailure(reason: string): Promise<void> {
  const settings = await getInviteSettings();
  if (settings.paused) return;
  await saveInviteSettings({ paused: true, pausedReason: reason });
  const resend = getResendClient();
  if (!resend) return;
  const admin = getAdminBaseUrl();
  await resend.emails
    .send({
      from: getEmailFrom(),
      to: REPLY_TO,
      subject: "Uitnodigingen gepauzeerd: versturen mislukte",
      text: [
        "Het versturen van een uitnodiging mislukte, daarom zijn alle uitnodigingen gepauzeerd.",
        "",
        `Fout: ${reason}`,
        "",
        `Bekijk het en hervat in het dashboard: ${admin}/invites`,
      ].join("\n"),
    })
    .catch(() => undefined);
}

/**
 * Sends what is due, one mail at a time, never more than today's maximum.
 * In manual mode only approved mails go out. Each mail is claimed
 * first (status "sending", only from queued/approved), so two rounds can
 * never send it twice. Seats and bookings are checked again right before
 * sending. A failure pauses everything and mails the team. With dryRun
 * nothing is claimed or sent: the result says what would go out.
 */
export async function sendDueInvites(now: Date = new Date(), options: { dryRun?: boolean } = {}): Promise<SendRoundResult> {
  // Real mails only from production; locally and on previews it is always a dry run.
  const dryRun = Boolean(options.dryRun) || process.env.VERCEL_ENV !== "production";
  const empty: SendRoundResult = { sent: 0, skipped: 0, failed: 0, details: [] };
  const settings = await getInviteSettings();
  if (dryRun) return sendRound(now, settings, true);
  if (!settings.enabled || settings.paused) return empty;
  // One sending round at a time.
  if (!(await takeSendLock())) return empty;
  try {
    await settleUncertain(now);
    return await sendRound(now, settings, false);
  } finally {
    await releaseSendLock();
  }
}

const LOCK_KEY = "invites_send_lock";
const ROUND_MS = 60 * 1000;
const RECENT_MS = 3 * DAY;

/** A lease in site_settings: taken when free or older than two minutes. */
async function takeSendLock(): Promise<boolean> {
  const rows = (await getDb().execute(sql`
    insert into site_settings (key, value, updated_at) values (${LOCK_KEY}, '{}'::jsonb, now())
    on conflict (key) do update set updated_at = now()
    where site_settings.updated_at < now() - interval '2 minutes'
    returning key
  `)) as unknown as Array<{ key: string }>;
  return rows.length > 0;
}

async function releaseSendLock(): Promise<void> {
  await getDb()
    .execute(sql`update site_settings set updated_at = now() - interval '1 day' where key = ${LOCK_KEY}`)
    .catch(() => undefined);
}

/**
 * Uncertain mails (still "sending" after five minutes): when email_log shows
 * our mail to that address right after the claim, it went out. Only ever
 * settled as sent; anything else waits for an admin.
 */
async function settleUncertain(now: Date): Promise<void> {
  const db = getDb();
  const stuck = await db
    .select({ id: inviteSends.id, email: inviteSends.emailNormalized, claimedAt: inviteSends.claimedAt })
    .from(inviteSends)
    .where(and(eq(inviteSends.status, "sending"), lte(inviteSends.claimedAt, new Date(now.getTime() - 5 * 60 * 1000))));
  for (const row of stuck) {
    if (!row.claimedAt) continue;
    const [found] = (await db.execute(sql`
      select resend_id, sent_at from email_log
      where email_normalized = ${row.email}
        and from_email like ${`%${FROM_ADDRESS}%`}
        and sent_at between ${new Date(row.claimedAt.getTime() - 60 * 1000).toISOString()}::timestamptz and ${new Date(row.claimedAt.getTime() + 10 * 60 * 1000).toISOString()}::timestamptz
      order by sent_at limit 1
    `)) as unknown as Array<{ resend_id: string | null; sent_at: string | Date }>;
    if (!found) continue;
    await db
      .update(inviteSends)
      .set({ status: "sent", sentAt: new Date(found.sent_at), handledAt: new Date(found.sent_at), resendId: found.resend_id })
      .where(and(eq(inviteSends.id, row.id), eq(inviteSends.status, "sending")));
  }
}

/** Did this address get an invite in the last three days (ours or by hand)? */
async function mailedRecently(email: string, exceptId: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - RECENT_MS);
  const db = getDb();
  const ours = await db
    .select({ id: inviteSends.id })
    .from(inviteSends)
    .where(
      and(
        eq(inviteSends.emailNormalized, email),
        sql`${inviteSends.id} <> ${exceptId}`,
        sql`((${inviteSends.status} = 'sent' and ${inviteSends.sentAt} > ${since.toISOString()}::timestamptz) or (${inviteSends.status} = 'sending' and ${inviteSends.claimedAt} > ${since.toISOString()}::timestamptz))`,
      ),
    )
    .limit(1);
  if (ours.length > 0) return true;
  const logged = (await db.execute(sql`
    select subject, from_email from email_log
    where (email_normalized = ${email} or customer_id = (select id from customers where email_normalized = ${email}))
      and sent_at > ${since.toISOString()}::timestamptz
  `)) as unknown as Array<{ subject: string; from_email: string | null }>;
  return logged.some((m) => emailKind(m.subject) === "Uitnodiging" || (m.from_email ?? "").includes(FROM_ADDRESS));
}

/** A "bekende gezichten" mail went to them in the last MATCH_MAIL_GAP_MS. Other mails don't count. */
async function matchMailedRecently(email: string, exceptId: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - MATCH_MAIL_GAP_MS).toISOString();
  const rows = await getDb()
    .select({ id: inviteSends.id })
    .from(inviteSends)
    .where(
      and(
        eq(inviteSends.emailNormalized, email),
        eq(inviteSends.kind, "match"),
        sql`${inviteSends.id} <> ${exceptId}`,
        sql`((${inviteSends.status} = 'sent' and ${inviteSends.sentAt} > ${since}::timestamptz) or (${inviteSends.status} = 'sending' and ${inviteSends.claimedAt} > ${since}::timestamptz))`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function sendRound(now: Date, settings: InviteSettings, dryRun: boolean): Promise<SendRoundResult> {
  const options = { dryRun };
  const empty: SendRoundResult = { sent: 0, skipped: 0, failed: 0, details: [] };
  // Only between 08:00 and 21:30: a mail approved late waits for the morning.
  if (!isInSendWindow(now)) return empty;
  const startedMs = Date.now();
  const db = getDb();
  const approval = needsApproval(settings);
  const cap = dailyCap(settings, now);
  // A dry run shows what would go out once approved.
  const allowed: Array<"queued" | "approved"> = approval && !options.dryRun ? ["approved"] : ["queued", "approved"];

  // Runs every minute: usually nothing is due, so that is checked first.
  const dueAll = await db
    .select()
    .from(inviteSends)
    .where(and(inArray(inviteSends.status, allowed), lte(inviteSends.scheduledFor, now)))
    .orderBy(inviteSends.scheduledFor)
    .limit(cap);
  // Match mails need an approval of their own for the first two weeks.
  const dueReady = dueAll.filter((s) => s.kind !== "match" || s.status === "approved" || now.getTime() >= MATCH_APPROVAL_UNTIL.getTime());
  if (dueReady.length === 0) return empty;

  const today = dayOf(now);
  // Uncertain mails count as sent.
  const sentToday = (
    await db
      .select({ sentAt: inviteSends.sentAt, claimedAt: inviteSends.claimedAt })
      .from(inviteSends)
      .where(
        and(
          inArray(inviteSends.status, ["sent", "sending"]),
          sql`coalesce(${inviteSends.sentAt}, ${inviteSends.claimedAt}) >= ${new Date(now.getTime() - DAY).toISOString()}::timestamptz`,
        ),
      )
  ).filter((s) => {
    const at = s.sentAt ?? s.claimedAt;
    return at && dayOf(at) === today;
  }).length;
  if (sentToday >= cap) return empty;
  const due = dueReady.slice(0, cap - sentToday);

  const [people, events, history] = await Promise.all([loadPeople({ dryRun: options.dryRun }), loadInviteEvents(now), loadHistory()]);
  const byEmail = new Map(people.map((p) => [p.email, p]));
  const resend = getResendClient();
  const result: SendRoundResult = { sent: 0, skipped: 0, failed: 0, details: [] };
  const mutual = due.some((s) => s.kind === "match") ? await loadMutualMatches() : new Map<string, Set<string>>();

  for (const send of due) {
    if (!options.dryRun) {
      // The lock lease is two minutes: a long round stops, the next one goes on.
      if (Date.now() - startedMs > ROUND_MS) break;
      const claimed = await db
        .update(inviteSends)
        .set({ status: "sending", claimedAt: new Date() })
        .where(and(eq(inviteSends.id, send.id), inArray(inviteSends.status, allowed)))
        .returning({ id: inviteSends.id });
      if (claimed.length === 0) continue;
    }
    const person = byEmail.get(send.emailNormalized);
    const sendBookings = history.bookings.get(send.emailNormalized) ?? [];
    // Booked or "kan niet": that Sunday is left out of the mail.
    const booked = new Set([
      ...sendBookings.map((b) => b.eventId),
      ...(history.declines.get(send.emailNormalized) ?? []).map((d) => d.eventId),
    ]);
    const stillFollowed = person ? followedCities(person) : [];
    const skip = async (reason: string) => {
      if (!options.dryRun) {
        await db
          .update(inviteSends)
          .set({ status: "skipped", skipReason: reason, handledAt: new Date() })
          .where(and(eq(inviteSends.id, send.id), eq(inviteSends.status, "sending")));
      }
      result.skipped++;
      result.details.push({ email: send.emailNormalized, status: "skipped", reason });
    };
    if (!person || person.suppressed) {
      await skip(!person ? "niet meer op de lijst" : "bounce of spam");
      continue;
    }
    if (person.blocked) {
      await skip("mag even niet boeken");
      continue;
    }
    if (send.kind !== "match" && !person.member && upcomingSunday(sendBookings, now)) {
      await skip("eerst hun geboekte zondag");
      continue;
    }
    if (send.kind === "match" ? await matchMailedRecently(send.emailNormalized, send.id, now) : await mailedRecently(send.emailNormalized, send.id, now)) {
      await skip(send.kind === "match" ? "al bekende gezichten gemaild in de laatste 3 dagen" : "al gemaild in de laatste 3 dagen");
      continue;
    }
    if (stillFollowed.length === 0) {
      await skip("volgt geen steden meer");
      continue;
    }
    if (send.kind === "nudge" && now.getTime() - send.scheduledFor.getTime() > NUDGE_LATE_MS) {
      await skip("herinnering te laat");
      continue;
    }
    if (send.kind === "checkin" && pauseRunning(person.pausedUntil, now)) {
      await skip("pauze");
      continue;
    }
    const valid = send.eventIds.filter(
      (id) =>
        !booked.has(id) &&
        events.some((e) => e.id === id && e.open && stillFollowed.includes(e.city) && !pausedFor(person.pausedUntil, e.startsAt)),
    );
    if ((send.kind === "invite" || send.kind === "match") && valid.length === 0) {
      await skip("geboekt, kan niet, vol of te dichtbij");
      continue;
    }
    const matches = send.kind === "match" ? await bookedMatches(send.emailNormalized, send.eventIds[0]!, mutual) : { count: 0, names: [] };
    const matchCount = matches.count;
    if (send.kind === "match" && matchCount === 0) {
      await skip("bekende gezichten niet meer geboekt");
      continue;
    }
    const current = send.kind === "invite" ? { ...send, eventIds: send.eventIds.map((id) => (valid.includes(id) ? id : "")) } : send;
    const composed = composeSend(current, person, events, booked, matchCount, matches.names);
    if (send.kind === "nudge" && !composed) {
      await skip("geboekt, vol of te dichtbij");
      continue;
    }
    const nudgeAbout = send.kind === "nudge" && composed?.eventIds ? events.find((e) => e.id === composed.eventIds!.at(-1)) : undefined;
    if (nudgeAbout && pausedFor(person.pausedUntil, nudgeAbout.startsAt)) {
      await skip("pauze");
      continue;
    }
    if (!composed || !resend) {
      await skip(!resend ? "mail niet ingesteld" : "niets te sturen");
      continue;
    }
    if (options.dryRun) {
      result.sent++;
      result.details.push({ email: person.email, status: "would_send", subject: composed.subject });
      continue;
    }
    const unsubscribe = `${getSiteUrl().replace(/\/$/, "")}/api/invites/unsubscribe?t=${person.token}`;
    let error: string | null = null;
    let uncertain: string | null = null;
    let resendId: string | null = null;
    try {
      const sentMail = await resend.emails.send(
        withMailMeta(
          {
            from: FROM,
            replyTo: REPLY_TO,
            to: person.email,
            subject: composed.subject,
            text: composed.body,
            headers: {
              "List-Unsubscribe": `<${unsubscribe}>, <mailto:${REPLY_TO}?subject=Afmelden%20uitnodigingen>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          },
          {
            template: send.kind === "match" ? "Bekende gezichten" : send.kind === "checkin" ? "Nog uitnodigingen?" : "Uitnodiging",
            vars: { soort: send.kind, taal: send.locale, steden: send.cities.join(", ") || null, zondagen: (composed.eventIds ?? send.eventIds).filter(Boolean).length },
          },
        ),
        // Resend sends one mail per key, however often it is asked.
        { idempotencyKey: `invite-${send.id}` },
      );
      // Resend answered with an error: certainly not sent.
      if (sentMail.error) error = sentMail.error.message;
      resendId = sentMail.data?.id ?? null;
    } catch (e) {
      // No answer: it may have gone out.
      uncertain = e instanceof Error ? e.message : String(e);
    }
    if (error) {
      await db.update(inviteSends).set({ status: "failed", skipReason: error, handledAt: new Date() }).where(eq(inviteSends.id, send.id));
      result.failed++;
      result.details.push({ email: person.email, status: "failed", reason: error });
      await pauseAfterFailure(error);
      break;
    }
    if (uncertain) {
      // Stays "sending": never retried, settled by email_log or an admin.
      await db.update(inviteSends).set({ skipReason: uncertain }).where(eq(inviteSends.id, send.id)).catch(() => undefined);
      result.failed++;
      result.details.push({ email: person.email, status: "uncertain", reason: uncertain });
      await pauseAfterFailure(`onzeker of verstuurd: ${uncertain}`);
      break;
    }
    const saved = await db
      .update(inviteSends)
      .set({ status: "sent", sentAt: new Date(), handledAt: new Date(), subject: composed.subject, body: composed.body, resendId, ...(composed.eventIds ? { eventIds: composed.eventIds } : {}) })
      .where(eq(inviteSends.id, send.id))
      .then(() => true)
      .catch(() => false);
    if (!saved) {
      // Sent, but not written down: stays "sending", so it counts as sent.
      result.sent++;
      result.details.push({ email: person.email, status: "uncertain", reason: "verstuurd, opslaan mislukt" });
      await pauseAfterFailure("verstuurd, maar opslaan mislukte");
      break;
    }
    result.sent++;
    result.details.push({ email: person.email, status: "sent", subject: composed.subject });
  }

  if (result.details.length > 0) {
    await logRun({
      kind: "send",
      dryRun: Boolean(options.dryRun),
      startedAt: now,
      sent: result.sent,
      skipped: result.skipped,
      failed: result.failed,
      error: result.details.find((d) => d.status === "failed" || d.status === "uncertain")?.reason ?? null,
      details: result.details.map(({ email, status, reason }) => ({ email, status, ...(reason ? { reason } : {}) })),
    });
  }
  return result;
}
