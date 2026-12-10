import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Attribution } from "@/lib/analytics/attribution";
import type { SundayTableSignupProfile } from "@/lib/sunday-table-shared";

export type { SundayTableSignupProfile } from "@/lib/sunday-table-shared";

export const workflowStatusEnum = pgEnum("workflow_status", [
  "draft",
  "published",
  "cancelled",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "paid",
  "failed",
  "refunded",
]);

export const bookingLifecycleStatusEnum = pgEnum("booking_lifecycle_status", [
  "active",
  "transferred",
  "removed",
]);

/** Fixed content per experience format (e.g. all wine tastings share venues) */
export const experienceTypes = pgTable("experience_types", {
  slug: text("slug").primaryKey(),
  nameNl: text("name_nl").notNull(),
  nameEn: text("name_en").notNull(),
  mood: text("mood").notNull().default("tastings"),
  venueIds: jsonb("venue_ids").$type<string[]>().notNull().default([]),
  /** Page copy, gallery, map — shared by all events of this type */
  content: jsonb("content").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const venues = pgTable("venues", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  area: text("area"),
  address: text("address"),
  atmosphere: text("atmosphere"),
  descriptionNl: text("description_nl"),
  descriptionEn: text("description_en"),
  imageUrl: text("image_url"),
  imageMeta: jsonb("image_meta").$type<Record<string, unknown>>(),
  /** Gallery images for sfeerimpressie — source of truth for event image picks */
  galleryMeta: jsonb("gallery_meta").$type<Record<string, unknown>[]>(),
  latitude: text("latitude"),
  longitude: text("longitude"),
  /** Our picks from the menu, shown on the guests' table page (drizzle/0051). */
  picks: jsonb("picks").$type<unknown[]>().notNull().default([]),
  /** Shown in the partner selection on the Sunday Social page (drizzle/0073). */
  partner: boolean("partner").notNull().default(false),
  /** The bar in a sentence or two, for the location mail (drizzle/0074). */
  mailIntroNl: text("mail_intro_nl"),
  mailIntroEn: text("mail_intro_en"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  legacyId: text("legacy_id"),
  slug: text("slug").notNull().unique(),
  workflowStatus: workflowStatusEnum("workflow_status")
    .notNull()
    .default("draft"),
  city: text("city").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  priceCents: integer("price_cents").notNull(),
  currency: text("currency").notNull().default("EUR"),
  capacity: integer("capacity").notNull().default(14),
  spotsSold: integer("spots_sold").notNull().default(0),
  femaleOnly: boolean("female_only").notNull().default(false),
  experienceType: text("experience_type").notNull().default("wine-tasting"),
  mood: text("mood").notNull().default("tastings"),
  venueId: uuid("venue_id").references(() => venues.id),
  imageUrl: text("image_url").notNull(),
  nameNl: text("name_nl").notNull(),
  nameEn: text("name_en").notNull(),
  taglineNl: text("tagline_nl"),
  taglineEn: text("tagline_en"),
  categoryNl: text("category_nl").notNull().default("PROEVERIJ"),
  categoryEn: text("category_en").notNull().default("TASTING"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  /** Members book first: only members can book until this moment
   * (drizzle/0031). Null = open to everyone. */
  membersOnlyUntil: timestamp("members_only_until", { withTimezone: true }),
  /** The "Jouw tafel" series (and its date) this table was made for
   * (drizzle/0033). Null for anything made by hand. */
  seriesId: uuid("series_id").references(() => jouwTafelSeries.id, { onDelete: "set null" }),
  seriesDate: date("series_date"),
  /** When the groups at this table were made final (drizzle/0036). */
  groupsFinalAt: timestamp("groups_final_at", { withTimezone: true }),
  extras: jsonb("extras").$type<Record<string, unknown>>().default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Which venue(s) an event took place at (drizzle/0030), in order: a wine
 * walk has several stops. Source for per-venue visit history in admin. */
export const eventVenues = pgTable(
  "event_venues",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    venueId: uuid("venue_id")
      .notNull()
      .references(() => venues.id, { onDelete: "restrict" }),
    position: integer("position").notNull().default(0),
    /** Seats we hold at this bar on this Sunday; null = no limit (drizzle/0073). */
    seats: integer("seats"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.eventId, table.venueId] }),
    venueIdx: index("event_venues_venue_id_idx").on(table.venueId),
  }),
);

/** Old public agenda slugs → current event slug (308 redirects). */
export const eventSlugRedirects = pgTable("event_slug_redirects", {
  fromSlug: text("from_slug").primaryKey(),
  toSlug: text("to_slug").notNull(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    emailNormalized: text("email_normalized").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    phone: text("phone"),
    preferredCity: text("preferred_city"),
    /** Profile photo: from the account settings or added with feedback (drizzle/0053). */
    photoUrl: text("photo_url"),
    /** Where they came from when the customer was created, set once. */
    attribution: jsonb("attribution").$type<Attribution>(),
    language: text("language"),
    /** "female" | "male" | "other" | "unspecified", asked once with the intro questions (drizzle/0081). */
    gender: text("gender"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    firstBookingAt: timestamp("first_booking_at", { withTimezone: true }),
    lastBookingAt: timestamp("last_booking_at", { withTimezone: true }),
    totalBookings: integer("total_bookings").notNull().default(0),
    paidBookingsCount: integer("paid_bookings_count").notNull().default(0),
    cancelledBookingsCount: integer("cancelled_bookings_count")
      .notNull()
      .default(0),
    movedBookingsCount: integer("moved_bookings_count").notNull().default(0),
    failedPaymentsCount: integer("failed_payments_count").notNull().default(0),
    waitlistCount: integer("waitlist_count").notNull().default(0),
    totalSpentCents: integer("total_spent_cents").notNull().default(0),
    totalSeatsBooked: integer("total_seats_booked").notNull().default(0),
    favoriteCity: text("favorite_city"),
    favoriteEventType: text("favorite_event_type"),
    tags: jsonb("tags").$type<string[]>().default([]),
    notes: text("notes"),
    /** Kept from booking a Sunday until then, after missed Sundays (drizzle/0063). */
    bookingBlockedUntil: timestamp("booking_blocked_until", { withTimezone: true }),
    /** "Meet your table" answers, kept on the person (drizzle/0042) so a new
     * booking starts with them; the latest save on any booking wins. */
    introConversationStyle: text("intro_conversation_style"),
    introAskMeAbout: text("intro_ask_me_about"),
    introFavoriteSpot: text("intro_favorite_spot"),
    introWine: text("intro_wine"),
    introIntoNow: text("intro_into_now"),
    introShareConsent: boolean("intro_share_consent").notNull().default(false),
    introUpdatedAt: timestamp("intro_updated_at", { withTimezone: true }),
  },
  (table) => ({
    emailNormalizedUnique: uniqueIndex("customers_email_normalized_unique").on(
      table.emailNormalized,
    ),
  }),
);

export const bookings = pgTable("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id),
  customerId: uuid("customer_id").references(() => customers.id),
  email: text("email").notNull(),
  customerName: text("customer_name"),
  seats: integer("seats").notNull().default(1),
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency").notNull().default("EUR"),
  stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  paymentStatus: paymentStatusEnum("payment_status")
    .notNull()
    .default("pending"),
  locale: text("locale").notNull().default("nl"),
  dietaryNotes: text("dietary_notes"),
  /** Date of birth given when booking (YYYY-MM-DD), for grouping tables by
   * age (drizzle/0039). Null for older bookings. */
  birthDate: date("birth_date"),
  /** Asked when booking a Sunday Social: "similar" (people around my age)
   * or "any" (all ages fine). Null for older bookings. */
  agePreference: text("age_preference"),
  seatingPreference: text("seating_preference"),
  tableLanguagePreference: text("table_language_preference"),
  adminNotes: text("admin_notes"),
  confirmationEmailSentAt: timestamp("confirmation_email_sent_at", {
    withTimezone: true,
  }),
  affiliateCode: text("affiliate_code"),
  referralCode: text("referral_code"),
  fromSundayTable: boolean("from_sunday_table").notNull().default(false),
  /** "Laat je tafelvrienden weten dat je komt" at booking: their mutual matches get a mail with this first name (drizzle/0075). */
  tellFriends: boolean("tell_friends"),
  /** Questions a venue asks before the Sunday: diet, staying for live music (drizzle/0076). */
  venueAnswers: jsonb("venue_answers"),
  lifecycleStatus: bookingLifecycleStatusEnum("lifecycle_status")
    .notNull()
    .default("active"),
  transferredToEventId: uuid("transferred_to_event_id").references(
    () => events.id,
  ),
  transferredToBookingId: uuid("transferred_to_booking_id"),
  transferredFromBookingId: uuid("transferred_from_booking_id"),
  transferredAt: timestamp("transferred_at", { withTimezone: true }),
  transferredBy: text("transferred_by"),
  /** "Meet your table" answers, Sunday Social only (drizzle/0027). */
  introAskMeAbout: text("intro_ask_me_about"),
  introFavoriteSpot: text("intro_favorite_spot"),
  introWine: text("intro_wine"),
  introIntoNow: text("intro_into_now"),
  /** "talker" | "listener" | "both" (drizzle/0028). */
  introConversationStyle: text("intro_conversation_style"),
  /** First name of the +1 on a 2-ticket booking (drizzle/0029). */
  introPlusOneName: text("intro_plus_one_name"),
  /** The +1's answers, given by the booker, only for the table page (drizzle/0052). */
  introPlusOne: jsonb("intro_plus_one").$type<Record<string, string>>(),
  introShareConsent: boolean("intro_share_consent").notNull().default(false),
  introAnsweredAt: timestamp("intro_answered_at", { withTimezone: true }),
  introRequestSentAt: timestamp("intro_request_sent_at", { withTimezone: true }),
  /** When this unfinished booking was handled by the "ging er iets mis?" mail: sent, or skipped because they paid or were mailed for that Sunday already (drizzle/0064). */
  abandonMailSentAt: timestamp("abandon_mail_sent_at", { withTimezone: true }),
  /** Set on a member's booking (own seat free, guest at member price);
   * drizzle/0031. */
  /** The group at the table this booking sits in (drizzle/0036). */
  groupId: uuid("group_id").references(() => eventGroups.id, { onDelete: "set null" }),
  membershipId: uuid("membership_id").references(() => memberships.id, {
    onDelete: "set null",
  }),
  /** Admin "Niet gekomen" (drizzle/0031). */
  noShowAt: timestamp("no_show_at", { withTimezone: true }),
  /** "Kun je toch niet?" on the table page: seat stays paid and taken (drizzle/0054). */
  cancelledLateAt: timestamp("cancelled_late_at", { withTimezone: true }),
  /** Our own note on that cancellation. */
  cancelNote: text("cancel_note"),
  /** "Ja, ik kom" in the Wednesday mail (drizzle/0063). */
  attendanceConfirmedAt: timestamp("attendance_confirmed_at", { withTimezone: true }),
  /** The bar a member picked when booking (drizzle/0073). */
  preferredVenueId: uuid("preferred_venue_id").references(() => venues.id, { onDelete: "set null" }),
  /** Admin struck this missed Sunday: it no longer counts (drizzle/0063). */
  missWaivedAt: timestamp("miss_waived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type MembershipRowStatus = "active" | "past_due" | "canceled";

/** Sunday Table membership (drizzle/0031): one Stripe subscription. */
export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    email: text("email").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    /** "1m" | "4m" | "12m" */
    plan: text("plan").notNull(),
    status: text("status").$type<MembershipRowStatus>().notNull().default("active"),
    locale: text("locale").notNull().default("nl"),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    stripeScheduleId: text("stripe_schedule_id"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    initialPeriodEnd: timestamp("initial_period_end", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    noShowCount: integer("no_show_count").notNull().default(0),
    noShowWarnedAt: timestamp("no_show_warned_at", { withTimezone: true }),
    bookingBlockedUntil: timestamp("booking_blocked_until", { withTimezone: true }),
    /** The Sunday the last free guest was booked for. The next free guest
     * is there 3 months after it; null: never used, available now. */
    freeGuestUsedFor: timestamp("free_guest_used_for", { withTimezone: true }),
    welcomeEmailSentAt: timestamp("welcome_email_sent_at", { withTimezone: true }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    cancelEmailSentFor: timestamp("cancel_email_sent_for", { withTimezone: true }),
    metaSubscribeSentAt: timestamp("meta_subscribe_sent_at", { withTimezone: true }),
    /** Given for free by hand (drizzle/0057): no Stripe, no end date. */
    complimentary: boolean("complimentary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    subscriptionUnique: uniqueIndex("memberships_stripe_subscription_unique").on(
      table.stripeSubscriptionId,
    ),
  }),
);

/** Every email that went out through Resend (drizzle/0042), as sent, so admin
 * can see what someone received and when. Older mails are imported from
 * Resend's own history (source "resend_import"). */
export const emailLog = pgTable(
  "email_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    toEmail: text("to_email").notNull(),
    emailNormalized: text("email_normalized").notNull(),
    /** Who it went to; filled by a trigger from the address (drizzle/0080). Stays when the address changes. */
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    subject: text("subject").notNull(),
    /** Sender as given to Resend, e.g. "MyTable <info@mytable.club>" (drizzle/0044). */
    fromEmail: text("from_email"),
    html: text("html"),
    resendId: text("resend_id"),
    /** "app" (sent by the site), "script" (sent by hand) or "resend_import". */
    source: text("source").notNull().default("app"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    /** Latest Resend event, ranked: delivered < opened < clicked < bounced < complained (drizzle/0045). */
    lastEvent: text("last_event"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
    openCount: integer("open_count").notNull().default(0),
    firstClickedAt: timestamp("first_clicked_at", { withTimezone: true }),
    lastClickedAt: timestamp("last_clicked_at", { withTimezone: true }),
    clickCount: integer("click_count").notNull().default(0),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    complainedAt: timestamp("complained_at", { withTimezone: true }),
    /** Which mail this is (the catalog kind), the variant when more than one runs,
     * the release that built it and the values filled in for this guest (drizzle/0070). */
    template: text("template"),
    variant: text("variant"),
    version: text("version"),
    vars: jsonb("vars").$type<Record<string, string | number | boolean | null>>(),
  },
  (table) => ({
    resendIdUnique: uniqueIndex("email_log_resend_id_recipient_unique").on(
      table.resendId,
      table.emailNormalized,
    ),
  }),
);

/** One row per paid membership invoice (Stripe invoice.paid, drizzle/0046).
 * Membership revenue counts from here, by the day it was paid. */
export const membershipPayments = pgTable("membership_payments", {
  stripeInvoiceId: text("stripe_invoice_id").primaryKey(),
  stripeSubscriptionId: text("stripe_subscription_id").notNull(),
  email: text("email"),
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency").notNull().default("eur"),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
  periodStart: timestamp("period_start", { withTimezone: true }),
  periodEnd: timestamp("period_end", { withTimezone: true }),
  /** "stripe" (webhook) or "backfill" (entered by hand from the plan price). */
  source: text("source").notNull().default("stripe"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Automatic invites (drizzle/0047): who follows which cities how often, 
 * every planned or sent invite, and the clicks on their links. */
export const inviteSubscribers = pgTable("invite_subscribers", {
  emailNormalized: text("email_normalized").primaryKey(),
  token: text("token").notNull().unique(),
  cityPrefs: jsonb("city_prefs").$type<Record<string, "all" | "less" | "none">>().notNull().default({}),
  /** No invites about Sundays before this day (YYYY-MM-DD), set in the admin (drizzle/0063). */
  pausedUntil: date("paused_until"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inviteSends = pgTable("invite_sends", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  emailNormalized: text("email_normalized").notNull(),
  kind: text("kind").$type<"invite" | "nudge" | "checkin" | "match">().notNull(),
  /** "sending" is the claim while one round sends it (drizzle/0048). A
   * "sending" row that stays is uncertain: it may have gone out, so it is
   * never retried and blocks new mails until an admin settles it.
   * At most one queued/approved/sending row per address (drizzle/0049). */
  status: text("status").$type<"queued" | "approved" | "sending" | "sent" | "skipped" | "failed">().notNull().default("queued"),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  eventIds: text("event_ids").array().notNull().default([]),
  cities: text("cities").array().notNull().default([]),
  isMember: boolean("is_member").notNull().default(false),
  locale: text("locale").notNull().default("nl"),
  subject: text("subject"),
  body: text("body"),
  skipReason: text("skip_reason"),
  resendId: text("resend_id"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  /** Last time an admin moved it to later ("Later"). */
  postponedAt: timestamp("postponed_at", { withTimezone: true }),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  /** When it was sent, failed or skipped (drizzle/0050). */
  handledAt: timestamp("handled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every change of invite settings by the guest (drizzle/0071): which cities went
 * from what to what, through which button, and the last invite before it. */
export const invitePrefChanges = pgTable("invite_pref_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  emailNormalized: text("email_normalized").notNull(),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  source: text("source").$type<"page" | "one_click" | "settings" | "backfill">().notNull(),
  changes: jsonb("changes").$type<Array<{ city: string; from: "all" | "less" | "none"; to: "all" | "less" | "none" }>>().notNull().default([]),
  unsubscribed: boolean("unsubscribed").notNull().default(false),
  lastSendId: uuid("last_send_id").references(() => inviteSends.id, { onDelete: "set null" }),
});

/** One row per plan or send round that did something (drizzle/0048). */
export const inviteRuns = pgTable("invite_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").$type<"plan" | "send">().notNull(),
  dryRun: boolean("dry_run").notNull().default(false),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  planned: integer("planned").notNull().default(0),
  sent: integer("sent").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  error: text("error"),
  details: jsonb("details").$type<Array<{ email: string; status: string; reason?: string }>>().notNull().default([]),
});

/** "Kan niet" (drizzle/0072): this person can't come to this Sunday, so no
 * invite, reminder or "bekende gezichten" mail mentions it again. */
/** Accounts that were deleted: a sha256 of the email and when (drizzle/0077). */
export const deletedAccounts = pgTable("deleted_accounts", {
  emailHash: text("email_hash").primaryKey(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inviteDeclines = pgTable("invite_declines", {
  id: uuid("id").primaryKey().defaultRandom(),
  emailNormalized: text("email_normalized").notNull(),
  eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  source: text("source").$type<"mail" | "admin">().notNull(),
  sendId: uuid("send_id").references(() => inviteSends.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inviteClicks = pgTable("invite_clicks", {
  id: uuid("id").primaryKey().defaultRandom(),
  sendId: uuid("send_id").notNull().references(() => inviteSends.id, { onDelete: "cascade" }),
  eventId: text("event_id"),
  clickedAt: timestamp("clicked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Meta ad spend per campaign per day (drizzle/0043), for the Board page.
 * Filled from Meta by hand, not by the app. */
export const adSpendDaily = pgTable(
  "ad_spend_daily",
  {
    day: date("day").notNull(),
    campaignId: text("campaign_id").notNull(),
    campaignName: text("campaign_name").notNull(),
    spendCents: integer("spend_cents").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.day, table.campaignId] }) }),
);

export const bookingEvents = pgTable("booking_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id),
  type: text("type").notNull(),
  payload: jsonb("payload"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const waitlistSignups = pgTable(
  "waitlist_signups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    city: text("city").notNull(),
    locale: text("locale").notNull().default("nl"),
    name: text("name"),
    source: text("source").notNull().default("waitlist"),
    preferences: jsonb("preferences").$type<Record<string, unknown>>(),
    /** Where they came from (first visit and last campaign click), set once.
     * See src/lib/analytics/attribution.ts. */
    attribution: jsonb("attribution").$type<Attribution>(),
    customerId: uuid("customer_id").references(() => customers.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Idempotency guard for the questionnaire-completion welcome email —
     * claimed atomically (see claimWaitlistWelcomeEmail) so a duplicate
     * "complete" POST (e.g. a double-tap on the finish/skip button on a
     * slow connection) can only ever result in one email being sent. */
    welcomeEmailSentAt: timestamp("welcome_email_sent_at", {
      withTimezone: true,
    }),
  },
  (table) => ({
    emailCityUnique: uniqueIndex("waitlist_signups_email_city_unique").on(
      table.email,
      table.city,
    ),
  }),
);

export const sundayTableWaitlistInvites = pgTable(
  "sunday_table_waitlist_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    waitlistSignupId: uuid("waitlist_signup_id")
      .notNull()
      .references(() => waitlistSignups.id, { onDelete: "cascade" }),
    city: text("city").notNull(),
    tableDate: date("table_date").notNull(),
    tableType: text("table_type").notNull(),
    email: text("email").notNull(),
    locale: text("locale").notNull().default("nl"),
    sentAt: timestamp("sent_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    cohortUnique: uniqueIndex("sunday_table_waitlist_invites_unique").on(
      table.waitlistSignupId,
      table.city,
      table.tableDate,
      table.tableType,
    ),
  }),
);

export const eventNotifySignups = pgTable(
  "event_notify_signups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    locale: text("locale").notNull().default("nl"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    /** Asked before they join the list when we do not know it: a seat that
     * comes free is offered to who fits the group by age (drizzle/0068). */
    birthDate: date("birth_date"),
  },
  (table) => ({
    eventEmailUnique: uniqueIndex("event_notify_signups_event_email_unique").on(
      table.eventId,
      table.email,
    ),
  }),
);

/**
 * A seat that came free after a late cancellation (drizzle/0068). The Sunday
 * stays full on the site; the seat is offered by mail to the people on its
 * waitlist who fit the group, and the first to pay has it (seat-offer.ts).
 */
export const seatReleases = pgTable("seat_releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  /** The group with the gap, when groups were made. */
  groupId: uuid("group_id").references(() => eventGroups.id, { onDelete: "set null" }),
  /** The booking that was cancelled. */
  fromBookingId: uuid("from_booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  /** When the offer may go out (08:00 after a night); null: too close to the start, never offered. */
  offerAt: timestamp("offer_at", { withTimezone: true }),
  /** The mails went out, to these addresses. */
  offeredAt: timestamp("offered_at", { withTimezone: true }),
  offeredTo: jsonb("offered_to").$type<string[]>().notNull().default([]),
  /** Someone is paying for it right now. */
  heldBy: text("held_by"),
  heldUntil: timestamp("held_until", { withTimezone: true }),
  /** Taken. */
  claimedBookingId: uuid("claimed_booking_id").references(() => bookings.id, { onDelete: "set null" }),
  /** Nobody on the waitlist fit or took it: the seat went back on sale for everyone. */
  openedAt: timestamp("opened_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customerActivities = pgTable("customer_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id),
  type: text("type").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Key/value site config (e.g. waitlist WhatsApp invite links) */
export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type SundayTableSignupStatus =
  | "pending_payment"
  | "confirmed"
  | "cancelled";

export const sundayTableSignups = pgTable(
  "sunday_table_signups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name"),
    city: text("city").notNull(),
    tableDate: date("table_date").notNull(),
    tableType: text("table_type").notNull(),
    planId: text("plan_id").notNull(),
    locale: text("locale").notNull().default("nl"),
    userId: uuid("user_id"),
    customerId: uuid("customer_id").references(() => customers.id),
    status: text("status").notNull().default("pending_payment"),
    plusOne: boolean("plus_one").notNull().default(false),
    attendedAt: timestamp("attended_at", { withTimezone: true }),
    inviteEmailSentAt: timestamp("invite_email_sent_at", {
      withTimezone: true,
    }),
    culinaryEmailSentAt: timestamp("culinary_email_sent_at", {
      withTimezone: true,
    }),
    confirmationEmailSentAt: timestamp("confirmation_email_sent_at", {
      withTimezone: true,
    }),
    locationEmailSentAt: timestamp("location_email_sent_at", {
      withTimezone: true,
    }),
    reviewEmailSentAt: timestamp("review_email_sent_at", {
      withTimezone: true,
    }),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    profile: jsonb("profile").$type<SundayTableSignupProfile>(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    emailCityDateTypeUnique: uniqueIndex(
      "sunday_table_signups_email_city_date_type_unique",
    ).on(table.email, table.city, table.tableDate, table.tableType),
  }),
);

export const sundayTableReviews = pgTable(
  "sunday_table_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    signupId: uuid("signup_id")
      .notNull()
      .references(() => sundayTableSignups.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    body: text("body"),
    photoUrl: text("photo_url"),
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    locale: text("locale").notNull().default("nl"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    signupUnique: uniqueIndex("sunday_table_reviews_signup_unique").on(
      table.signupId,
    ),
  }),
);

export const sundayTableLocations = pgTable(
  "sunday_table_locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    city: text("city").notNull(),
    tableDate: date("table_date").notNull(),
    tableType: text("table_type").notNull(),
    venueName: text("venue_name").notNull(),
    address: text("address").notNull(),
    notes: text("notes"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    keyUnique: uniqueIndex("sunday_table_locations_key_unique").on(
      table.city,
      table.tableDate,
      table.tableType,
    ),
  }),
);

/** The "Jouw tafel" account welcome, once per account (drizzle/0032). */
export const accountWelcomeEmails = pgTable("account_welcome_emails", {
  userId: uuid("user_id").primaryKey(),
  email: text("email").notNull(),
  /** "open" (tables in her cities) | "none" | "skipped" (already booked). */
  variant: text("variant").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
});

/** "Jouw tafel" before an account: email, quiz state and mail claims, keyed
 * by the guest cookie (drizzle/0038). */
export const jouwTafelGuests = pgTable("jouw_tafel_guests", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  locale: text("locale").notNull().default("nl"),
  state: jsonb("state").$type<Record<string, unknown>>().notNull().default({}),
  leadSentAt: timestamp("lead_sent_at", { withTimezone: true }),
  welcomeSentAt: timestamp("welcome_sent_at", { withTimezone: true }),
  /** The account the answers moved into, once they confirmed their email. */
  userId: uuid("user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** "Jouw tafel" Sunday Table series: a table in `city` every
 * `intervalWeeks` from `firstDate`, created ahead by a daily cron
 * (drizzle/0033). */
export const jouwTafelSeries = pgTable("jouw_tafel_series", {
  id: uuid("id").primaryKey().defaultRandom(),
  city: text("city").notNull().unique(),
  firstDate: date("first_date").notNull(),
  intervalWeeks: integer("interval_weeks").notNull().default(4),
  /** Amsterdam local time, "HH:MM". */
  startTime: text("start_time").notNull().default("14:00"),
  defaultCapacity: integer("default_capacity").notNull().default(20),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** No series tables from `startsOn` to `endsOn` (both included). */
export const jouwTafelPauses = pgTable("jouw_tafel_pauses", {
  id: uuid("id").primaryKey().defaultRandom(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  label: text("label"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Series dates an admin removed: never created again. */
export const jouwTafelSeriesSkips = pgTable(
  "jouw_tafel_series_skips",
  {
    seriesId: uuid("series_id")
      .notNull()
      .references(() => jouwTafelSeries.id, { onDelete: "cascade" }),
    tableDate: date("table_date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.seriesId, table.tableDate] }) }),
);

/** A group at a venue of a "Jouw tafel" Sunday Table ("Juni, groep 2"),
 * drizzle/0036. Bookings point at it with group_id. */
export const eventGroups = pgTable("event_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  venueId: uuid("venue_id")
    .notNull()
    .references(() => venues.id, { onDelete: "restrict" }),
  number: integer("number").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type EventGroup = typeof eventGroups.$inferSelect;
export type JouwTafelSeries = typeof jouwTafelSeries.$inferSelect;
export type JouwTafelPause = typeof jouwTafelPauses.$inferSelect;

export const affiliateCodes = pgTable("affiliate_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  commissionCentsPerTicket: integer("commission_cents_per_ticket")
    .notNull()
    .default(1000),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const affiliateCommissions = pgTable(
  "affiliate_commissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateCodeId: uuid("affiliate_code_id")
      .notNull()
      .references(() => affiliateCodes.id),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    amountCents: integer("amount_cents").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    bookingUnique: uniqueIndex("affiliate_commissions_booking_unique").on(
      table.bookingId,
    ),
  }),
);


/** Makers (drizzle/0078): applications from /makers; approved ones get a code for ?via=CODE. */
export const makers = pgTable("makers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  instagram: text("instagram"),
  tiktok: text("tiktok"),
  /** Facebook, LinkedIn, YouTube, a blog: as typed. */
  otherSocials: text("other_socials"),
  city: text("city").notNull(),
  /** "self" (they post), "us" (we post their images) or "either". */
  workStyle: text("work_style").notNull().default("either"),
  portfolioUrl: text("portfolio_url"),
  note: text("note"),
  locale: text("locale").notNull().default("nl"),
  /** "new", "talking", "approved", "rejected" or "stopped" (was approved). */
  status: text("status").notNull().default("new"),
  code: text("code").unique(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A new customer who came through a maker's link: the first link wins. */
export const makerReferrals = pgTable("maker_referrals", {
  emailNormalized: text("email_normalized").primaryKey(),
  makerId: uuid("maker_id")
    .notNull()
    .references(() => makers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  firstPaidAt: timestamp("first_paid_at", { withTimezone: true }),
});

/** What a maker earned: one row per paid booking or paid membership invoice. */
export const makerCommissions = pgTable("maker_commissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  makerId: uuid("maker_id")
    .notNull()
    .references(() => makers.id),
  emailNormalized: text("email_normalized").notNull(),
  bookingId: uuid("booking_id")
    .unique()
    .references(() => bookings.id),
  stripeInvoiceId: text("stripe_invoice_id").unique(),
  seats: integer("seats").notNull().default(1),
  amountCents: integer("amount_cents").notNull(),
  eventStartsAt: timestamp("event_starts_at", { withTimezone: true }),
  paidOutAt: timestamp("paid_out_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});


/** Cold-outreach prospect: a wine bar or restaurant we want as a partner. */
export const outreachProspects = pgTable(
  "outreach_prospects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    category: text("category"),
    address: text("address"),
    website: text("website"),
    email: text("email"),
    phone: text("phone"),
    mapsUrl: text("maps_url"),
    rating: text("rating"),
    reviewsCount: integer("reviews_count"),
    priceLevel: text("price_level"),
    contactName: text("contact_name"),
    status: text("status").notNull().default("new"),
    /** Sequence mails sent so far (0 = never mailed). */
    sequenceStep: integer("sequence_step").notNull().default(0),
    /** When the next sequence mail is due; cleared as soon as they reply. */
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    notes: text("notes"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    /** goed, basis, geen or onbekend: what their own wine list looks like. */
    wineList: text("wine_list"),
    wineListNote: text("wine_list_note"),
    wineListCheckedAt: timestamp("wine_list_checked_at", { withTimezone: true }),
    /** When the bar opened (YYYY-MM or YYYY), set for bars that are new. */
    opened: text("opened"),
    source: text("source").notNull().default("import"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    cityNameUnique: uniqueIndex("outreach_prospects_city_name_unique").on(
      table.city,
      table.name,
    ),
  }),
);

/** Editable mail copy: steps 1..n of the sequence plus the reply template. */
export const outreachTemplates = pgTable("outreach_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  /** "sequence" | "reply" | "other" */
  kind: text("kind").notNull().default("sequence"),
  step: integer("step"),
  /** Days to wait after the previous step before this one is due. */
  delayDays: integer("delay_days").notNull().default(4),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  attachmentPath: text("attachment_path"),
  attachmentName: text("attachment_name"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** One sent mail, with the delivery state Resend reports back. */
export const outreachMessages = pgTable("outreach_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  prospectId: uuid("prospect_id")
    .notNull()
    .references(() => outreachProspects.id, { onDelete: "cascade" }),
  templateId: uuid("template_id").references(() => outreachTemplates.id, {
    onDelete: "set null",
  }),
  /** Snapshots — the template may be edited later, the sent mail may not. */
  templateKey: text("template_key"),
  step: integer("step"),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  bodySnapshot: text("body_snapshot").notNull(),
  attachmentName: text("attachment_name"),
  resendMessageId: text("resend_message_id"),
  status: text("status").notNull().default("sent"),
  error: text("error"),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }),
  lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
  openCount: integer("open_count").notNull().default(0),
  firstClickedAt: timestamp("first_clicked_at", { withTimezone: true }),
  clickCount: integer("click_count").notNull().default(0),
  bouncedAt: timestamp("bounced_at", { withTimezone: true }),
  complainedAt: timestamp("complained_at", { withTimezone: true }),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Raw Resend webhook log, kept verbatim so a mapping bug can be replayed. */
export const outreachEvents = pgTable(
  "outreach_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id").references(() => outreachMessages.id, {
      onDelete: "cascade",
    }),
    resendMessageId: text("resend_message_id"),
    type: text("type").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    /** Resend retries webhooks; the same event must not count twice. */
    dedupe: uniqueIndex("outreach_events_dedupe").on(
      table.resendMessageId,
      table.type,
      table.occurredAt,
    ),
  }),
);

/** Human-logged timeline entry: their reply, a call, a note. */
export const outreachActivities = pgTable("outreach_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  prospectId: uuid("prospect_id")
    .notNull()
    .references(() => outreachProspects.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").references(() => outreachMessages.id, {
    onDelete: "set null",
  }),
  /** "reply" | "note" | "call" | "meeting" | "status" */
  type: text("type").notNull(),
  body: text("body"),
  /** "positive" | "neutral" | "negative" */
  sentiment: text("sentiment"),
  occurredAt: timestamp("occurred_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Customer = typeof customers.$inferSelect;
export type CustomerActivity = typeof customerActivities.$inferSelect;
export type ExperienceType = typeof experienceTypes.$inferSelect;
export type Venue = typeof venues.$inferSelect;
export type Event = typeof events.$inferSelect;
export type EventSlugRedirect = typeof eventSlugRedirects.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type SiteSetting = typeof siteSettings.$inferSelect;
export type SundayTableSignup = typeof sundayTableSignups.$inferSelect;
export type SundayTableWaitlistInvite =
  typeof sundayTableWaitlistInvites.$inferSelect;
export type EventNotifySignup = typeof eventNotifySignups.$inferSelect;
export type SundayTableReview = typeof sundayTableReviews.$inferSelect;
export type AffiliateCode = typeof affiliateCodes.$inferSelect;
export type AffiliateCommission = typeof affiliateCommissions.$inferSelect;
export type OutreachProspect = typeof outreachProspects.$inferSelect;
export type OutreachTemplate = typeof outreachTemplates.$inferSelect;
export type OutreachMessage = typeof outreachMessages.$inferSelect;
export type OutreachEvent = typeof outreachEvents.$inferSelect;
export type OutreachActivity = typeof outreachActivities.$inferSelect;

/** Feedback after a Sunday Social, one per booking (drizzle/0053). Moods are
 * "great" | "good" | "meh" | "bad"; want_to_see holds booking ids (members). */
export const bookingFeedback = pgTable("booking_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id")
    .notNull()
    .unique()
    .references(() => bookings.id, { onDelete: "cascade" }),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  venueId: uuid("venue_id").references(() => venues.id, { onDelete: "set null" }),
  mood: text("mood"),
  venueMood: text("venue_mood"),
  /** "En {bar} zelf?", 1 to 5 stars (drizzle/0061); venue_mood holds answers from before. */
  venueRating: smallint("venue_rating"),
  /** "Wat gaf je ongeveer uit?": a range per person at the venue, without the
   * ticket (keys from SPEND_RANGES, drizzle/0067). */
  spendRange: text("spend_range"),
  highlight: text("highlight"),
  improve: text("improve"),
  quoteConsent: boolean("quote_consent").notNull().default(false),
  photoUrl: text("photo_url"),
  contactOk: boolean("contact_ok").notNull().default(false),
  wantToSee: jsonb("want_to_see").$type<string[]>().notNull().default([]),
  /** Tablemates they say weren't there (booking ids, drizzle/0055). */
  missing: jsonb("missing").$type<string[]>().notNull().default([]),
  /** Reasons tapped for "wat maakte het zo leuk" / "wat kan beter"
   * (keys from src/lib/feedback-reasons.ts, drizzle/0058). */
  liked: jsonb("liked").$type<string[]>().notNull().default([]),
  disliked: jsonb("disliked").$type<string[]>().notNull().default([]),
  usedAt: timestamp("used_at", { withTimezone: true }),
  /** Reached the last screen of the feedback page (drizzle/0056). */
  completedAt: timestamp("completed_at", { withTimezone: true }),
  /** Our reaction to their feedback, added by hand in the admin (drizzle/0083). */
  replyNote: text("reply_note"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type BookingFeedback = typeof bookingFeedback.$inferSelect;

/** Something that wasn't okay, reported from the feedback mail (drizzle/0060).
 * `about` holds booking ids of tablemates. */
export const feedbackReports = pgTable("feedback_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  about: jsonb("about").$type<string[]>().notNull().default([]),
  aboutOther: boolean("about_other").notNull().default(false),
  /** About the bar, and who "iemand anders" was (drizzle/0062). */
  aboutVenue: boolean("about_venue").notNull().default(false),
  aboutOtherNote: text("about_other_note"),
  body: text("body").notNull(),
  contactOk: boolean("contact_ok").notNull().default(false),
  /** Withdrawn by whoever made it, on their Tafelvrienden page (drizzle/0065).
   * Admin keeps seeing it; it no longer counts for seating or match mails. */
  withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  /** Our reaction, added by hand in the admin (drizzle/0082). */
  replyNote: text("reply_note"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** What was agreed with a bar, optionally about one Sunday (drizzle/0059). */
export const venueNotes = pgTable(
  "venue_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    venueId: uuid("venue_id").references(() => venues.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    venueIdx: index("venue_notes_venue_idx").on(table.venueId, table.createdAt),
    eventIdx: index("venue_notes_event_idx").on(table.eventId, table.createdAt),
  }),
);

/** "Te doen" items on Vandaag: when each came up, and whether it was clicked
 * away (back once its detail changes); drizzle/0059. */
export const adminTodos = pgTable("admin_todos", {
  key: text("key").primaryKey(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  dismissedDetail: text("dismissed_detail"),
  dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
});

/** Students who applied on /ambassadors (drizzle/0066). The motivation is a
 * file in the private "ambassador-applications" bucket, or text. */
export const ambassadorApplications = pgTable("ambassador_applications", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  city: text("city").notNull(),
  study: text("study"),
  institution: text("institution"),
  studyYear: text("study_year"),
  roles: jsonb("roles").$type<string[]>().notNull().default([]),
  instagram: text("instagram"),
  linkedin: text("linkedin"),
  motivationText: text("motivation_text"),
  motivationPath: text("motivation_path"),
  motivationName: text("motivation_name"),
  availability: text("availability"),
  heardFrom: text("heard_from"),
  locale: text("locale").notNull().default("nl"),
  status: text("status").notNull().default("new"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
