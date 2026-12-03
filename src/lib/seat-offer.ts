import { SignJWT, jwtVerify } from "jose";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { bookings, events, seatReleases } from "@/db/schema";
import { getSiteUrl } from "@/lib/admin-url";
import { sundaySocialDatePath } from "@/lib/sunday-social-cities";
import { buttonMail, loadSundayMailContext, mapsUrl, sendSundayMail, shortDate, type SundayMail } from "@/lib/admin/sunday-mails";
import { isJouwTafelType } from "@/lib/event-concepts";
import { amsterdamDistrict, DISTRICT_LABELS, isAmsterdam } from "@/lib/jouw-tafel/districts";
import { resolveSeatPriceCents } from "@/lib/jouw-tafel/logic";
import { getRunningMembershipByEmail, membershipSnapshot } from "@/lib/membership/data";
import { memberBookingDecision } from "@/lib/membership/logic";
import { ageFitsGroup, languageFitsGroup, offerDiscountPct, offerMoment, offerPriceCents, offerStillOpen, seatOpensForAll } from "@/lib/seat-offer-logic";
import { getTokenSecrets } from "@/lib/sunday-table-intro";
import { tablePageUrl } from "@/lib/table-page";
import { venueTransit } from "@/lib/venue-about";
import { eventGroups } from "@/db/schema";

/**
 * A seat that came free after "Kun je toch niet?" (late-cancel.ts). First it
 * is offered by mail to the people on that Sunday's waitlist who fit the
 * group with the gap (age, and the table's language); the first to pay has
 * it and joins that group. Nobody fits, or nobody takes it within a few
 * hours: it goes back on sale on the site for everyone (openUnclaimedSeats).
 * Too near the start: the seat stays shut. Rules in seat-offer-logic.ts.
 */

const PURPOSE = "seat-offer";
const FROM = "MyTable <hallo@tafels.mytable.club>";
/** While someone is on Stripe's page, the seat is theirs for this long. */
const HOLD_MS = 35 * 60 * 1000;
/** Club members get a freed seat to themselves this long, before the rest of the waitlist. */
const MEMBERS_FIRST_MS = 30 * 60 * 1000;

type Release = typeof seatReleases.$inferSelect;
type EventRow = typeof events.$inferSelect;

// ---------------------------------------------------------------- the link

export async function signSeatOfferToken(releaseId: string, email: string, startsAt: Date): Promise<string> {
  return new SignJWT({ releaseId, email: email.trim().toLowerCase(), purpose: PURPOSE })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(startsAt.getTime() / 1000))
    .sign(getTokenSecrets()[0]!);
}

async function verifySeatOfferToken(token: string): Promise<{ releaseId: string; email: string } | null> {
  for (const secret of getTokenSecrets()) {
    try {
      const { payload } = await jwtVerify(token, secret);
      if (payload.purpose !== PURPOSE) return null;
      return typeof payload.releaseId === "string" && typeof payload.email === "string"
        ? { releaseId: payload.releaseId, email: payload.email }
        : null;
    } catch {
      // Not this key: try the next one.
    }
  }
  return null;
}

export function seatOfferPath(locale: "nl" | "en", token: string): string {
  return `${locale === "en" ? "/en" : ""}/plek/${token}`;
}

// ------------------------------------------------------- what the page shows

export type SeatOffer = {
  releaseId: string;
  email: string;
  event: EventRow;
  /** "open": can be booked. "yours": they booked it. "taken": someone else has it (or is paying). "closed": too close to the start. */
  state: "open" | "yours" | "taken" | "closed";
  priceCents: number;
  fullPriceCents: number;
  discountPct: number;
  /** A member whose membership covers this Sunday: the seat is in it, nothing to pay. */
  member: boolean;
  /** What we know of them, to fill in the form. */
  firstName: string;
  birthDate: string | null;
  locale: "nl" | "en";
  /** "Amsterdam Zuid · De Pijp", or the city. */
  place: string;
};

export async function loadSeatOffer(token: string, now: Date = new Date()): Promise<SeatOffer | null> {
  const claim = await verifySeatOfferToken(token);
  if (!claim) return null;
  const db = getDb();
  const [row] = await db
    .select({ release: seatReleases, event: events })
    .from(seatReleases)
    .innerJoin(events, eq(events.id, seatReleases.eventId))
    .where(eq(seatReleases.id, claim.releaseId))
    .limit(1);
  if (!row || !row.release.offeredTo.includes(claim.email)) return null;
  const { release, event } = row;
  const heldByOther = Boolean(release.heldBy && release.heldBy !== claim.email && release.heldUntil && release.heldUntil.getTime() > now.getTime());
  const [claimedBy] = release.claimedBookingId
    ? await db.select({ email: bookings.email }).from(bookings).where(eq(bookings.id, release.claimedBookingId)).limit(1)
    : [];
  const state =
    claimedBy?.email.trim().toLowerCase() === claim.email
      ? "yours"
      : release.claimedBookingId || release.openedAt || heldByOther
        ? "taken"
        : offerStillOpen(event.startsAt, now) && event.workflowStatus === "published"
          ? "open"
          : "closed";
  const fullPriceCents = resolveSeatPriceCents({ eventPriceCents: event.priceCents, isJouwTafel: isJouwTafelType(event.experienceType) });
  const person = (await waitlistPeople(event.id, [claim.email])).get(claim.email);
  return {
    releaseId: release.id,
    email: claim.email,
    event,
    state,
    priceCents: offerPriceCents(fullPriceCents, event.startsAt, now),
    fullPriceCents,
    discountPct: offerDiscountPct(event.startsAt, now),
    member: await memberSeatIncluded(claim.email, event.startsAt),
    firstName: person?.firstName ?? "",
    birthDate: person?.birthDate ?? null,
    locale: person?.locale ?? "nl",
    place: await placeOf(event),
  };
}

async function placeOf(event: EventRow): Promise<string> {
  if (!isAmsterdam(event.city)) return event.city;
  const [venue] = (await getDb().execute(sql`
    select v.area, v.address from event_venues ev join venues v on v.id = ev.venue_id
    where ev.event_id = ${event.id} order by ev.position limit 1`)) as unknown as Array<{ area: string | null; address: string | null }>;
  if (!venue) return event.city;
  const district = amsterdamDistrict(venue);
  const area = venue.area?.trim().replace(/^amsterdam[\s-]+/i, "") || null;
  const head = district ? `${event.city} ${DISTRICT_LABELS[district]}` : event.city;
  return area && area.toLowerCase() !== (district ? DISTRICT_LABELS[district].toLowerCase() : "") ? `${head} · ${area}` : head;
}

/** Is this address a member whose membership has this Sunday's seat in it? */
export async function memberSeatIncluded(email: string, startsAt: Date): Promise<boolean> {
  const membership = await getRunningMembershipByEmail(email).catch(() => null);
  return Boolean(membership && memberBookingDecision(membershipSnapshot(membership), startsAt).kind === "included");
}

// ------------------------------------------------------------- the checkout

/** Keeps the seat for this person while they pay. False: someone else has it. */
export async function holdSeatOffer(releaseId: string, email: string, now: Date = new Date()): Promise<boolean> {
  const me = email.trim().toLowerCase();
  const held = await getDb()
    .update(seatReleases)
    .set({ heldBy: me, heldUntil: new Date(now.getTime() + HOLD_MS) })
    .where(
      and(
        eq(seatReleases.id, releaseId),
        isNull(seatReleases.claimedBookingId),
        isNull(seatReleases.openedAt),
        sql`(${seatReleases.heldUntil} is null or ${seatReleases.heldUntil} < ${now.toISOString()}::timestamptz or ${seatReleases.heldBy} = ${me})`,
      ),
    )
    .returning({ id: seatReleases.id });
  return held.length > 0;
}

/**
 * Paid: the seat is theirs. The Sunday was full and stays full, so its
 * capacity grows by the seat (the cancelled booking keeps counting, it was
 * not refunded), and the booking joins the group with the gap. Returns true
 * when room was made (call before the seat is counted as sold).
 * `roomMade`: the caller already grew the Sunday (a member's seat, which is
 * booked at once and needs the room first).
 */
export async function claimSeatOffer(releaseId: string, bookingId: string, options: { roomMade?: boolean } = {}): Promise<boolean> {
  const db = getDb();
  const [claimed] = await db
    .update(seatReleases)
    .set({ claimedBookingId: bookingId, heldBy: null, heldUntil: null })
    .where(and(eq(seatReleases.id, releaseId), sql`(${seatReleases.claimedBookingId} is null or ${seatReleases.claimedBookingId} = ${bookingId})`))
    .returning();
  if (!claimed) return false;
  if (!options.roomMade) await seatOfferRoom(claimed.eventId, 1);
  if (claimed.groupId) await db.update(bookings).set({ groupId: claimed.groupId }).where(eq(bookings.id, bookingId));
  return true;
}

/** Grows (or, when a booking did not go through, shrinks back) the Sunday by the offered seat. */
export async function seatOfferRoom(eventId: string, delta: 1 | -1): Promise<void> {
  await getDb()
    .update(events)
    .set({ capacity: delta === 1 ? sql`${events.capacity} + 1` : sql`GREATEST(${events.capacity} - 1, ${events.spotsSold})` })
    .where(eq(events.id, eventId));
}

// ------------------------------------------------------------ the waitlist

type Person = { email: string; locale: "nl" | "en"; firstName: string; birthDate: string | null; language: string | null };

/** The people on a Sunday's waitlist (or just `only`), with what we know of them. */
async function waitlistPeople(eventId: string, only?: string[]): Promise<Map<string, Person>> {
  const rows = (await getDb().execute(sql`
    select lower(trim(n.email)) as email, n.locale,
      coalesce(
        n.birth_date::text,
        (select u.raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'birthDate' from auth.users u where lower(u.email) = lower(trim(n.email)) limit 1),
        (select g.state->'answers'->>'birthDate' from jouw_tafel_guests g where lower(g.email) = lower(trim(n.email)) order by g.updated_at desc limit 1),
        (select max(b.birth_date)::text from bookings b where lower(trim(b.email)) = lower(trim(n.email)))
      ) as birth_date,
      coalesce(
        (select u.raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'language' from auth.users u where lower(u.email) = lower(trim(n.email)) limit 1),
        (select g.state->'answers'->>'language' from jouw_tafel_guests g where lower(g.email) = lower(trim(n.email)) order by g.updated_at desc limit 1)
      ) as language,
      coalesce(
        (select c.first_name from customers c where c.email_normalized = lower(trim(n.email)) limit 1),
        (select u.raw_user_meta_data->'jouw_tafel_quiz'->'answers'->>'name' from auth.users u where lower(u.email) = lower(trim(n.email)) limit 1)
      ) as first_name
    from event_notify_signups n
    where n.event_id = ${eventId}`)) as unknown as Array<{ email: string; locale: string; birth_date: string | null; language: string | null; first_name: string | null }>;
  const out = new Map<string, Person>();
  for (const r of rows) {
    if (only && !only.includes(r.email)) continue;
    out.set(r.email, {
      email: r.email,
      locale: r.language === "english" || (r.locale === "en" && r.language !== "dutch") ? "en" : "nl",
      firstName: r.first_name?.trim().split(/\s+/)[0] ?? "",
      birthDate: r.birth_date,
      language: r.language,
    });
  }
  return out;
}

const LANGUAGE_OF: Record<string, string> = { prefer_dutch: "dutch", prefer_english: "english", both_fine: "both" };

/** Who on the waitlist fits the group with the gap (or the whole Sunday, without groups). */
async function fittingPeople(release: Pick<Release, "groupId">, event: EventRow): Promise<Person[]> {
  const db = getDb();
  const still = and(
    eq(bookings.eventId, event.id),
    eq(bookings.paymentStatus, "paid"),
    eq(bookings.lifecycleStatus, "active"),
    isNull(bookings.cancelledLateAt),
    isNull(bookings.noShowAt),
  );
  const guests = await db
    .select({ email: bookings.email, birthDate: bookings.birthDate, language: bookings.tableLanguagePreference, groupId: bookings.groupId })
    .from(bookings)
    .where(still);
  const group = release.groupId ? guests.filter((g) => g.groupId === release.groupId) : guests;
  const going = new Set(guests.map((g) => g.email.trim().toLowerCase()));
  return [...(await waitlistPeople(event.id)).values()].filter(
    (p) =>
      !going.has(p.email) &&
      ageFitsGroup(p.birthDate, group.map((g) => g.birthDate), event.startsAt) &&
      languageFitsGroup(p.language, group.map((g) => LANGUAGE_OF[g.language ?? ""] ?? null)),
  );
}

// ------------------------------------------------------------- the offer

/** After a late cancellation: the seat is put up, to be offered now or at 08:00 (or never, too close to the start). */
export async function releaseSeat(input: { bookingId: string; eventId: string; groupId: string | null; startsAt: Date; now: Date }): Promise<Release> {
  const [release] = await getDb()
    .insert(seatReleases)
    .values({ eventId: input.eventId, groupId: input.groupId, fromBookingId: input.bookingId, offerAt: offerMoment(input.startsAt, input.now) })
    .returning();
  return release!;
}

export type SeatOfferResult = { releaseId: string; sent: number; fit: number };

/** Sends every offer that is due: right after a cancellation, and from the hourly cron for the ones that waited for the morning. */
export async function sendDueSeatOffers(now: Date = new Date()): Promise<SeatOfferResult[]> {
  const db = getDb();
  const due = await db
    .select({ release: seatReleases, event: events })
    .from(seatReleases)
    .innerJoin(events, eq(events.id, seatReleases.eventId))
    .where(and(isNull(seatReleases.offeredAt), isNull(seatReleases.claimedBookingId), sql`${seatReleases.offerAt} <= ${now.toISOString()}::timestamptz`));
  const results: SeatOfferResult[] = [];
  for (const { release, event } of due) {
    if (!offerStillOpen(event.startsAt, now) || event.workflowStatus !== "published") {
      await db.update(seatReleases).set({ offeredAt: now }).where(and(eq(seatReleases.id, release.id), isNull(seatReleases.offeredAt)));
      results.push({ releaseId: release.id, sent: 0, fit: 0 });
      continue;
    }
    const people = await fittingPeople(release, event);
    const member = new Map<string, boolean>();
    for (const person of people) member.set(person.email, await memberSeatIncluded(person.email, event.startsAt));
    const already = new Set(release.offeredTo);
    const members = people.filter((p) => member.get(p.email) && !already.has(p.email));
    // Club members go first: with members and others on the waitlist, the
    // members get the seat alone for half an hour; then everyone else.
    const membersFirst = release.offeredTo.length === 0 && members.length > 0 && members.length < people.length;
    const round = membersFirst ? members : people.filter((p) => !already.has(p.email));
    // Claimed here, so a second run cannot mail the same round again.
    const [mine] = membersFirst
      ? await db
          .update(seatReleases)
          .set({ offerAt: new Date(now.getTime() + MEMBERS_FIRST_MS), offeredTo: members.map((p) => p.email) })
          .where(and(eq(seatReleases.id, release.id), isNull(seatReleases.offeredAt), sql`${seatReleases.offeredTo} = '[]'::jsonb`))
          .returning({ id: seatReleases.id })
      : await db
          .update(seatReleases)
          .set({ offeredAt: now })
          .where(and(eq(seatReleases.id, release.id), isNull(seatReleases.offeredAt)))
          .returning({ id: seatReleases.id });
    if (!mine) continue;
    const sentTo: string[] = [];
    const place = await placeOf(event);
    for (const person of round) {
      const token = await signSeatOfferToken(release.id, person.email, event.startsAt);
      const url = `${getSiteUrl().replace(/\/$/, "")}${seatOfferPath(person.locale, token)}`;
      const mail = seatOfferMail({ member: member.get(person.email) ?? false, locale: person.locale, firstName: person.firstName, city: event.city, place, startsAt: event.startsAt, url, now, fullPriceCents: resolveSeatPriceCents({ eventPriceCents: event.priceCents, isJouwTafel: isJouwTafelType(event.experienceType) }) });
      const id = await sendSundayMail(person.email, { ...mail, from: FROM }).catch(() => null);
      if (id) sentTo.push(person.email);
    }
    if (!membersFirst) await db.update(seatReleases).set({ offeredTo: [...already, ...sentTo] }).where(eq(seatReleases.id, release.id));
    results.push({ releaseId: release.id, sent: sentTo.length, fit: people.length });
  }
  return results;
}

/**
 * Seats nobody on the waitlist fit or took (seatOpensForAll): back on sale
 * on the site for everyone, by growing the Sunday by the seat. The cancelled
 * booking keeps counting as sold, so this is what makes room. Hourly cron,
 * and right after a cancellation.
 */
export async function openUnclaimedSeats(now: Date = new Date()): Promise<{ releaseId: string; eventId: string }[]> {
  const db = getDb();
  const rows = await db
    .select({ release: seatReleases, event: events })
    .from(seatReleases)
    .innerJoin(events, eq(events.id, seatReleases.eventId))
    .where(and(isNull(seatReleases.claimedBookingId), isNull(seatReleases.openedAt), sql`${seatReleases.offeredAt} is not null`, sql`${events.startsAt} > ${now.toISOString()}::timestamptz`));
  const opened: { releaseId: string; eventId: string }[] = [];
  for (const { release, event } of rows) {
    if (event.workflowStatus !== "published") continue;
    const due = seatOpensForAll(
      { offeredAt: release.offeredAt, offeredCount: release.offeredTo.length, claimed: false, opened: false, heldUntil: release.heldUntil },
      event.startsAt,
      now,
    );
    if (!due) continue;
    // Marked first, so two runs cannot both make room.
    const [mine] = await db
      .update(seatReleases)
      .set({ openedAt: now })
      .where(and(eq(seatReleases.id, release.id), isNull(seatReleases.openedAt), isNull(seatReleases.claimedBookingId)))
      .returning({ id: seatReleases.id });
    if (!mine) continue;
    await seatOfferRoom(event.id, 1);
    opened.push({ releaseId: release.id, eventId: event.id });
  }
  return opened;
}

const euros = (cents: number) => (cents % 100 === 0 ? `€${cents / 100}` : `€${(cents / 100).toFixed(2).replace(".", ",")}`);

/** The offer, as a mail that reads like a personal one. */
export function seatOfferMail(p: {
  locale: "nl" | "en";
  firstName: string;
  city: string;
  place: string;
  startsAt: Date;
  url: string;
  now: Date;
  fullPriceCents: number;
  /** The seat is in their membership: no price in the mail. */
  member?: boolean;
}): { subject: string; text: string; html: string } {
  const nl = p.locale === "nl";
  const day = new Intl.DateTimeFormat(nl ? "nl-NL" : "en-GB", { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long" }).format(p.startsAt);
  const price = offerPriceCents(p.fullPriceCents, p.startsAt, p.now);
  const cheaper = !p.member && price < p.fullPriceCents;
  const hi = nl ? `Hoi${p.firstName ? ` ${p.firstName}` : ""},` : `Hi${p.firstName ? ` ${p.firstName}` : ""},`;
  const lines = nl
    ? [
        hi,
        "",
        `Je staat op de wachtlijst voor ${day} in ${p.city}. Er is één plek vrijgekomen, aan een tafel met mensen van rond jouw leeftijd.`,
        "",
        ...(cheaper ? [`De groepjes zijn al grotendeels gevormd, daarom is deze plek ${euros(price)} in plaats van ${euros(p.fullPriceCents)}.`, ""] : []),
        "Wie het eerst reserveert, heeft de plek:",
        p.url,
        "",
        "Tot zondag,",
        "MyTable",
      ]
    : [
        hi,
        "",
        `You're on the waitlist for ${day} in ${p.city}. One seat has come free, at a table with people around your age.`,
        "",
        ...(cheaper ? [`The groups are largely made already, so this seat is ${euros(price)} instead of ${euros(p.fullPriceCents)}.`, ""] : []),
        "The first to reserve has the seat:",
        p.url,
        "",
        "See you Sunday,",
        "MyTable",
      ];
  const mail = buttonMail(lines.join("\n"), p.url, nl ? "Reserveer je plek" : "Reserve your seat");
  return {
    subject: nl ? `Er is een plek vrij: ${shortDate(p.startsAt, "nl")} in ${p.city}` : `A seat has come free: ${shortDate(p.startsAt, "en")} in ${p.city}`,
    ...mail,
  };
}

/** For our own notice of a cancellation: what happens with the seat. */
export function releaseLine(release: Release, result: SeatOfferResult | undefined): string {
  if (!release.offerAt) return "Plek niet aangeboden: minder dan 4 uur voor de start";
  if (!result) {
    const at = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(release.offerAt);
    return `Plek wordt aangeboden: ${at}`;
  }
  return result.sent > 0
    ? `Plek aangeboden aan ${result.sent} van de wachtlijst, na 3 uur weer te boeken op de site`
    : "Niemand op de wachtlijst past: plek weer te boeken op de site";
}

export type { Release as SeatRelease };

const NUMBER_WORDS = {
  nl: ["nul", "één", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen", "tien"],
  en: ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
} as const;

/**
 * The confirmation for a seat booked through an offer. These seats are booked
 * in the last days, after the location mail and often after the group mail,
 * so this one mail says it all: where and when, the group, and the way to the
 * table page (who is at the table, our picks).
 */
export function seatConfirmedMail(p: {
  locale: "nl" | "en";
  firstName: string;
  startsAt: Date;
  venueName: string;
  address: string;
  mapsUrl: string;
  transit: string | null;
  /** Null while the groups are not made yet. */
  groupNumber: number | null;
  picks: string[];
  tableUrl: string;
}): { subject: string; text: string; html: string } {
  const nl = p.locale === "nl";
  const tag = nl ? "nl-NL" : "en-GB";
  const day = new Intl.DateTimeFormat(tag, { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long" }).format(p.startsAt);
  const time = new Intl.DateTimeFormat(tag, { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(p.startsAt);
  const hi = nl ? `Hoi${p.firstName ? ` ${p.firstName}` : ""},` : `Hi${p.firstName ? ` ${p.firstName}` : ""},`;
  const first = p.picks[0];
  const last = p.picks.length > 1 ? p.picks[p.picks.length - 1] : null;
  const count = NUMBER_WORDS[p.locale][p.picks.length] ?? String(p.picks.length);
  const where = [
    nl ? `Adres: ${p.address}` : `Address: ${p.address}`,
    `Route: ${p.mapsUrl}`,
    ...(p.transit ? [`${p.transit}.`] : []),
  ].join("\n");
  const group =
    p.groupNumber !== null
      ? nl
        ? `Je zit in groep ${p.groupNumber}, een tafel met mensen van rond jouw leeftijd. Zeg bij binnenkomst dat je bij MyTable hoort, groep ${p.groupNumber}.`
        : `You're in group ${p.groupNumber}, a table with people around your age. When you arrive, say you're with MyTable, group ${p.groupNumber}.`
      : nl
        ? "In welke groep je zit, hoor je de dag ervoor. Zeg bij binnenkomst dat je bij MyTable hoort."
        : "You'll hear which group you're in the day before. When you arrive, say you're with MyTable.";
  const table =
    first && last
      ? nl
        ? `Op je tafelpagina zie je wie er bij je aan tafel zitten. We hebben bij ${p.venueName} geproefd en ${count} aanraders gekozen, van de ${first} tot de ${last}; daar lees je ook waarom.`
        : `On your table page you'll see who's at your table. We tasted at ${p.venueName} and chose ${count} picks, from the ${first} to the ${last}; you'll read why there too.`
      : nl
        ? "Op je tafelpagina zie je wie er bij je aan tafel zitten."
        : "On your table page you'll see who's at your table.";
  const lines = nl
    ? [hi, "", `Je plek staat: ${day} om ${time} bij ${p.venueName}.`, "", where, "", group, "", table, "", "Je tafel:", p.tableUrl, "", "Tot zondag,", "MyTable"]
    : [hi, "", `Your seat is booked: ${day} at ${time} at ${p.venueName}.`, "", where, "", group, "", table, "", "Your table:", p.tableUrl, "", "See you Sunday,", "MyTable"];
  return {
    subject: nl
      ? `Bevestigd: ${shortDate(p.startsAt, "nl")} bij ${p.venueName}${p.groupNumber !== null ? ` · je zit in groep ${p.groupNumber}` : ""}`
      : `Confirmed: ${shortDate(p.startsAt, "en")} at ${p.venueName}${p.groupNumber !== null ? ` · you're in group ${p.groupNumber}` : ""}`,
    ...buttonMail(lines.join("\n"), p.tableUrl, nl ? "Bekijk je tafel" : "See your table"),
  };
}

/**
 * The confirmation for this booking when it took an offered seat (claimed, or
 * being booked right now by a member): seatConfirmedMail, with the group the
 * seat belongs to. Null for any other booking, and while the Sunday has no
 * venue with an address yet: then the usual confirmation goes.
 */
export async function seatOfferConfirmation(eventId: string, bookingId: string, now: Date = new Date()): Promise<SundayMail | null> {
  const db = getDb();
  const [booking] = await db.select({ email: bookings.email }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!booking) return null;
  const me = booking.email.trim().toLowerCase();
  const [release] = await db
    .select({ groupId: seatReleases.groupId })
    .from(seatReleases)
    .where(
      and(
        eq(seatReleases.eventId, eventId),
        sql`(${seatReleases.claimedBookingId} = ${bookingId} or (${seatReleases.claimedBookingId} is null and ${seatReleases.heldBy} = ${me} and ${seatReleases.heldUntil} > ${now.toISOString()}::timestamptz))`,
      ),
    )
    .limit(1);
  if (!release) return null;
  const ctx = await loadSundayMailContext(eventId);
  const guest = ctx?.guests.find((g) => g.bookingId === bookingId);
  if (!ctx?.venue || !guest) return null;
  // A member's seat is booked before it is claimed: the group comes from the seat itself.
  const [group] =
    guest.groupNumber === null && release.groupId
      ? await db.select({ number: eventGroups.number }).from(eventGroups).where(eq(eventGroups.id, release.groupId)).limit(1)
      : [];
  const mail = seatConfirmedMail({
    locale: guest.locale,
    firstName: guest.firstName,
    startsAt: ctx.startsAt,
    venueName: ctx.venue.name,
    address: ctx.venue.address,
    mapsUrl: mapsUrl(ctx.venue.name, ctx.venue.address),
    transit: venueTransit(ctx.venue.name, guest.locale),
    groupNumber: guest.groupNumber ?? group?.number ?? null,
    picks: ctx.picks.map((pick) => pick.name),
    tableUrl: await tablePageUrl(bookingId, guest.locale),
  });
  return { ...mail, from: FROM };
}

/**
 * A seat that came free on a full Sunday because its guest moved (seat-move.ts),
 * a week or more ahead: the Sunday is open again on the site, and the people on
 * its waitlist who fit hear it, with the Sunday's own page. Full price.
 */
export async function announceMovedSeat(eventId: string, now: Date = new Date()): Promise<number> {
  const [event] = await getDb().select().from(events).where(eq(events.id, eventId)).limit(1);
  if (!event || event.workflowStatus !== "published" || event.startsAt.getTime() <= now.getTime()) return 0;
  const place = await placeOf(event);
  const fullPriceCents = resolveSeatPriceCents({ eventPriceCents: event.priceCents, isJouwTafel: isJouwTafelType(event.experienceType) });
  let sent = 0;
  for (const person of await fittingPeople({ groupId: null }, event)) {
    const path = sundaySocialDatePath(person.locale, { city: event.city, startsAt: event.startsAt });
    if (!path) continue;
    const mail = seatOfferMail({
      member: await memberSeatIncluded(person.email, event.startsAt),
      locale: person.locale,
      firstName: person.firstName,
      city: event.city,
      place,
      startsAt: event.startsAt,
      url: `${getSiteUrl().replace(/\/$/, "")}${path}`,
      now,
      fullPriceCents,
    });
    if (await sendSundayMail(person.email, { ...mail, from: FROM }).catch(() => null)) sent++;
  }
  return sent;
}
