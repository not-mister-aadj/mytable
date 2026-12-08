import { SignJWT, jwtVerify } from "jose";
import { and, asc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { bookingFeedback, bookings, eventGroups, eventVenues, events, inviteSubscribers, venues } from "@/db/schema";
import { jouwTafelLogInPath, jouwTafelSettingsPath, type Locale } from "@/i18n/config";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { getRunningMembershipByEmail, membershipSnapshot } from "@/lib/membership/data";
import { isActiveMember } from "@/lib/membership/logic";
import { sundaySocialDatePath } from "@/lib/sunday-social-cities";
import { citiesForEmail } from "@/lib/invites/cities";
import { getTokenSecrets } from "@/lib/sunday-table-intro";
import { tablePageAfterPath } from "@/lib/table-page";
import { getProfilePhotos, setProfilePhoto } from "@/lib/profile-photo";
import { seatUrgency } from "@/lib/event-display";
import { loadBookedMatchCounts } from "@/lib/tafelvrienden/server";
import { normalizeEmail } from "@/lib/customers/normalize";
import { DISLIKED_REASONS, LIKED_REASONS, onlyKnown, type DislikedReason, type LikedReason, isSpendRange, type SpendRange } from "@/lib/feedback-reasons";
import { bookingBlockedUntil } from "@/lib/missed-sundays/server";
import { orderOthers, orderTablemates, tipsFor, type OtherGuest } from "@/lib/feedback-others";

/**
 * "Hoe was je middag?": the page behind the 20:00 mail on the Sunday itself,
 * one signed link per booking. Four faces first; what follows depends on
 * them ("what made it good" for a good afternoon, "what can be better" for
 * anything short of great), each as reasons to tap plus an open field.
 */

const TOKEN_PURPOSE = "feedback";
const SITE = "https://www.mytable.club";

export const MOODS = ["great", "good", "meh", "bad"] as const;
export type Mood = (typeof MOODS)[number];
export const isMood = (v: unknown): v is Mood => MOODS.includes(v as Mood);

export async function signFeedbackToken(bookingId: string): Promise<string> {
  return new SignJWT({ bookingId, purpose: TOKEN_PURPOSE })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${60 * 24 * 60 * 60}s`)
    .sign(getTokenSecrets()[0]!);
}

export async function verifyFeedbackToken(token: string): Promise<string | null> {
  for (const secret of getTokenSecrets()) {
    try {
      const { payload } = await jwtVerify(token, secret);
      if (payload.purpose !== TOKEN_PURPOSE) return null;
      return typeof payload.bookingId === "string" ? payload.bookingId : null;
    } catch {
      // Not this key: try the next one.
    }
  }
  return null;
}

export async function feedbackUrl(bookingId: string, locale: "nl" | "en", base = SITE): Promise<string> {
  const token = await signFeedbackToken(bookingId);
  return `${base.replace(/\/$/, "")}${locale === "en" ? "/en" : ""}/hoe-was-het/${token}`;
}

export type FeedbackState = {
  mood: Mood | null;
  /** "En {bar} zelf?": 1 to 5 stars. */
  venueRating: number | null;
  /** "Wat gaf je ongeveer uit?": a range per person, without the ticket. */
  spend: SpendRange | null;
  /** Reasons tapped for "wat maakte het zo leuk", plus their own words. */
  liked: LikedReason[];
  highlight: string;
  /** Reasons tapped for "wat kan beter", plus their own words. */
  disliked: DislikedReason[];
  improve: string;
  contactOk: boolean;
  wantToSee: string[];
  /** Tablemates who weren't there, as they saw it. */
  missing: string[];
  /** Reached the last screen (read-only here; set by completeFeedback). */
  completed: boolean;
};

export type FeedbackPage = {
  bookingId: string;
  locale: "nl" | "en";
  firstName: string;
  /** Their own profile photo: without one they can add it where they pick who to see again. */
  photoUrl: string | null;
  city: string;
  /** "Zondag 15 november" / "Sunday 15 November". */
  dateLabel: string;
  venueName: string | null;
  member: boolean;
  /** First names at their table (not themselves), for "wie wil je vaker zien". */
  /** photoUrl: their profile photo, so they are easy to recognise when picking who to see again. */
  tablemates: { bookingId: string; firstName: string; photoUrl: string | null }[];
  /** Guests at the other tables in the same bar, tips first (feedback-others.ts). */
  otherTables: OtherGuest[];
  /** The next bookable Sunday Social in this city, or else in another city they follow. */
  next: {
    eventId: string;
    city: string;
    label: string;
    shortLabel: string;
    seatsLeft: number;
    /** The seat chip as on "Kies je zondag" (seatUrgency), or null when there is nothing urgent to say. */
    seatLabel: string | null;
    lastSeat: boolean;
    /** How many of their mutual likes already have a seat there. Never who. */
    known: number;
    path: string;
  } | null;
  /** "De volgende is op ons" after Matig or Niet leuk: the dates they can
   * book for free on the page, or the one they already booked. Null when
   * it doesn't apply (no-show, used before). */
  freeSeat: { options: FreeSeatOption[]; booked: string | null } | null;
  /** Where "no next Sunday" points. */
  cityPath: string;
  /** "Alleen lid worden": log in, then "Word lid" in the settings. */
  joinPath: string;
  saved: FeedbackState;
};

export type FreeSeatOption = { eventId: string; label: string; seatsLeft: number };

/** admin_notes on a free seat booked from the feedback page; also how we
 * know someone used it (once per person). */
export const FREE_SEAT_NOTE = "Op ons (feedback)";
const FREE_SEAT_OPTIONS = 3;

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] ?? "";

function emptyState(): FeedbackState {
  return { mood: null, venueRating: null, spend: null, liked: [], highlight: "", disliked: [], improve: "", contactOk: false, wantToSee: [], missing: [], completed: false };
}

export async function loadFeedbackPage(bookingId: string, now = Date.now()): Promise<FeedbackPage | null> {
  const db = getDb();
  const [row] = await db
    .select({ booking: bookings, event: events })
    .from(bookings)
    .innerJoin(events, eq(events.id, bookings.eventId))
    .where(and(eq(bookings.id, bookingId), eq(bookings.paymentStatus, "paid")))
    .limit(1);
  if (!row) return null;
  const { booking, event } = row;
  const locale = booking.locale === "en" ? "en" : "nl";

  const group = booking.groupId
    ? (await db.select().from(eventGroups).where(eq(eventGroups.id, booking.groupId)).limit(1))[0]
    : undefined;
  const [venue] = group
    ? await db.select({ name: venues.name }).from(venues).where(eq(venues.id, group.venueId)).limit(1)
    : await db
        .select({ name: venues.name })
        .from(eventVenues)
        .innerJoin(venues, eq(venues.id, eventVenues.venueId))
        .where(eq(eventVenues.eventId, event.id))
        .orderBy(asc(eventVenues.position))
        .limit(1);

  const mates = group
    ? await db
        .select({ id: bookings.id, name: bookings.customerName, email: bookings.email })
        .from(bookings)
        .where(
          and(
            eq(bookings.groupId, group.id),
            eq(bookings.paymentStatus, "paid"),
            eq(bookings.lifecycleStatus, "active"),
            isNull(bookings.cancelledLateAt),
            isNull(bookings.noShowAt),
          ),
        )
        .orderBy(asc(bookings.createdAt))
    : [];
  const photos = await getProfilePhotos([booking.email, ...mates.map((m) => m.email)]).catch(() => new Map<string, string>());

  // The other tables in the same bar, with their photos (guests of the same afternoon).
  const tips = tipsFor(event.extras, booking.id);
  const others = group
    ? await db
        .select({ id: bookings.id, name: bookings.customerName, email: bookings.email, table: eventGroups.number })
        .from(bookings)
        .innerJoin(eventGroups, eq(eventGroups.id, bookings.groupId))
        .where(
          and(
            eq(eventGroups.eventId, event.id),
            eq(eventGroups.venueId, group.venueId),
            ne(bookings.groupId, group.id),
            eq(bookings.paymentStatus, "paid"),
            eq(bookings.lifecycleStatus, "active"),
            isNull(bookings.cancelledLateAt),
            isNull(bookings.noShowAt),
          ),
        )
    : [];
  const otherPhotos = await getProfilePhotos(others.map((o) => o.email)).catch(() => new Map<string, string>());

  const membership = await getRunningMembershipByEmail(booking.email).catch(() => null);
  // "Sunday Social · 35+": the next one never has another age group.
  const bracket = (name: string) => /·\s*(\d{2}\s*[-+]\s*\d{0,2}\+?)\s*$/.exec(name)?.[1]?.replace(/\s/g, "") ?? null;
  const ownBracket = bracket(event.nameNl);
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(d);
  const openIn = async (cities: string[]) => {
    const candidates = await db
      .select()
      .from(events)
      .where(
        and(
          inArray(sql`lower(${events.city})`, cities.map((c) => c.toLowerCase())),
          inArray(events.experienceType, [JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE]),
          eq(events.workflowStatus, "published"),
          gt(events.startsAt, new Date(now)),
          sql`${events.spotsSold} < ${events.capacity}`,
        ),
      )
      .orderBy(asc(events.startsAt))
      .limit(8 * cities.length);
    // A date with another age group is skipped as a whole: its page shows that one.
    const key = (e: { city: string; startsAt: Date }) => `${e.city.toLowerCase()} ${day(e.startsAt)}`;
    const otherDays = new Set(
      candidates.filter((e) => ownBracket && bracket(e.nameNl) && bracket(e.nameNl) !== ownBracket).map(key),
    );
    return candidates.filter((e) => !otherDays.has(key(e)));
  };
  // The next one where they just were; else the first in another city they
  // follow (not one they turned off in their invite settings).
  const followed = async () => {
    const [sub] = await db
      .select({ prefs: inviteSubscribers.cityPrefs })
      .from(inviteSubscribers)
      .where(eq(inviteSubscribers.emailNormalized, booking.email.trim().toLowerCase()))
      .limit(1);
    return (await citiesForEmail(booking.email)).filter(
      (c) => c.toLowerCase() !== event.city.toLowerCase() && sub?.prefs[c] !== "none",
    );
  };
  const here = await openIn([event.city]);
  const open = here.length ? here : await followed().then((cities) => (cities.length ? openIn(cities) : []));
  const nextEvent = open[0];
  const nextPath = nextEvent ? sundaySocialDatePath(locale as Locale, { city: nextEvent.city, startsAt: nextEvent.startsAt }) : null;

  const [saved] = await db.select().from(bookingFeedback).where(eq(bookingFeedback.bookingId, booking.id)).limit(1);
  const longLabel = (d: Date) =>
    new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Amsterdam" }).format(d);

  // Free seat: only for who came, and only after their first Matig or Niet
  // leuk (an earlier one, or a free seat used before, rules it out).
  const [earlierBad] = await db
    .select({ id: bookingFeedback.bookingId })
    .from(bookingFeedback)
    .innerJoin(bookings, eq(bookings.id, bookingFeedback.bookingId))
    .where(
      and(
        sql`lower(${bookings.email}) = lower(${booking.email})`,
        sql`${bookingFeedback.bookingId} <> ${booking.id}`,
        inArray(bookingFeedback.mood, ["meh", "bad"]),
        sql`${bookingFeedback.createdAt} < coalesce((select created_at from booking_feedback where booking_id = ${booking.id}), now())`,
      ),
    )
    .limit(1);
  const [used] = await db
    .select({ startsAt: events.startsAt, city: events.city })
    .from(bookings)
    .innerJoin(events, eq(events.id, bookings.eventId))
    .where(
      and(
        sql`lower(${bookings.email}) = lower(${booking.email})`,
        eq(bookings.adminNotes, FREE_SEAT_NOTE),
        eq(bookings.paymentStatus, "paid"),
      ),
    )
    .limit(1);
  const ownBookings = new Set(
    (
      await db
        .select({ eventId: bookings.eventId })
        .from(bookings)
        .where(and(sql`lower(${bookings.email}) = lower(${booking.email})`, eq(bookings.paymentStatus, "paid")))
    ).map((b) => b.eventId),
  );
  // Kept from booking after missed Sundays: no next date and no free seat.
  const blocked = Boolean(await bookingBlockedUntil(booking.email));
  const freeSeat = blocked
    ? null
    : used
    ? used.startsAt.getTime() > now
      ? { options: [], booked: `${used.city} · ${longLabel(used.startsAt)}` }
      : null
    : booking.noShowAt || earlierBad
      ? null
      : {
          options: open
            .filter((e) => !ownBookings.has(e.id))
            .slice(0, FREE_SEAT_OPTIONS)
            .map((e) => ({ eventId: e.id, label: `${e.city} · ${longLabel(e.startsAt)}`, seatsLeft: Math.max(0, e.capacity - e.spotsSold) })),
          booked: null,
        };
  // The next Sunday's card: the same seat chip as on "Kies je zondag", and
  // how many people they clicked with are already going.
  const nextUrgency = nextEvent
    ? seatUrgency({ capacity: nextEvent.capacity, spotsSold: nextEvent.spotsSold, startsAt: nextEvent.startsAt, now, locale })
    : null;
  const nextKnown = nextEvent ? ((await loadBookedMatchCounts(booking.email).catch(() => ({}) as Record<string, number>))[nextEvent.id] ?? 0) : 0;

  return {
    bookingId: booking.id,
    locale,
    firstName: firstName(booking.customerName),
    photoUrl: photos.get(normalizeEmail(booking.email)) ?? null,
    dateLabel: longLabel(event.startsAt).replace(/^./, (c) => c.toLocaleUpperCase()),
    city: event.city,
    venueName: venue?.name ?? null,
    member: isActiveMember(membershipSnapshot(membership)),
    tablemates: orderTablemates(
      booking.id,
      mates
        .filter((m) => m.id !== booking.id)
        .map((m) => ({ bookingId: m.id, firstName: firstName(m.name) || "Gast", photoUrl: photos.get(normalizeEmail(m.email)) ?? null })),
    ),
    otherTables: orderOthers(
      others.map((o) => ({
        bookingId: o.id,
        firstName: firstName(o.name) || "Gast",
        photoUrl: otherPhotos.get(normalizeEmail(o.email)) ?? null,
        table: o.table ?? null,
        tip: tips.has(o.id),
      })),
    ),
    next:
      !blocked && nextEvent && nextPath
        ? {
            eventId: nextEvent.id,
            city: nextEvent.city,
            label: new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "nl-NL", {
              weekday: "long",
              day: "numeric",
              month: "long",
              timeZone: "Europe/Amsterdam",
            }).format(nextEvent.startsAt),
            shortLabel: new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "nl-NL", {
              day: "numeric",
              month: "short",
              timeZone: "Europe/Amsterdam",
            }).format(nextEvent.startsAt),
            seatsLeft: Math.max(0, nextEvent.capacity - nextEvent.spotsSold),
            seatLabel: nextUrgency?.text ?? null,
            lastSeat: nextUrgency?.last ?? false,
            known: nextKnown,
            path: nextPath,
          }
        : null,
    freeSeat,
    cityPath: tablePageAfterPath(locale as Locale, event.city),
    joinPath: `${jouwTafelLogInPath(locale as Locale)}?naar=${encodeURIComponent(jouwTafelSettingsPath(locale as Locale))}`,
    saved: saved
      ? {
          mood: isMood(saved.mood) ? saved.mood : null,
          venueRating: stars(saved.venueRating),
          spend: isSpendRange(saved.spendRange) ? saved.spendRange : null,
          liked: onlyKnown(LIKED_REASONS, saved.liked),
          highlight: saved.highlight ?? "",
          disliked: onlyKnown(DISLIKED_REASONS, saved.disliked),
          improve: saved.improve ?? "",
          contactOk: saved.contactOk,
          wantToSee: Array.isArray(saved.wantToSee) ? saved.wantToSee : [],
          missing: Array.isArray(saved.missing) ? saved.missing : [],
          completed: Boolean(saved.completedAt),
        }
      : emptyState(),
  };
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const stars = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);

/** Saves what is given so far (the page saves after each answer). Want-to-see
 * and missing only name people at their own table. */
/** Their own profile photo, added on the feedback page: on the person behind this booking. */
export async function setFeedbackPhoto(bookingId: string, file: File): Promise<{ ok: true; url: string } | { ok: false }> {
  const [booking] = await getDb()
    .select({ email: bookings.email })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.paymentStatus, "paid")))
    .limit(1);
  if (!booking) return { ok: false };
  const result = await setProfilePhoto(booking.email, file);
  return result.ok ? { ok: true, url: result.url } : { ok: false };
}

export async function saveFeedback(bookingId: string, input: Partial<FeedbackState>): Promise<void> {
  const page = await loadFeedbackPage(bookingId);
  if (!page) throw new Error("Booking not found");
  const [booking] = await getDb().select({ eventId: bookings.eventId, groupId: bookings.groupId }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  const venueId = booking?.groupId
    ? (await getDb().select({ venueId: eventGroups.venueId }).from(eventGroups).where(eq(eventGroups.id, booking.groupId)).limit(1))[0]?.venueId ?? null
    : null;
  const allowed = new Set(page.tablemates.map((m) => m.bookingId));
  // Want-to-see may also name someone at another table; missing only the own table.
  const wantable = new Set([...allowed, ...page.otherTables.map((o) => o.bookingId)]);
  const values = {
    ...(input.mood !== undefined ? { mood: isMood(input.mood) ? input.mood : null } : {}),
    ...(input.venueRating !== undefined ? { venueRating: stars(input.venueRating) } : {}),
    ...(input.spend !== undefined ? { spendRange: isSpendRange(input.spend) ? input.spend : null } : {}),
    ...(input.liked !== undefined ? { liked: onlyKnown(LIKED_REASONS, input.liked) } : {}),
    ...(input.highlight !== undefined ? { highlight: text(input.highlight, 1000) || null } : {}),
    ...(input.disliked !== undefined ? { disliked: onlyKnown(DISLIKED_REASONS, input.disliked) } : {}),
    ...(input.improve !== undefined ? { improve: text(input.improve, 1000) || null } : {}),
    ...(input.contactOk !== undefined ? { contactOk: Boolean(input.contactOk) } : {}),
    ...(input.missing !== undefined ? { missing: (input.missing ?? []).filter((id) => allowed.has(id)) } : {}),
    ...(input.wantToSee !== undefined ? { wantToSee: (input.wantToSee ?? []).filter((id) => wantable.has(id)) } : {}),
  };
  await getDb()
    .insert(bookingFeedback)
    .values({ bookingId, eventId: booking!.eventId, venueId, ...values })
    .onConflictDoUpdate({ target: bookingFeedback.bookingId, set: { ...values, updatedAt: new Date() } });
}

/** The last screen was reached: saves the answers and marks it complete once. */
export async function completeFeedback(bookingId: string, input: Partial<FeedbackState>): Promise<void> {
  await saveFeedback(bookingId, input);
  await getDb()
    .update(bookingFeedback)
    .set({ completedAt: sql`coalesce(${bookingFeedback.completedAt}, now())` })
    .where(eq(bookingFeedback.bookingId, bookingId));
  await memberGuarantee(bookingId).catch((error) => console.error("[feedback] member guarantee failed", error));
}

/** A member who found nobody gezellig gets next month free (membership/guarantee.ts). */
async function memberGuarantee(bookingId: string): Promise<void> {
  const [{ grantGuaranteeIfDue }, { getMembershipById }, { sendMemberGuaranteeEmail }] = await Promise.all([
    import("@/lib/membership/guarantee"),
    import("@/lib/membership/data"),
    import("@/lib/membership/mails"),
  ]);
  const result = await grantGuaranteeIfDue(bookingId);
  if (!result.granted) return;
  const [row] = await getDb()
    .select({ startsAt: events.startsAt })
    .from(bookings)
    .innerJoin(events, eq(events.id, bookings.eventId))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  const membership = await getMembershipById(result.membershipId);
  if (membership && row) await sendMemberGuaranteeEmail(membership, row.startsAt);
}
