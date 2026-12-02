import { tablePageUrl } from "@/lib/table-page";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/db/index";
import {
  bookings,
  customerActivities,
  customers,
  deletedAccounts,
  eventNotifySignups,
  events,
  inviteDeclines,
  invitePrefChanges,
  inviteSends,
  inviteSubscribers,
  jouwTafelGuests,
  sundayTableSignups,
  waitlistSignups,
} from "@/db/schema";
import { emailHash } from "@/lib/auth/deleted-accounts";
import { invitesOffFor, setInvitesOn } from "@/lib/invites/mail-switch";
import { reservationCode } from "@/lib/booking-display";
import { normalizeEmail } from "@/lib/customers/normalize";
import { upsertCustomerFromEmail } from "@/lib/customers/upsert";
import { CAMPAIGN_UNSUBSCRIBED_TAG } from "@/lib/email/campaign-mail";
import { canMemberCancelSeat } from "@/lib/membership/logic";
import { loadRescheduleCandidates, rescheduleOption, type RescheduleOption } from "@/lib/jouw-tafel/reschedule-server";
import { JOUW_TAFEL_TYPE } from "@/lib/event-concepts";

// Server side of the "Jouw tafel" settings page: reservations, the mail
// switch and deleting an account. Only ever for the signed-in person's own
// email.

export type MemberBooking = {
  id: string;
  eventId: string;
  code: string;
  city: string;
  startsAt: string;
  seats: number;
  /** Null for a Sunday Table, else the experience's name (NL, EN). */
  name: { nl: string; en: string } | null;
  /** A member's booking (own seat included). */
  isMemberSeat: boolean;
  /** A paid guest seat comes with it (not refunded when cancelled). */
  withPaidGuest: boolean;
  /** The member can still cancel it (until 7 days before). */
  cancellable: boolean;
  /** "Verzetten naar de volgende zondag" for an upcoming Sunday Table seat;
   * null when it does not apply. */
  reschedule: RescheduleOption | null;
  /** The bar, once the location mail for this Sunday went out; else null. */
  venue?: { name: string; address: string | null } | null;
  /** The table page (group, tablemates, picks), once the bar is known. */
  tablePath?: string | null;
};

/**
 * Paid, still active bookings for this person (by customer or email),
 * soonest first. A booking that was moved to another date shows up as its
 * new booking (the old one is "transferred").
 */
export async function getMemberBookings(email: string): Promise<{ upcoming: MemberBooking[]; past: MemberBooking[] }> {
  if (!isDbConfigured()) return { upcoming: [], past: [] };
  const normalized = normalizeEmail(email);
  const db = getDb();
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.emailNormalized, normalized))
    .limit(1);
  const rows = await db
    .select({
      id: bookings.id,
      seats: bookings.seats,
      city: events.city,
      startsAt: events.startsAt,
      experienceType: events.experienceType,
      nameNl: events.nameNl,
      nameEn: events.nameEn,
      membershipId: bookings.membershipId,
      amountCents: bookings.amountCents,
      eventId: events.id,
    })
    .from(bookings)
    .innerJoin(events, eq(bookings.eventId, events.id))
    .where(
      and(
        eq(bookings.paymentStatus, "paid"),
        eq(bookings.lifecycleStatus, "active"),
        customer
          ? or(eq(bookings.customerId, customer.id), sql`lower(${bookings.email}) = ${normalized}`)
          : sql`lower(${bookings.email}) = ${normalized}`,
      ),
    )
    .orderBy(events.startsAt);
  const now = Date.now();
  const candidates = rows.some((r) => r.experienceType === JOUW_TAFEL_TYPE && r.startsAt.getTime() >= now)
    ? await loadRescheduleCandidates()
    : [];
  const all: MemberBooking[] = rows.map((r) => ({
    id: r.id,
    eventId: r.eventId,
    code: reservationCode(r.id),
    city: r.city,
    startsAt: r.startsAt.toISOString(),
    seats: r.seats,
    name: r.experienceType === JOUW_TAFEL_TYPE ? null : { nl: r.nameNl, en: r.nameEn },
    isMemberSeat: Boolean(r.membershipId),
    withPaidGuest: Boolean(r.membershipId) && r.seats > 1 && r.amountCents > 0,
    cancellable: Boolean(r.membershipId) && canMemberCancelSeat(r.startsAt, now),
    reschedule:
      r.experienceType === JOUW_TAFEL_TYPE && r.startsAt.getTime() >= now && !r.membershipId
        ? rescheduleOption({ id: r.eventId, city: r.city, nameNl: r.nameNl, startsAt: r.startsAt }, r.seats, candidates, now)
        : null,
  }));
  const upcoming = all.filter((b) => new Date(b.startsAt).getTime() >= now);
  const revealed = await revealedVenues(upcoming.map((b) => b.id)).catch(() => new Map<string, { name: string; address: string | null }>());
  for (const b of upcoming) {
    const venue = revealed.get(b.id) ?? null;
    b.venue = venue;
    // Always: the table page is also where they pass their seat on.
    b.tablePath = await tablePageUrl(b.id, "nl", "").catch(() => null);
  }
  return {
    upcoming,
    past: all.filter((b) => new Date(b.startsAt).getTime() < now).reverse(),
  };
}

/**
 * Per booking: its bar (the group's, else the Sunday's first), but only once
 * the location mail for that Sunday has gone out to someone, so the account
 * never tells the location before the mail does.
 */
async function revealedVenues(bookingIds: string[]): Promise<Map<string, { name: string; address: string | null }>> {
  const out = new Map<string, { name: string; address: string | null }>();
  if (bookingIds.length === 0) return out;
  const rows = (await getDb().execute(sql`
    select b.id, coalesce(gv.name, fv.name) as name, coalesce(gv.address, fv.address) as address
    from bookings b
    join events e on e.id = b.event_id
    left join event_groups g on g.id = b.group_id
    left join venues gv on gv.id = g.venue_id
    left join lateral (
      select v.name, v.address from event_venues ev join venues v on v.id = ev.venue_id
      where ev.event_id = e.id order by ev.position limit 1
    ) fv on true
    where b.id in (${sql.join(bookingIds.map((id) => sql`${id}::uuid`), sql`, `)})
      and exists (
        select 1 from bookings ob join email_log l on l.email_normalized = lower(trim(ob.email))
        where ob.event_id = e.id and l.sent_at > e.starts_at - interval '14 days' and l.sent_at < e.starts_at
          and (l.subject ilike '%locatie%' or l.subject ilike '%location%' or l.subject ilike '%je Sunday Social bij%'
            or l.subject ilike '%your Sunday Social at%' or l.subject ilike '%volgende week zondag%' or l.subject ilike '%next sunday at%'
            or l.subject ilike 'aanstaande zondag bij%' or l.subject ilike 'this sunday at%')
      )`)) as unknown as Array<{ id: string; name: string | null; address: string | null }>;
  for (const r of rows) if (r.name) out.set(r.id, { name: r.name, address: r.address });
  return out;
}

// ---------------------------------------------------------------- mail switch

/**
 * "Mail me over nieuwe tafels in mijn steden". Off is the same "afgemeld"
 * tag on the customer that the admin campaign mails already skip; the
 * Sunday Table waitlist invites skip it too (getWaitlistInviteCandidates).
 * On by default.
 */
/** The upcoming tables this person has a seat at: event id to seats. */
export async function getBookedSeats(email: string): Promise<Record<string, number>> {
  const { upcoming } = await getMemberBookings(email);
  const out: Record<string, number> = {};
  for (const b of upcoming) out[b.eventId] = (out[b.eventId] ?? 0) + b.seats;
  return out;
}

export async function getTableMailsOn(email: string): Promise<boolean> {
  if (!isDbConfigured()) return true;
  const [customer] = await getDb()
    .select({ tags: customers.tags })
    .from(customers)
    .where(eq(customers.emailNormalized, normalizeEmail(email)))
    .limit(1);
  if (hasUnsubscribedTag(customer?.tags)) return false;
  // Also off after the unsubscribe link in an invite (every city on "none").
  return !(await invitesOffFor(email));
}

export async function setTableMailsOn(input: {
  email: string;
  on: boolean;
  locale: "nl" | "en";
  name?: string;
}): Promise<void> {
  const db = getDb();
  const { id } = await upsertCustomerFromEmail({
    email: input.email,
    language: input.locale,
    customerName: input.name,
  });
  const [row] = await db.select({ tags: customers.tags }).from(customers).where(eq(customers.id, id)).limit(1);
  const others = (row?.tags ?? []).filter((t) => !isUnsubscribedTag(t));
  const tags = input.on ? others : [...others, CAMPAIGN_UNSUBSCRIBED_TAG];
  await db.update(customers).set({ tags, updatedAt: new Date() }).where(eq(customers.id, id));
  // The automatic invites read the city settings, not this tag.
  await setInvitesOn(input.email, input.on);
}

function isUnsubscribedTag(tag: unknown): boolean {
  return typeof tag === "string" && tag.trim().toLowerCase() === CAMPAIGN_UNSUBSCRIBED_TAG;
}

function hasUnsubscribedTag(tags: unknown): boolean {
  return Array.isArray(tags) && tags.some(isUnsubscribedTag);
}

/** Emails (lowercased) that switched table mails off. */
export async function unsubscribedEmails(): Promise<Set<string>> {
  if (!isDbConfigured()) return new Set();
  const rows = await getDb()
    .select({ email: customers.emailNormalized })
    .from(customers)
    .where(sql`${customers.tags} @> ${JSON.stringify([CAMPAIGN_UNSUBSCRIBED_TAG])}::jsonb`);
  return new Set(rows.map((r) => r.email));
}

// ---------------------------------------------------------------- delete

/**
 * Deletes this person's account data, as the privacy policy says ("Laat je
 * je account verwijderen, dan verwijderen wij die gegevens ... behalve wat
 * wij wettelijk moeten bewaren"):
 * - waitlist rows (their invites go with them) and "houd me op de hoogte"
 *   rows: deleted;
 * - the customer profile (CRM: name, tags, notes, stats) and its activity
 *   log: deleted;
 * - quiz answers kept as a guest, invite city settings, settings changes,
 *   "kan niet" answers and planned invites: deleted;
 * - bookings (order and invoice data, kept for the fiscal retention period)
 *   and Sunday Table attendance rows: kept, but unlinked from the deleted
 *   customer;
 * - a sha256 of the email and the moment go into deleted_accounts, so the
 *   nightly account job and the invites don't pick them up again from the
 *   bookings we keep (see deletedBefore).
 * The auth user and its quiz answers are deleted by the caller.
 */
export async function deleteMemberData(email: string): Promise<void> {
  if (!isDbConfigured()) return;
  const normalized = normalizeEmail(email);
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(waitlistSignups).where(sql`lower(${waitlistSignups.email}) = ${normalized}`);
    await tx.delete(eventNotifySignups).where(sql`lower(${eventNotifySignups.email}) = ${normalized}`);
    await tx.delete(jouwTafelGuests).where(sql`lower(${jouwTafelGuests.email}) = ${normalized}`);
    await tx.delete(inviteSubscribers).where(eq(inviteSubscribers.emailNormalized, normalized));
    await tx.delete(invitePrefChanges).where(eq(invitePrefChanges.emailNormalized, normalized));
    await tx.delete(inviteDeclines).where(eq(inviteDeclines.emailNormalized, normalized));
    await tx
      .update(inviteSends)
      .set({ status: "skipped", skipReason: "account verwijderd" })
      .where(and(eq(inviteSends.emailNormalized, normalized), eq(inviteSends.status, "queued")));
    await tx
      .insert(deletedAccounts)
      .values({ emailHash: emailHash(normalized) })
      .onConflictDoUpdate({ target: deletedAccounts.emailHash, set: { deletedAt: new Date() } });
    const found = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.emailNormalized, normalized));
    const ids = found.map((c) => c.id);
    if (ids.length === 0) return;
    await tx.update(bookings).set({ customerId: null }).where(inArray(bookings.customerId, ids));
    await tx
      .update(sundayTableSignups)
      .set({ customerId: null, userId: null })
      .where(inArray(sundayTableSignups.customerId, ids));
    await tx.update(waitlistSignups).set({ customerId: null }).where(inArray(waitlistSignups.customerId, ids));
    await tx.delete(customerActivities).where(inArray(customerActivities.customerId, ids));
    await tx.delete(customers).where(inArray(customers.id, ids));
  });
}
