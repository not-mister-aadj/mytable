import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { personConcepts, type SignupConcept } from "@/lib/signup-concept";
import { getDb } from "@/db/index";
import { getLoggedEmailsFor, type EmailDeliveryState, type LoggedEmail } from "@/lib/email/email-log";
import { customerActivities, waitlistSignups } from "@/db/schema";
import { customerDisplayName } from "@/lib/customers/normalize";
import { CustomerActivityTypes } from "@/lib/customers/types";
import {
  parseWaitlistAnswers,
  type WaitlistAnswers,
} from "@/lib/waitlist-answers";

/**
 * Extra sections for the admin customer profile: waitlist answers, sent
 * mails and who they shared an event with. Kept apart from
 * admin-customers-data.ts so the list and the profile can change separately.
 */

export type CustomerWaitlistSignup = {
  city: string;
  source: string;
  createdAt: string;
};

export type CustomerWaitlistAnswers = {
  /** Every waitlist row (one per city), oldest first. */
  signups: CustomerWaitlistSignup[];
  /** Latest non-empty questionnaire, null when never filled in. */
  answers: WaitlistAnswers | null;
  answeredAt: string | null;
  /** A/B concept of their first sign-up, null without one. */
  concept: SignupConcept | null;
  hasAccount: boolean;
};

/** Waitlist rows linked by customer id, or by email for older rows. */
export async function getCustomerWaitlistAnswers(
  customerId: string,
  email: string,
): Promise<CustomerWaitlistAnswers> {
  const db = getDb();
  const rows = await db
    .select({
      city: waitlistSignups.city,
      source: waitlistSignups.source,
      preferences: waitlistSignups.preferences,
      createdAt: waitlistSignups.createdAt,
    })
    .from(waitlistSignups)
    .where(
      or(
        eq(waitlistSignups.customerId, customerId),
        sql`lower(${waitlistSignups.email}) = ${email.trim().toLowerCase()}`,
      ),
    )
    .orderBy(asc(waitlistSignups.createdAt));

  let answers: WaitlistAnswers | null = null;
  let answeredAt: string | null = null;
  for (const row of rows) {
    const parsed = parseWaitlistAnswers(row.preferences);
    // Ordered oldest first, so the last filled-in row wins.
    if (parsed) {
      answers = parsed;
      answeredAt = row.createdAt.toISOString();
    }
  }

  const person = [
    ...personConcepts(
      rows.map((row) => ({
        email,
        source: row.source,
        preferences: row.preferences as Record<string, unknown> | null,
        createdAt: row.createdAt,
      })),
    ).values(),
  ][0];
  return {
    concept: person?.concept ?? null,
    hasAccount: person?.hasAccount ?? false,
    signups: rows.map((row) => ({
      city: row.city,
      source: row.source,
      createdAt: row.createdAt.toISOString(),
    })),
    answers,
    answeredAt,
  };
}

export type CustomerSentEmail = {
  id: string;
  subject: string;
  campaign: string | null;
  createdAt: string;
  /** Set when the mail itself is in email_log, so it can be previewed. */
  logId: string | null;
  kind: string | null;
  /** Delivered / opened / clicked / bounced / spam, for logged mails. */
  delivery: EmailDeliveryState | null;
};

function metadataString(
  metadata: Record<string, unknown> | null,
  keys: string[],
): string | null {
  if (!metadata) return null;
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** Every email_sent activity, newest first (not capped like the timeline). */
/** Every mail this person got: email_log (with preview) plus older activity
 * entries from before the log, newest first. */
export async function getCustomerSentEmails(
  customerId: string,
  email: string,
): Promise<CustomerSentEmail[]> {
  const logged = (await getLoggedEmailsFor([{ email, customerId }]).catch(() => ({ of: () => [] as LoggedEmail[] }))).of({ email, customerId });
  const fromLog: CustomerSentEmail[] = logged.map((mail: LoggedEmail) => ({
    id: mail.id,
    subject: mail.subject,
    campaign: null,
    createdAt: mail.sentAt,
    logId: mail.id,
    kind: mail.kind,
    delivery: { lastEvent: mail.lastEvent, openCount: mail.openCount, clickCount: mail.clickCount },
  }));
  // An activity for a mail that is also in the log (same subject, within ten
  // minutes) is the same mail: keep the logged one.
  const older = (await getCustomerActivityEmails(customerId)).filter(
    (activity) =>
      !fromLog.some(
        (mail) =>
          mail.subject === activity.subject &&
          Math.abs(new Date(mail.createdAt).getTime() - new Date(activity.createdAt).getTime()) < 10 * 60 * 1000,
      ),
  );
  return [...fromLog, ...older].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function getCustomerActivityEmails(customerId: string): Promise<CustomerSentEmail[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(customerActivities)
    .where(
      and(
        eq(customerActivities.customerId, customerId),
        eq(customerActivities.type, CustomerActivityTypes.emailSent),
      ),
    )
    .orderBy(desc(customerActivities.createdAt));

  return rows.map((row) => ({
    id: row.id,
    // onEmailSent stores the subject as description, with a generic title.
    subject:
      row.description?.trim() ||
      metadataString(row.metadata, ["subject"]) ||
      row.title,
    campaign: metadataString(row.metadata, [
      "campaign",
      "campaignName",
      "campaignId",
      "template",
    ]),
    createdAt: row.createdAt.toISOString(),
    logId: null,
    delivery: null,
    kind: null,
  }));
}

export type CustomerTablemate = {
  customerId: string | null;
  name: string;
  email: string;
  photoUrl: string | null;
  timesTogether: number;
  /** Where they last sat together: "Walsjérôt · groep 3", or the city when that Sunday had no seating yet. */
  lastWhere: string;
  lastEventAt: string;
};

/**
 * Who this customer really sat with: on Sundays they came to (no late
 * cancel, no no-show, already started), the guests in the same group on the
 * Tafelindeling. A Sunday from before the seating was kept counts everyone
 * who came that day. Most Sundays together first.
 */
export async function getCustomerTablemates(customerId: string): Promise<CustomerTablemate[]> {
  const rows = (await getDb().execute(sql`
    with mine as (
      select b.event_id, b.group_id
      from bookings b join events e on e.id = b.event_id
      where b.customer_id = ${customerId} and b.payment_status = 'paid' and b.lifecycle_status = 'active'
        and b.cancelled_late_at is null and b.no_show_at is null and e.starts_at < now()
    )
    select e.id as event_id, e.starts_at, e.city, mine.group_id is not null as grouped,
      ob.customer_id, ob.email, ob.customer_name, c.first_name, c.last_name, c.email as customer_email, c.photo_url,
      g.number as group_number, gv.name as venue
    from mine
    join events e on e.id = mine.event_id
    join bookings ob on ob.event_id = mine.event_id and (mine.group_id is null or ob.group_id = mine.group_id)
    left join customers c on c.id = ob.customer_id
    left join event_groups g on g.id = ob.group_id
    left join venues gv on gv.id = g.venue_id
    where ob.payment_status = 'paid' and ob.lifecycle_status = 'active'
      and ob.cancelled_late_at is null and ob.no_show_at is null
      and ob.customer_id is distinct from ${customerId}
    order by e.starts_at`)) as unknown as Array<{
    event_id: string;
    starts_at: Date | string;
    city: string;
    grouped: boolean;
    customer_id: string | null;
    email: string;
    customer_name: string | null;
    first_name: string | null;
    last_name: string | null;
    customer_email: string | null;
    photo_url: string | null;
    group_number: number | null;
    venue: string | null;
  }>;

  const byMate = new Map<string, CustomerTablemate & { eventIds: Set<string> }>();
  for (const row of rows) {
    const key = row.customer_id ?? `email:${row.email.trim().toLowerCase()}`;
    let mate = byMate.get(key);
    if (!mate) {
      const mateEmail = row.customer_email ?? row.email;
      mate = {
        customerId: row.customer_id,
        name:
          row.first_name || row.last_name
            ? customerDisplayName(row.first_name, row.last_name, mateEmail)
            : row.customer_name?.trim() || customerDisplayName(null, null, mateEmail),
        email: mateEmail,
        photoUrl: row.photo_url,
        timesTogether: 0,
        lastWhere: "",
        lastEventAt: "",
        eventIds: new Set(),
      };
      byMate.set(key, mate);
    }
    mate.eventIds.add(row.event_id);
    // Ordered by start, so the last row is the latest Sunday.
    mate.lastEventAt = new Date(row.starts_at).toISOString();
    mate.lastWhere = row.grouped
      ? [row.venue, row.group_number ? `groep ${row.group_number}` : null].filter(Boolean).join(" · ")
      : `${row.city} · zelfde zondag`;
  }

  return [...byMate.values()]
    .map(({ eventIds: ids, ...mate }) => ({ ...mate, timesTogether: ids.size }))
    .sort((a, b) => b.timesTogether - a.timesTogether || b.lastEventAt.localeCompare(a.lastEventAt) || a.name.localeCompare(b.name, "nl"));
}
