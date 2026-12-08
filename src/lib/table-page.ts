import { SignJWT, jwtVerify } from "jose";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { bookings, eventGroups, eventVenues, events, venues } from "@/db/schema";
import { sundayTableLpCityPath, sundayTableLpPath, type Locale } from "@/i18n/config";
import { hasSundaySocialCityPage, sundaySocialSlugFromCity } from "@/lib/sunday-social-cities";
import { getTokenSecrets, hasOpenIntroAnswer, isIntroConversationStyle, isIntroWine, loadCustomerGender, type IntroWine, type SundayTableIntro } from "@/lib/sunday-table-intro";
import { tableLanguage } from "@/lib/jouw-tafel/groups-logic";
import { canReschedule } from "@/lib/jouw-tafel/reschedule-logic";
import { amsterdamDateIso } from "@/lib/sunday-wine-table";
import { venueTransit } from "@/lib/venue-about";
import { openLinkId } from "@/lib/seat-handover-link";
import { getProfilePhoto } from "@/lib/profile-photo";
import { parseVenuePicks, picksVisible, type VenuePick } from "@/lib/venue-picks";

/**
 * "Jouw tafel": a page per booking, reached by a signed link from the
 * Saturday and Sunday morning mails, with the group, who sits there and our
 * picks. It only exists until the evening of the Sunday itself, so no list
 * of names lingers anywhere afterwards. You see your tablemates only once you
 * share your own answers.
 */

const TOKEN_PURPOSE = "table-page";
const SITE = "https://www.mytable.club";
/** The page ends at 18:00 on a 14:00 Sunday. */
const OPEN_AFTER_START_MS = 4 * 60 * 60 * 1000;

export async function signTablePageToken(bookingId: string): Promise<string> {
  return new SignJWT({ bookingId, purpose: TOKEN_PURPOSE })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${30 * 24 * 60 * 60}s`)
    .sign(getTokenSecrets()[0]!);
}

export async function verifyTablePageToken(token: string): Promise<string | null> {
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

export async function tablePageUrl(bookingId: string, locale: "nl" | "en", base = SITE): Promise<string> {
  const token = await signTablePageToken(bookingId);
  return `${base.replace(/\/$/, "")}${locale === "en" ? "/en" : ""}/aan-tafel/${token}`;
}

/** "Ja, ik kom" from "Kom je zondag?": a page under the table page that saves it. */
export async function confirmUrl(bookingId: string, locale: "nl" | "en", base = SITE): Promise<string> {
  return `${await tablePageUrl(bookingId, locale, base)}/ik-kom`;
}

/** "Ik wil verzetten": the page where a guest moves their seat to another Sunday. */
export async function moveUrl(bookingId: string, locale: "nl" | "en", base = SITE): Promise<string> {
  return `${await tablePageUrl(bookingId, locale, base)}/verzetten`;
}

/** Whole Amsterdam calendar days until the Sunday. */
function daysUntil(startsAt: Date, now: number): number {
  return Math.round((Date.parse(`${amsterdamDateIso(startsAt)}T12:00:00Z`) - Date.parse(`${amsterdamDateIso(new Date(now))}T12:00:00Z`)) / 86_400_000);
}

export function tablePageClosesAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() + OPEN_AFTER_START_MS);
}

/** Where an ended page sends people: the Sundays they can book next. */
export function tablePageAfterPath(locale: Locale, city: string): string {
  const slug = sundaySocialSlugFromCity(city);
  return slug && hasSundaySocialCityPage(slug) ? sundayTableLpCityPath(locale, slug) : sundayTableLpPath(locale);
}

export type TableMate = {
  bookingId: string;
  firstName: string;
  /** "komt met Petra": someone's +1. */
  withName?: string;
  /** Null until they filled in and shared their answers. */
  answers: { askMeAbout?: string; favoriteSpot?: string; intoNow?: string; wine?: IntroWine } | null;
};

export type TablePage = {
  bookingId: string;
  locale: "nl" | "en";
  city: string;
  startsAt: Date;
  closesAt: Date;
  /** Past 18:00 on the Sunday: the page sends people on. */
  closed: boolean;
  /** The afternoon has begun: no more cancelling. */
  started: boolean;
  /** They cancelled on this page ("Kun je toch niet?"). */
  cancelled: boolean;
  /** What "Kun je toch niet?" offers: moving (until 7 days before, as often as they like), a
   * fixed seat (hand it over, or tell us), or a member's own cancel. */
  seat: "movable" | "fixed" | "member";
  /** A "geef mijn plek door" link is out and nobody took it yet. */
  shareLinkOpen: boolean;
  /** What this seat cost them (0 for a member's own seat): "je €10 krijg je niet terug". */
  paidCents: number;
  /** A member's own seat: no money on the line when they cancel. */
  memberSeat: boolean;
  /** The Sunday is today, tomorrow or later (Amsterdam). */
  day: "today" | "tomorrow" | "later";
  venue: { name: string; address: string | null; transit: string | null } | null;
  groupNumber: number | null;
  /** English as soon as someone at the table prefers it. */
  language: "nl" | "en";
  me: {
    firstName: string;
    /** Their profile photo (the one in settings and the feedback form). */
    photoUrl: string | null;
    plusOneName: string | null;
    /** Seats on their booking. */
    seats: number;
    answered: boolean;
    shared: boolean;
    /** What they filled in, to edit it on the page. */
    intro: SundayTableIntro;
    /** Their +1's answers as they gave them (2 seats only). */
    plusOne: PlusOneAnswers | null;
  };
  /** Including the visitor (first) and any +1s. Empty until they are seated. */
  mates: TableMate[];
  /** Null before 09:00 on the day; [] when the venue has none. */
  picks: VenuePick[] | null;
  /** What the table likes to drink, for when there are no picks. */
  wines: Record<IntroWine, number>;
};

export type PlusOneAnswers = { askMeAbout?: string; favoriteSpot?: string; intoNow?: string; wine?: IntroWine };

/** The +1's answers from the booking, cleaned. */
export function parsePlusOneAnswers(raw: unknown): PlusOneAnswers {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 140) : undefined);
  return {
    askMeAbout: text(r.askMeAbout),
    favoriteSpot: text(r.favoriteSpot),
    intoNow: text(r.intoNow),
    wine: isIntroWine(r.wine) ? r.wine : undefined,
  };
}

const hasAny = (a: PlusOneAnswers) => Boolean(a.askMeAbout || a.favoriteSpot || a.intoNow || a.wine);

const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(d);

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] ?? "";

type BookingRow = typeof bookings.$inferSelect;

function answered(b: BookingRow): boolean {
  return hasOpenIntroAnswer({ askMeAbout: b.introAskMeAbout, favoriteSpot: b.introFavoriteSpot, intoNow: b.introIntoNow });
}

function sharedAnswers(b: BookingRow): TableMate["answers"] {
  if (!b.introShareConsent || !answered(b)) return null;
  return {
    askMeAbout: b.introAskMeAbout?.trim() || undefined,
    favoriteSpot: b.introFavoriteSpot?.trim() || undefined,
    intoNow: b.introIntoNow?.trim() || undefined,
    wine: isIntroWine(b.introWine) ? b.introWine : undefined,
  };
}

export async function loadTablePage(bookingId: string, now = Date.now()): Promise<TablePage | null> {
  const db = getDb();
  const [row] = await db
    .select({ booking: bookings, event: events })
    .from(bookings)
    .innerJoin(events, eq(events.id, bookings.eventId))
    .where(and(eq(bookings.id, bookingId), eq(bookings.paymentStatus, "paid"), eq(bookings.lifecycleStatus, "active")))
    .limit(1);
  if (!row) return null;
  const { booking, event } = row;

  const group = booking.groupId
    ? (await db.select().from(eventGroups).where(eq(eventGroups.id, booking.groupId)).limit(1))[0]
    : undefined;
  // The venue of their group, else the Sunday's first venue.
  const [venue] = group
    ? await db.select().from(venues).where(eq(venues.id, group.venueId)).limit(1)
    : await db
        .select({ v: venues })
        .from(eventVenues)
        .innerJoin(venues, eq(venues.id, eventVenues.venueId))
        .where(eq(eventVenues.eventId, event.id))
        .orderBy(asc(eventVenues.position))
        .limit(1)
        .then((rows) => rows.map((r) => r.v));

  const tableRows = group
    ? await db
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.eventId, event.id),
            eq(bookings.groupId, group.id),
            eq(bookings.paymentStatus, "paid"),
            inArray(bookings.lifecycleStatus, ["active"]),
            // Who cancels stays on the list, so the table doesn't see itself
            // shrink; only once someone else took their seat do they go.
            sql`(${bookings.cancelledLateAt} is null or not exists (select 1 from seat_releases sr where sr.from_booking_id = ${bookings.id} and sr.claimed_booking_id is not null))`,
          ),
        )
        .orderBy(asc(bookings.createdAt))
    : [booking];

  const ordered = [booking, ...tableRows.filter((b) => b.id !== booking.id)];
  const mates: TableMate[] = [];
  const wines: Record<IntroWine, number> = { red: 0, white: 0, bubbles: 0 };
  for (const b of ordered) {
    mates.push({ bookingId: b.id, firstName: firstName(b.customerName) || "Gast", answers: sharedAnswers(b) });
    // A +1 shows with their name, or without one as "+1".
    if (b.seats >= 2) {
      const plusOne = parsePlusOneAnswers(b.introPlusOne);
      mates.push({
        bookingId: `${b.id}+1`,
        firstName: b.introPlusOneName?.trim() || "",
        withName: firstName(b.customerName) || "Gast",
        // Shown to the table on the same terms as the booker's own answers.
        answers: (b.id === booking.id || sharedAnswers(b)) && hasAny(plusOne) ? plusOne : null,
      });
    }
    if (isIntroWine(b.introWine)) wines[b.introWine] += 1;
  }

  const locale = booking.locale === "en" ? "en" : "nl";
  return {
    bookingId: booking.id,
    locale,
    city: event.city,
    startsAt: event.startsAt,
    closesAt: tablePageClosesAt(event.startsAt),
    closed: now >= tablePageClosesAt(event.startsAt).getTime(),
    started: now >= event.startsAt.getTime(),
    cancelled: Boolean(booking.cancelledLateAt),
    // A member cancels in their settings until 7 days before; after that
    // the seat is fixed for them too: hand it over, or tell us.
    seat: canReschedule(event.startsAt, now)
      ? booking.membershipId
        ? "member"
        : "movable"
      : "fixed",
    shareLinkOpen: Boolean(await openLinkId(booking.id)),
    paidCents: booking.amountCents,
    memberSeat: Boolean(booking.membershipId),
    day:
      dayKey(event.startsAt) === dayKey(new Date(now))
        ? "today"
        : dayKey(event.startsAt) === dayKey(new Date(now + 86_400_000))
          ? "tomorrow"
          : "later",
    // The place is told a week before (the location mail): not on a page opened earlier.
    venue: venue && daysUntil(event.startsAt, now) <= 7 ? { name: venue.name, address: venue.address, transit: venueTransit(venue.name, locale) } : null,
    groupNumber: group?.number ?? null,
    language: tableLanguage(tableRows.map((b) => b.tableLanguagePreference)).language,
    me: {
      firstName: firstName(booking.customerName),
      photoUrl: await getProfilePhoto(booking.email).catch(() => null),
      plusOneName: booking.seats >= 2 ? booking.introPlusOneName?.trim() || null : null,
      seats: booking.seats,
      answered: answered(booking),
      shared: answered(booking) && booking.introShareConsent,
      intro: {
        conversationStyle: isIntroConversationStyle(booking.introConversationStyle) ? booking.introConversationStyle : null,
        askMeAbout: booking.introAskMeAbout ?? "",
        favoriteSpot: booking.introFavoriteSpot ?? "",
        wine: isIntroWine(booking.introWine) ? booking.introWine : null,
        intoNow: booking.introIntoNow ?? "",
        plusOneName: booking.introPlusOneName ?? "",
        shareConsent: booking.introShareConsent,
        // Asked once: the form leaves the question out when we know it.
        gender: await loadCustomerGender(booking.email).catch(() => null),
      },
      plusOne: booking.seats >= 2 ? parsePlusOneAnswers(booking.introPlusOne) : null,
    },
    mates: group ? mates : [],
    picks: picksVisible(event.startsAt, now) ? parseVenuePicks(venue?.picks) : null,
    wines,
  };
}

/** The booker's answers for their +1: on this booking only, for the table page. */
export async function savePlusOneAnswers(bookingId: string, answers: PlusOneAnswers): Promise<void> {
  const clean = parsePlusOneAnswers(answers);
  await getDb()
    .update(bookings)
    .set({ introPlusOne: hasAny(clean) ? (clean as Record<string, string>) : null })
    .where(and(eq(bookings.id, bookingId), sql`${bookings.seats} >= 2`));
}

/** The visitor shares answers they gave before without sharing. */
export async function shareTablePageIntro(bookingId: string): Promise<void> {
  await getDb().update(bookings).set({ introShareConsent: true }).where(eq(bookings.id, bookingId));
}

/** The +1's answers were only for the table page: once it has closed they
 * are wiped (daily cron). Returns how many bookings were cleared. */
export async function clearPlusOneAnswersAfterSunday(now = new Date()): Promise<number> {
  const rows = await getDb()
    .update(bookings)
    .set({ introPlusOne: null })
    .where(
      and(
        sql`${bookings.introPlusOne} is not null`,
        sql`${bookings.eventId} in (select id from events where starts_at < ${new Date(now.getTime() - OPEN_AFTER_START_MS).toISOString()}::timestamptz)`,
      ),
    )
    .returning({ id: bookings.id });
  return rows.length;
}
