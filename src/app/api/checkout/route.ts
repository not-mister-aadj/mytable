import { claimSeatOffer, holdSeatOffer, loadSeatOffer, seatOfferRoom } from "@/lib/seat-offer";
import { NextResponse } from "next/server";
import { readAttribution } from "@/lib/analytics/attribution-server";
import { cookies } from "next/headers";
import { MAKER_FREE_SEAT_EVENT, MAKER_HALF_SEAT_EVENT, referralAtCheckout, secondVisitOffer } from "@/lib/makers/server";
import { MAKER_COOKIE } from "@/lib/makers/shared";
import { eq } from "drizzle-orm";
import { bookingEvents, bookings, events } from "@/db/schema";
import { getDb, isDbConfigured } from "@/db/index";
import { getSiteUrl } from "@/lib/env";
import { onBookingCreated, onCheckoutStarted } from "@/lib/customers/hooks";
import {
  sendMetaCapiInitiateCheckout,
} from "@/lib/analytics/metaCapi";
import { splitPersonName } from "@/lib/analytics/metaCapiClient";
import { parseMetaTrackingContext } from "@/lib/analytics/metaApiContext";
import {
  metaUserDataFromRequest,
  withRequestClientHints,
} from "@/lib/analytics/metaCapiContext";
import { captureServerEvent } from "@/lib/posthog/server";
import { PostHogEvents } from "@/lib/posthog/events";
import { isEventClosedForBooking } from "@/lib/event-visibility";
import { MIN_ONBOARDING_AGE, ageFromBirthDate, isAtLeastMinAge } from "@/lib/member-onboarding";
import { QUIZ_METADATA_KEY, sanitizeQuizState } from "@/lib/jouw-tafel/quiz-logic";
import { isEmailFrozen } from "@/lib/customers/freeze";
import { FROZEN_ERROR_CODE, frozenMessage } from "@/lib/customers/freeze-logic";
import {
  communicationLocale,
  isEnglishOpenForSundayTable,
  isTableLanguagePreference,
} from "@/lib/booking-table-language";
import {
  computeTierPrice,
  isBookingTier,
  MIN_BOOKING_SEATS,
  resolveSeatsForTier,
  resolveSundayTableSeats,
  seatingForTier,
  tierForSeats,
} from "@/lib/booking-tiers";
import {
  MEDIA_MARKETING_CONSENT_EVENT,
  MEDIA_MARKETING_CONSENT_VERSION,
} from "@/lib/media-marketing-consent";
import {
  ensurePriorityListSignup,
  PRIORITY_LIST_OPT_IN_EVENT,
} from "@/lib/priority-list-enrollment";
import { checkoutExpiresAt, getStripe, getCheckoutPaymentMethodTypes, isStripeConfigured } from "@/lib/stripe";
import { captureCriticalError } from "@/lib/sentry/critical";
import type { Locale } from "@/i18n/config";
import { getMemberUser } from "@/lib/member-auth";
import { getRunningMembershipByEmail, getRunningMembershipForUser, membershipSnapshot } from "@/lib/membership/data";
import {
  earlyAccessAllows,
  memberBookingDecision,
  type MemberBookingDecision,
} from "@/lib/membership/logic";
import { MEMBERSHIP_AT_BOOKING, MEMBERSHIP_AT_BOOKING_PLAN, MEMBERSHIP_OPEN } from "@/lib/membership/plans";
import { bookAsMember } from "@/lib/membership/member-checkout";
import { canPickVenue } from "@/lib/partner-venues";
import { createMembershipCheckout } from "@/lib/membership/checkout";
import { accountIdForEmail } from "@/lib/membership/offer";

/** "zondag 25 oktober 14:00" for the early-access message. */
function openFromLabel(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "nl-NL", {
    timeZone: "Europe/Amsterdam",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
import { JOUW_TAFEL_CHECKOUT_SOURCE, bookingOpensOverride, isClosedEmpty, jouwTafelBookingWindow, memberBookingOpensAt, resolveSeatPriceCents } from "@/lib/jouw-tafel/logic";
import { isJouwTafelType, isSharedTableType, isSundaySocialType } from "@/lib/event-concepts";
import { blockedEmailTypo } from "@/lib/email-typo";

const rateLimit = new Map<string, { count: number; reset: number }>();

function checkRateLimit(key: string, max = 10, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = rateLimit.get(key);
  if (!entry || entry.reset < now) {
    rateLimit.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count += 1;
  return true;
}

/** Keeps only known attribution keys with short string values, so the
 * `checkout_utm` booking event can't be filled with arbitrary client data. */
function cleanAttribution(
  raw: unknown,
): Partial<Record<"utm_source" | "utm_medium" | "utm_campaign" | "utm_content" | "ref", string>> {
  if (!raw || typeof raw !== "object") return {};
  const out: Partial<Record<"utm_source" | "utm_medium" | "utm_campaign" | "utm_content" | "ref", string>> = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "ref"] as const) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 100);
  }
  return out;
}

/** A maker's link in the cookie: the new customer is theirs (first link wins).
 * Never blocks a checkout. */
async function makerReferralFor(email: string) {
  try {
    const code = (await cookies()).get(MAKER_COOKIE)?.value;
    return code ? await referralAtCheckout({ email, code }) : null;
  } catch (error) {
    console.error("[checkout] maker referral failed", error);
    return null;
  }
}

export async function POST(request: Request) {
  if (!isDbConfigured() || !isStripeConfigured()) {
    return NextResponse.json(
      { error: "Betalingen zijn nog niet geconfigureerd." },
      { status: 503 },
    );
  }

  const ip = request.headers.get("x-forwarded-for") ?? "unknown";
  if (!checkRateLimit(`checkout:${ip}`)) {
    return NextResponse.json({ error: "Te veel verzoeken." }, { status: 429 });
  }

  let body: {
    eventId?: string;
    /** The link from "Er is een plek vrij" (seat-offer.ts): one seat on a full Sunday. */
    /** "Laat je tafelvrienden weten dat je komt", when it was shown. */
    tellFriends?: boolean;
    seatOffer?: string;
    /** The reserved bar a member picked (Sunday Social). */
    preferredVenueId?: string;
    seats?: number;
    pricingTier?: string;
    email?: string;
    name?: string;
    locale?: string;
    dietaryNotes?: string;
    seatingPreference?: string;
    tableLanguagePreference?: string;
    /** Sunday Social: the booker's date of birth (YYYY-MM-DD), only to
     * check 18+. Not stored; the booking only records that it was checked. */
    birthDate?: string;
    agePreference?: string;
    /** Sunday Social: "single" (this Sunday, one seat) or "monthly" (the
     * membership, with this Sunday's seat in it). */
    plan?: string;
    /** The page the booking card is on, to come back to from Stripe. */
    returnPath?: string;
    joinPriorityList?: boolean;
    affiliateCode?: string;
    referralCode?: string;
    fromSundayTable?: boolean;
    /** "jouw-tafel" from the funnel: its own seat price (see
     * resolveSeatPriceCents). Anything else: the event's price. */
    source?: string;
    utm?: {
      utm_source?: string;
      utm_medium?: string;
      utm_campaign?: string;
      utm_content?: string;
      ref?: string;
    };
    meta?: {
      fbp?: string;
      fbc?: string;
      eventSourceUrl?: string;
    };
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ongeldig verzoek." }, { status: 400 });
  }

  const eventId = body.eventId?.trim();
  const email = body.email?.trim().toLowerCase();
  const customerName = body.name?.trim();
  const locale = (body.locale === "en" ? "en" : "nl") as Locale;

  if (!eventId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId) || !email || !email.includes("@")) {
    return NextResponse.json(
      { error: "Event en geldig e-mailadres zijn verplicht." },
      { status: 400 },
    );
  }

  const emailFix = blockedEmailTypo(email);
  if (emailFix) {
    return NextResponse.json(
      { error: locale === "en" ? `Check your email address: did you mean ${emailFix}?` : `Check je e-mailadres: bedoel je ${emailFix}?`, emailFix },
      { status: 400 },
    );
  }

  if (!customerName) {
    return NextResponse.json(
      {
        error:
          locale === "en" ? "Name is required." : "Naam is verplicht.",
      },
      { status: 400 },
    );
  }

  const tableLanguagePreference = isTableLanguagePreference(
    body.tableLanguagePreference,
  )
    ? body.tableLanguagePreference
    : "both_fine";
  // Mails and pages follow the table-language answer, not the site language.
  const bookingLocale = communicationLocale(body.tableLanguagePreference, locale);

  if (!checkRateLimit(`checkout:event:${eventId}:${email}`, 5, 300_000)) {
    return NextResponse.json({ error: "Te veel pogingen." }, { status: 429 });
  }

  const db = getDb();
  const [event] = await db
    .select()
    .from(events)
    .where(eq(events.id, eventId))
    .limit(1);

  if (!event || event.workflowStatus !== "published") {
    return NextResponse.json({ error: "Tafel niet beschikbaar." }, { status: 404 });
  }

  // Shown in the agenda but not on sale yet: the date page offers "notify
  // me" instead of a ticket, and a direct request must not get round that.
  if (event.extras?.comingSoon) {
    return NextResponse.json(
      {
        error:
          locale === "en"
            ? "Tickets for this table are not on sale yet."
            : "Aanmelden voor deze tafel is nog niet open.",
      },
      { status: 409 },
    );
  }

  // A seat that came free after a cancellation, offered to this person by
  // mail: the Sunday is full for everyone else, so the seat checks below are
  // answered by the offer. Also past the usual close 48 hours before: these
  // seats come free in the last days, and the offer has its own limit.
  const seatOffer = typeof body.seatOffer === "string" && body.seatOffer ? await loadSeatOffer(body.seatOffer) : null;
  if (body.seatOffer && (!seatOffer || seatOffer.event.id !== event.id || seatOffer.email !== email || seatOffer.state !== "open")) {
    return NextResponse.json(
      {
        code: "offer_gone",
        error: locale === "en" ? "This seat has just been taken." : "Deze plek is net vergeven.",
      },
      { status: 409 },
    );
  }

  if (!seatOffer && isEventClosedForBooking(event.startsAt)) {
    return NextResponse.json(
      {
        error:
          locale === "en" ? "Bookings closed." : "Boekingen gesloten.",
      },
      { status: 409 },
    );
  }

  // Sunday Social and the "Jouw tafel" Sunday Table seat strangers at one
  // shared table (max 2 tickets, no "bring your own party" minimum).
  // Everything else keeps the existing tier system (min 2, own-table
  // bookings). Memberships and the €15 seat belong to Sunday Table only.
  const isSundayTable = isSharedTableType(event.experienceType);
  const isJouwTafel = isJouwTafelType(event.experienceType);

  // Sunday Social is 18+: the date page asks for a date of birth. Only the
  // legal age is checked here, never the table's own age group. A series
  // table booked from that same date page sends one too, so it is checked
  // as well (the quiz asked the birth date before).
  const isSundaySocial = isSundaySocialType(event.experienceType);
  const birthDateSent = typeof body.birthDate === "string" && body.birthDate.trim() !== "";
  // "Aan tafel met": people around my age, or all ages. The booking card
  // asks it for every Sunday Social; an older page may not send it.
  const agePreference = body.agePreference === "similar" || body.agePreference === "any" ? body.agePreference : null;
  if ((isSundaySocial || (isJouwTafel && birthDateSent)) && !isAtLeastMinAge(body.birthDate)) {
    return NextResponse.json(
      {
        code: "under_age",
        error:
          locale === "en"
            ? "You need to be 18 or older to book."
            : "Om te boeken moet je 18 jaar of ouder zijn.",
      },
      { status: 400 },
    );
  }

  // The date page only offers a ticket for "English" on tables that can seat
  // English speakers. Guard it here too, so nobody who only speaks English
  // ends up at a Dutch-speaking table. Not for the jouw-tafel funnel: there
  // everyone can always book, and tables are matched by hand afterwards.
  if (
    isSundaySocialType(event.experienceType) &&
    !isEnglishOpenForSundayTable(event.id) &&
    tableLanguagePreference === "prefer_english"
  ) {
    return NextResponse.json(
      {
        error:
          locale === "en"
            ? "This table is held in Dutch. English-speaking tables are coming soon."
            : "Deze tafel is in het Nederlands. Engelstalige tafels komen binnenkort.",
      },
      { status: 400 },
    );
  }

  // Members (every Sunday Social): own seat included, a guest at the member
  // price (or free, once every 3 months), and they book 48 hours before
  // the table opens for everyone.
  let memberDecision: MemberBookingDecision = { kind: "non_member" };
  let runningMembership: Awaited<ReturnType<typeof getRunningMembershipForUser>> = null;
  const signedInUser = isSundayTable ? await getMemberUser() : null;
  if (signedInUser?.email) {
    runningMembership = await getRunningMembershipForUser(signedInUser.id);
    memberDecision = memberBookingDecision(membershipSnapshot(runningMembership), event.startsAt);
  }

  // A member with a seat offer. The mail went to their own address and the
  // link is theirs alone, so the seat in their membership is booked here
  // without a log-in. The Sunday is full: room is made first, and taken back
  // when the booking does not go through.
  if (seatOffer && isSundayTable) {
    const theirMembership = runningMembership ?? (await getRunningMembershipByEmail(email).catch(() => null));
    if (theirMembership && memberBookingDecision(membershipSnapshot(theirMembership), event.startsAt).kind === "included") {
      const gone = () =>
        NextResponse.json({ code: "offer_gone", error: locale === "en" ? "This seat has just been taken." : "Deze plek is net vergeven." }, { status: 409 });
      if (!(await holdSeatOffer(seatOffer.releaseId, email))) return gone();
      await seatOfferRoom(event.id, 1);
      try {
        const result = await bookAsMember({
          event: { ...event, capacity: event.capacity + 1 },
          membership: theirMembership,
          email,
          name: customerName,
          seats: 1,
          locale,
          bookingLocale,
          dietaryNotes: body.dietaryNotes?.trim() || null,
          tableLanguagePreference,
          birthDate: birthDateSent ? String(body.birthDate).trim() : null,
          agePreference,
        });
        if (result.kind === "booked" && (await claimSeatOffer(seatOffer.releaseId, result.bookingId, { roomMade: true }))) {
          return NextResponse.json({ booked: true, bookingId: result.bookingId, code: result.code });
        }
        await seatOfferRoom(event.id, -1);
        if (result.kind === "error") {
          const messages = {
            already_booked: locale === "en" ? "You already have a seat at this table." : "Je hebt al een plek aan deze tafel.",
            full: locale === "en" ? "This seat has just been taken." : "Deze plek is net vergeven.",
            checkout_failed: locale === "en" ? "Reserving failed." : "Reserveren mislukt.",
            max_upcoming:
              locale === "en"
                ? "You already have 2 Sundays booked. After your next Sunday you can choose a new one."
                : "Je hebt al 2 zondagen geboekt. Na je volgende zondag kun je weer een nieuwe kiezen.",
          };
          return NextResponse.json({ code: result.code, error: messages[result.code] }, { status: result.status });
        }
        return gone();
      } catch (error) {
        await seatOfferRoom(event.id, -1).catch(() => undefined);
        console.error("[checkout] member seat offer failed", error);
        return NextResponse.json({ error: locale === "en" ? "Reserving failed." : "Reserveren mislukt." }, { status: 500 });
      }
    }
  }

  // The address of a member, typed by someone who is not signed in as that
  // member: never charged for a seat the membership includes. They log in
  // first (the address alone books nothing, or anyone could book in a
  // member's name).
  if (isSundayTable && memberDecision.kind === "non_member" && signedInUser?.email?.trim().toLowerCase() !== email) {
    const theirs = membershipSnapshot(await getRunningMembershipByEmail(email).catch(() => null));
    if (theirs && memberBookingDecision(theirs, event.startsAt).kind !== "non_member") {
      return NextResponse.json(
        {
          code: "member_login",
          error:
            locale === "en"
              ? "You are a club member. Log in to reserve your seat without paying."
              : "Je bent club member. Log in om je plek zonder te betalen te reserveren.",
        },
        { status: 409 },
      );
    }
  }

  // A series table opens 4 weeks before its date, and for a member 48
  // hours before that.
  const bookingWindow = isJouwTafel ? jouwTafelBookingWindow(event.startsAt, bookingOpensOverride(event.extras)) : null;
  const opensForThisPerson =
    bookingWindow && memberDecision.kind === "included"
      ? memberBookingOpensAt(event.startsAt, bookingOpensOverride(event.extras))
      : bookingWindow?.membersFrom ?? null;
  if (bookingWindow && opensForThisPerson && Date.now() < opensForThisPerson.getTime()) {
    return NextResponse.json(
      {
        code: "not_open",
        until: bookingWindow.membersFrom.toISOString(),
        error:
          locale === "en"
            ? `You can book this table from ${openFromLabel(bookingWindow.membersFrom, locale)}.`
            : `Je kunt deze tafel boeken vanaf ${openFromLabel(bookingWindow.membersFrom, locale)}.`,
      },
      { status: 409 },
    );
  }
  // A Sunday Table nobody booked 14 days before is closed. The message is
  // the same as for a full table: nobody learns which of the two it is.
  if (!seatOffer && isJouwTafel && isClosedEmpty({ ...event, bookingOpensAt: bookingOpensOverride(event.extras) })) {
    return NextResponse.json(
      {
        code: "full",
        error:
          locale === "en"
            ? "This table can no longer be booked. Choose another Sunday."
            : "Deze tafel is niet meer te boeken. Kies een andere zondag.",
      },
      { status: 409 },
    );
  }
  // A stored members_only_until only counts while the membership is offered.
  const storedMembersOnly = MEMBERSHIP_OPEN ? event.membersOnlyUntil : null;
  const membersOnlyUntil = bookingWindow
    ? new Date(Math.max(storedMembersOnly?.getTime() ?? 0, bookingWindow.everyoneFrom.getTime()))
    : event.membersOnlyUntil;


  // An account on hold (a disputed payment) books nothing, also not with a
  // membership, until an admin releases it.
  if ((await isEmailFrozen(email)) || (await isEmailFrozen(signedInUser?.email))) {
    return NextResponse.json({ code: FROZEN_ERROR_CODE, error: frozenMessage(locale) }, { status: 403 });
  }

  if (isSundayTable && memberDecision.kind === "blocked") {
    return NextResponse.json(
      {
        code: "member_blocked",
        until: memberDecision.until.toISOString(),
        error:
          locale === "en"
            ? `You can book again from ${openFromLabel(memberDecision.until, locale)}.`
            : `Je kunt weer boeken vanaf ${openFromLabel(memberDecision.until, locale)}.`,
      },
      { status: 409 },
    );
  }
  if (isSundayTable && memberDecision.kind === "past_due") {
    return NextResponse.json(
      {
        code: "member_past_due",
        error:
          locale === "en"
            ? "Your last club membership payment did not go through. Update your payment details in your settings first."
            : "Je laatste betaling voor je club membership is niet gelukt. Werk eerst je betaalgegevens bij in je instellingen.",
      },
      { status: 409 },
    );
  }
  if (isJouwTafel && !earlyAccessAllows(memberDecision, membersOnlyUntil)) {
    return NextResponse.json(
      {
        code: "members_only",
        until: membersOnlyUntil?.toISOString() ?? null,
        error:
          locale === "en"
            ? `You can book this table from ${openFromLabel(membersOnlyUntil!, locale)}.`
            : `Je kunt deze tafel boeken vanaf ${openFromLabel(membersOnlyUntil!, locale)}.`,
      },
      { status: 409 },
    );
  }

  if (isSundayTable && memberDecision.kind === "included" && runningMembership && signedInUser?.email) {
    const memberSeats = resolveSundayTableSeats(Math.max(1, Number(body.seats) || 1), event.capacity - event.spotsSold);
    if (memberSeats === null) {
      return NextResponse.json(
        { error: locale === "en" ? "Not enough seats left." : "Niet genoeg plekken over." },
        { status: 409 },
      );
    }
    // The bar a member picked: only one we reserved for this Sunday, with room.
    const preferredVenueId = typeof body.preferredVenueId === "string" ? body.preferredVenueId.trim() : "";
    if (preferredVenueId && !(await canPickVenue(event.id, preferredVenueId, memberSeats))) {
      return NextResponse.json(
        {
          code: "venue_full",
          error:
            locale === "en"
              ? "That bar is full now. Pick another one."
              : "Die bar zit nu vol. Kies een andere.",
        },
        { status: 409 },
      );
    }
    try {
      const result = await bookAsMember({
        preferredVenueId: preferredVenueId || null,
        event,
        membership: runningMembership,
        email: signedInUser.email.trim().toLowerCase(),
        name: customerName,
        seats: memberSeats === 2 ? 2 : 1,
        locale,
        bookingLocale,
        dietaryNotes: body.dietaryNotes?.trim() || null,
        tableLanguagePreference,
        birthDate: birthDateSent ? String(body.birthDate).trim() : null,
        agePreference,
        returnPath: typeof body.returnPath === "string" ? body.returnPath : null,
      });
      if (result.kind === "booked") {
        return NextResponse.json({ booked: true, bookingId: result.bookingId, code: result.code });
      }
      if (result.kind === "checkout") {
        return NextResponse.json({ url: result.url, bookingId: result.bookingId });
      }
      const messages = {
        already_booked: locale === "en" ? "You already have a seat at this table." : "Je hebt al een plek aan deze tafel.",
        full: locale === "en" ? "Not enough seats left." : "Niet genoeg plekken over.",
        checkout_failed: locale === "en" ? "Checkout failed." : "Checkout mislukt.",
        max_upcoming:
          locale === "en"
            ? "You already have 2 Sundays booked. After your next Sunday you can choose a new one."
            : "Je hebt al 2 zondagen geboekt. Na je volgende zondag kun je weer een nieuwe kiezen.",
      };
      return NextResponse.json({ code: result.code, error: messages[result.code] }, { status: result.status });
    } catch (error) {
      console.error("[checkout] member booking failed", error);
      captureCriticalError(error, {
        flow: "payment",
        step: "member_booking",
        tags: { event_id: event.id, membership_id: runningMembership.id },
      });
      return NextResponse.json({ error: "Checkout mislukt." }, { status: 500 });
    }
  }

  // "Elke zondag": the membership, paid monthly, with this Sunday's seat in
  // it. One subscription Checkout; the webhook makes the membership and
  // books the seat. The account is made here (sign-in by email code).
  if (isSundayTable && MEMBERSHIP_AT_BOOKING && body.plan === "monthly") {
    const monthlySeats = resolveSundayTableSeats(Math.max(1, Number(body.seats) || 1), event.capacity - event.spotsSold);
    if (monthlySeats === null) {
      return NextResponse.json(
        { error: locale === "en" ? "Not enough seats left." : "Niet genoeg plekken over." },
        { status: 409 },
      );
    }
    const quizBirth = signedInUser
      ? sanitizeQuizState((signedInUser.user_metadata ?? {})[QUIZ_METADATA_KEY]).answers.birthDate
      : undefined;
    const sentBirth = typeof body.birthDate === "string" ? body.birthDate.trim() : "";
    const monthlyBirthDate = [sentBirth, quizBirth ?? ""].find((value) => ageFromBirthDate(value) !== null) ?? null;
    const utm = cleanAttribution(body.utm);
    const attribution = await readAttribution();
    const extraEvents: Array<{ type: string; payload: Record<string, unknown> }> = [
      {
        type: MEDIA_MARKETING_CONSENT_EVENT,
        payload: { version: MEDIA_MARKETING_CONSENT_VERSION, acceptedAt: new Date().toISOString(), locale },
      },
      ...(isSundaySocial ? [{ type: "age_confirmed", payload: { minAge: MIN_ONBOARDING_AGE } }] : []),
      ...(Object.keys(utm).length > 0 || attribution
        ? [{ type: "checkout_utm", payload: { ...utm, ...(attribution ? { attribution } : {}) } }]
        : []),
      { type: "checkout_choice", payload: { plan: "monthly" } },
    ];
    // Through a maker's link: the membership months count for them.
    await makerReferralFor(email);
    try {
      const signedInIsBooker = signedInUser?.email?.trim().toLowerCase() === email;
      const userId = signedInIsBooker && signedInUser ? signedInUser.id : await accountIdForEmail(email);
      const result = await createMembershipCheckout({
        user: { id: userId, email },
        plan: MEMBERSHIP_AT_BOOKING_PLAN,
        locale,
        source: "booking",
        table: {
          eventId: event.id,
          seats: monthlySeats === 2 ? 2 : 1,
          name: customerName,
          dietaryNotes: body.dietaryNotes?.trim() || null,
          tableLanguagePreference,
          locale: bookingLocale,
          birthDate: monthlyBirthDate,
          agePreference,
          events: extraEvents,
        },
        returnPath: typeof body.returnPath === "string" ? body.returnPath : null,
        meta: withRequestClientHints(parseMetaTrackingContext(body.meta), request),
      });
      if (result.ok) {
        void captureServerEvent(email, PostHogEvents.checkoutStarted, {
          event_id: event.id,
          event_slug: event.slug,
          event_type: event.experienceType,
          city: event.city,
          seats: monthlySeats,
          plan: "monthly",
          stripe_session_id: result.sessionId,
          language: locale,
        });
        return NextResponse.json({ url: result.url, bookingId: result.bookingId ?? null });
      }
      const messages = {
        already_member:
          locale === "en"
            ? "You are a club member. Log in to reserve your seat without paying."
            : "Je bent club member. Log in om je plek zonder te betalen te reserveren.",
        table_full: locale === "en" ? "Not enough seats left." : "Niet genoeg plekken over.",
        table_unavailable:
          locale === "en" ? "This table can no longer be booked." : "Deze tafel is niet meer te boeken.",
        checkout_failed: locale === "en" ? "Checkout failed." : "Checkout mislukt.",
      };
      return NextResponse.json(
        { code: result.error === "already_member" ? "member_login" : result.error, error: messages[result.error] },
        { status: result.error === "checkout_failed" ? 500 : 409 },
      );
    } catch (error) {
      console.error("[checkout] monthly checkout failed", error);
      captureCriticalError(error, { flow: "payment", step: "monthly_checkout", tags: { event_id: event.id } });
      return NextResponse.json({ error: "Checkout mislukt." }, { status: 500 });
    }
  }

  const requestedTier = isBookingTier(body.pricingTier)
    ? body.pricingTier
    : tierForSeats(Math.max(1, Number(body.seats) || 1));
  const seatingPreference = isSundayTable
    ? "join_others"
    : seatingForTier(requestedTier);

  const spotsLeft = seatOffer ? 1 : event.capacity - event.spotsSold;

  let seats: number | null;
  let perSeatCents: number;
  let amountCents: number;

  if (isSundayTable) {
    const requestedSeats = seatOffer ? 1 : Math.max(1, Number(body.seats) || 1);
    seats = resolveSundayTableSeats(requestedSeats, spotsLeft);
    perSeatCents = seatOffer
      ? seatOffer.priceCents
      : resolveSeatPriceCents({
          eventPriceCents: event.priceCents,
          isJouwTafel,
        });
    amountCents = seats !== null ? perSeatCents * seats : 0;
  } else {
    const requestedSeats = Math.max(
      MIN_BOOKING_SEATS,
      Number(body.seats) || MIN_BOOKING_SEATS,
    );
    seats = resolveSeatsForTier(requestedTier, requestedSeats, spotsLeft);
    const tierPrice =
      seats !== null
        ? computeTierPrice(requestedTier, seats, {
            perPersonCents: event.priceCents,
          })
        : null;
    perSeatCents = tierPrice?.perPersonCents ?? event.priceCents;
    amountCents = tierPrice?.totalCents ?? 0;
  }

  if (seats === null) {
    return NextResponse.json(
      {
        error: isSundayTable
          ? locale === "en"
            ? "Invalid number of seats (1 or 2)."
            : "Ongeldig aantal plekken (1 of 2)."
          : locale === "en"
            ? `Invalid number of seats (minimum ${MIN_BOOKING_SEATS}).`
            : `Ongeldig aantal plekken (minimaal ${MIN_BOOKING_SEATS}).`,
      },
      { status: 400 },
    );
  }

  if (spotsLeft < seats) {
    return NextResponse.json({ error: "Niet genoeg plekken over." }, { status: 409 });
  }
  // Through a maker's link, someone new brings a friend free the first time.
  const makerReferral = isSundayTable && !seatOffer ? await makerReferralFor(email) : null;
  const makerFreeSeat = Boolean(makerReferral?.freeSeat) && seats === 2;
  if (makerFreeSeat) amountCents = perSeatCents * (seats - 1);
  // Their second visit after coming through a maker: one seat at half price.
  const makerSecond =
    isSundayTable && !seatOffer && !makerFreeSeat ? await secondVisitOffer(email).catch(() => null) : null;
  const halfSeatCents = makerSecond ? Math.round(perSeatCents / 2) : 0;
  if (makerSecond) amountCents = perSeatCents * seats - (perSeatCents - halfSeatCents);
  // Theirs while they pay: the next one from the waitlist hears it is taken.
  if (seatOffer && !(await holdSeatOffer(seatOffer.releaseId, email))) {
    return NextResponse.json(
      { code: "offer_gone", error: locale === "en" ? "This seat has just been taken." : "Deze plek is net vergeven." },
      { status: 409 },
    );
  }
  // Kept with the booking, so tables can be grouped by age: the date the
  // date page asked for, else the quiz answer of the signed-in guest.
  const quizBirthDate = signedInUser
    ? sanitizeQuizState((signedInUser.user_metadata ?? {})[QUIZ_METADATA_KEY]).answers.birthDate
    : undefined;
  const sentBirthDate = typeof body.birthDate === "string" ? body.birthDate.trim() : "";
  const bookingBirthDate =
    [sentBirthDate, quizBirthDate ?? ""].find((value) => ageFromBirthDate(value) !== null) ?? null;
  const [booking] = await db
    .insert(bookings)
    .values({
      eventId: event.id,
      email,
      customerName,
      seats,
      amountCents,
      locale: bookingLocale,
      dietaryNotes: body.dietaryNotes?.trim() || null,
      birthDate: bookingBirthDate,
      agePreference,
      seatingPreference,
      tableLanguagePreference,
      paymentStatus: "pending",
      affiliateCode: body.affiliateCode?.trim().toUpperCase() || null,
      referralCode: body.referralCode?.trim().toUpperCase() || null,
      fromSundayTable: body.fromSundayTable === true,
      // Only sent when the checkbox was shown (they have a mutual like).
      tellFriends: typeof body.tellFriends === "boolean" ? body.tellFriends : null,
    })
    .returning();

  await onBookingCreated({ booking, event });

  if (makerFreeSeat) {
    await db.insert(bookingEvents).values({
      bookingId: booking.id,
      type: MAKER_FREE_SEAT_EVENT,
      payload: { makerId: makerReferral!.makerId, freeCents: perSeatCents },
    });
  }
  if (makerSecond) {
    await db.insert(bookingEvents).values({
      bookingId: booking.id,
      type: MAKER_HALF_SEAT_EVENT,
      payload: { makerId: makerSecond.makerId, halfCents: halfSeatCents },
    });
  }

  await db.insert(bookingEvents).values({
    bookingId: booking.id,
    type: MEDIA_MARKETING_CONSENT_EVENT,
    payload: {
      version: MEDIA_MARKETING_CONSENT_VERSION,
      acceptedAt: new Date().toISOString(),
      locale,
    },
  });

  if (isSundaySocial) {
    await db.insert(bookingEvents).values({
      bookingId: booking.id,
      type: "age_confirmed",
      payload: { minAge: MIN_ONBOARDING_AGE },
    });
  }

  if (isJouwTafel) {
    await db.insert(bookingEvents).values({
      bookingId: booking.id,
      type: "checkout_source",
      payload: { source: JOUW_TAFEL_CHECKOUT_SOURCE, perSeatCents },
    });
  }

  if (typeof body.joinPriorityList === "boolean") {
    await db.insert(bookingEvents).values({
      bookingId: booking.id,
      type: PRIORITY_LIST_OPT_IN_EVENT,
      payload: { optIn: body.joinPriorityList },
    });
  }

  // Enroll immediately (no need to wait for payment).
  // Never block checkout on priority-list issues (schema mismatch, DB hiccups, etc.).
  if (body.joinPriorityList === true) {
    void ensurePriorityListSignup({
      email: booking.email,
      city: event.city,
      locale: booking.locale,
      name: booking.customerName ?? undefined,
      signedUpAt: booking.createdAt,
    }).catch((err) => {
      console.error("[priority-list] enroll at checkout failed", err);
    });
  }

  const utm = cleanAttribution(body.utm);
  const metaContext = parseMetaTrackingContext(body.meta);
  // The attribution cookies add the first visit and the click ids.
  const attribution = await readAttribution();
  if (Object.keys(utm).length > 0 || attribution) {
    await db.insert(bookingEvents).values({
      bookingId: booking.id,
      type: "checkout_utm",
      payload: { ...utm, ...(attribution ? { attribution } : {}) },
    });
  }

  const checkoutMeta = withRequestClientHints(metaContext, request);
  if (
    checkoutMeta.fbp ||
    checkoutMeta.fbc ||
    checkoutMeta.eventSourceUrl ||
    checkoutMeta.clientIpAddress ||
    checkoutMeta.clientUserAgent
  ) {
    await db.insert(bookingEvents).values({
      bookingId: booking.id,
      type: "checkout_meta_context",
      payload: checkoutMeta,
    });
  }

  const nameParts = splitPersonName(booking.customerName);
  void sendMetaCapiInitiateCheckout({
    booking,
    event,
    userData: metaUserDataFromRequest(
      request,
      checkoutMeta,
      booking.email,
      nameParts.firstName,
      {
        lastName: nameParts.lastName,
        city: event.city,
        country: "nl",
      },
    ),
  });

  const stripe = getStripe();
  const siteUrl = getSiteUrl();
  const productName =
    locale === "nl" ? event.nameNl : event.nameEn;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      expires_at: checkoutExpiresAt(),
      customer_email: email,
      locale: locale === "nl" ? "nl" : "en",
      payment_method_types: getCheckoutPaymentMethodTypes(event.currency),
      line_items: [
        ...(makerSecond
          ? [
              {
                quantity: 1,
                price_data: {
                  currency: event.currency.toLowerCase(),
                  unit_amount: halfSeatCents,
                  product_data: {
                    name: `${productName} · ${locale === "en" ? "your second time, half price" : "je tweede keer, halve prijs"}`,
                    description: `${event.city} · MyTable`,
                  },
                },
              },
            ]
          : []),
        ...((makerSecond ? seats - 1 : makerFreeSeat ? seats - 1 : seats) > 0
          ? [
              {
                quantity: makerSecond ? seats - 1 : makerFreeSeat ? seats - 1 : seats,
                price_data: {
                  currency: event.currency.toLowerCase(),
                  unit_amount: perSeatCents,
                  product_data: {
                    // Two seats for the price of one: said in the name Stripe shows.
                    name: makerFreeSeat
                      ? `${productName} · ${locale === "en" ? "2 seats, 1 free" : "2 plekken, 1 gratis"}`
                      : productName,
                    description: `${event.city} · MyTable`,
                  },
                },
              },
            ]
          : []),
      ],
      metadata: {
        booking_id: booking.id,
        event_id: event.id,
        pricing_tier: requestedTier,
        affiliate_code: booking.affiliateCode ?? "",
        from_sunday_table: booking.fromSundayTable ? "1" : "0",
        source: isJouwTafel ? JOUW_TAFEL_CHECKOUT_SOURCE : "site",
        seat_offer: seatOffer?.releaseId ?? "",
      },
      success_url: `${siteUrl}/${locale}/boeking/bevestigd?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/${locale}/boeking/geannuleerd?event=${event.slug}`,
    });

    await db
      .update(bookings)
      .set({ stripeCheckoutSessionId: session.id })
      .where(eq(bookings.id, booking.id));

    const [bookingWithSession] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, booking.id))
      .limit(1);

    if (bookingWithSession) {
      await onCheckoutStarted({
        booking: bookingWithSession,
        event,
        stripeSessionId: session.id,
      });
    }

    void captureServerEvent(email, PostHogEvents.checkoutStarted, {
      event_id: event.id,
      event_slug: event.slug,
      event_type: event.experienceType,
      event_name: productName,
      city: event.city,
      seats,
      total_price: amountCents / 100,
      price_per_seat: perSeatCents / 100,
      pricing_tier: requestedTier,
      stripe_session_id: session.id,
      language: locale,
    });

    if (!session.url) {
      captureCriticalError(new Error("Stripe checkout session missing url"), {
        flow: "payment",
        step: "agenda_checkout",
        tags: { event_id: event.id, booking_id: booking.id },
      });
      return NextResponse.json({ error: "Checkout mislukt." }, { status: 500 });
    }

    return NextResponse.json({ url: session.url, bookingId: booking.id });
  } catch (error) {
    console.error("[checkout] stripe session create failed", error);
    captureCriticalError(error, {
      flow: "payment",
      step: "agenda_checkout",
      tags: { event_id: event.id, booking_id: booking.id },
    });
    return NextResponse.json({ error: "Checkout mislukt." }, { status: 500 });
  }
}
