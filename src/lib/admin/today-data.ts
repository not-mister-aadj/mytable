import { REAL_REPORT_SQL } from "@/lib/feedback-report-sql";
import { notInArray, sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { adminTodos } from "@/db/schema";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { monthlyTargetCents } from "@/lib/admin/monthly-target";
import { LOCATION_SUBJECT_SQL, loadSundayMailContext, mailRecipients } from "@/lib/admin/sunday-mails";
import { AUTO_MAIL_KINDS, dueAutoMailEvents, sentAuto } from "@/lib/admin/auto-feedback";

/** Everything the "Vandaag" page shows, in one round of queries. */

export type UpcomingSunday = {
  id: string;
  city: string;
  startsAt: string;
  /** The bars linked to this Sunday, in order. */
  venueNames: string[];
  /** The only linked bar, so a new note can be about it; null with none or several. */
  venueId: string | null;
  /** Every note about this Sunday, newest first. */
  notes: Array<{ id: string; body: string; createdAt: string }>;
  capacity: number;
  seatsSold: number;
  guests: number;
  /** Seats of guests who cancelled late: paid, but not coming. */
  cancelledSeats: number;
  /** Guests whose open questions are still empty. */
  questionsOpen: number;
  /** Guests who got the location mail for this Sunday. */
  locationSent: number;
  /** Guests who got the Saturday mail (group, tablemates, our picks). */
  saturdaySent: number;
  notifyWaiting: number;
  /** Bars this Sunday's guests already sat at before, most guests first. */
  visitedBars: Array<{ name: string; guests: number }>;
  /** Whole days from today (Amsterdam) to the Sunday. */
  daysUntil: number;
  /** Guests seated in a group on the Tafelindeling. */
  grouped: number;
  /** Said yes to "Kom je zondag?". */
  confirmed: number;
  /** Seats sold for it in the last 14 days (its pace). */
  recentSeats: number;
};

export type TodoKind = "location" | "saturday" | "questions" | "full" | "notify" | "pending" | "draft" | "report" | "mail";

export type TodoItem = {
  key: string;
  tone: "urgent" | "soon" | "info";
  kind: TodoKind;
  /** The Sunday it is about, for its chip and how soon it is. */
  sunday: { label: string; daysUntil: number } | null;
  title: string;
  detail: string;
  href: string;
  /** When this item first came up (ISO). */
  since: string;
};

export type TodayData = {
  sundays: UpcomingSunday[];
  todos: TodoItem[];
  /** Clicked away and unchanged since. */
  dismissed: TodoItem[];
  month: { label: string; revenueCents: number; seats: number; targetCents: number | null };
  recentBookings: Array<{
    id: string;
    name: string;
    city: string;
    startsAt: string;
    createdAt: string;
    seats: number;
    photoUrl: string | null;
    customerId: string | null;
    tag: "nieuw" | "terug" | "lid";
  }>;
  /** Seats booked per day (Amsterdam), the last 7 days, oldest first; the last one is today. */
  bookedDays: Array<{ day: string; seats: number; revenueCents: number }>;
};

const SATURDAY_SUBJECT = `(subject ilike '%groep %' or subject ilike '%group %' or subject ilike '%aanraders%' or subject ilike '%our picks%')`;

function amsterdamDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(date);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86_400_000);
}

/** readOnly: leave admin_todos alone (a preview against live data). */
/** The coming published Sundays with seats, pace and their checklist; `limit` null for all of them. */
export async function loadUpcomingSundays(limit: number | null, now = new Date()): Promise<UpcomingSunday[]> {
  const db = getDb();
  const today = amsterdamDay(now);
  const sundayRows = await db.execute<{
    id: string;
    city: string;
    starts_at: Date;
    venue_names: string[] | null;
    venue_ids: string[] | null;
    notes: Array<{ id: string; body: string; created_at: string }> | null;
    capacity: number;
    seats_sold: number;
    guests: number;
    cancelled_seats: number;
    questions_open: number;
    location_sent: number;
    saturday_sent: number;
    notify_waiting: number;
    grouped: number;
    confirmed: number;
    recent_seats: number;
  }>(sql.raw(`
    select e.id, e.city, e.starts_at, e.capacity,
      (select array_agg(v.name order by ev.position) from event_venues ev join venues v on v.id = ev.venue_id where ev.event_id = e.id) as venue_names,
      (select array_agg(ev.venue_id order by ev.position) from event_venues ev where ev.event_id = e.id) as venue_ids,
      (select json_agg(json_build_object('id', n.id, 'body', n.body, 'created_at', n.created_at) order by n.created_at desc)
         from venue_notes n where n.event_id = e.id) as notes,
      coalesce(sum(b.seats) filter (where b.cancelled_late_at is null), 0)::int as seats_sold,
      count(b.id) filter (where b.cancelled_late_at is null)::int as guests,
      coalesce(sum(b.seats) filter (where b.cancelled_late_at is not null), 0)::int as cancelled_seats,
      count(b.id) filter (where b.cancelled_late_at is null and coalesce(nullif(trim(b.intro_ask_me_about), ''), nullif(trim(b.intro_favorite_spot), ''), nullif(trim(b.intro_into_now), '')) is null)::int as questions_open,
      count(b.id) filter (where b.cancelled_late_at is null and exists (
        select 1 from email_log l where l.customer_id = b.customer_id
          and l.sent_at > e.starts_at - interval '10 days' and ${LOCATION_SUBJECT_SQL}))::int as location_sent,
      count(b.id) filter (where b.cancelled_late_at is null and exists (
        select 1 from email_log l where l.customer_id = b.customer_id
          and l.sent_at > e.starts_at - interval '4 days' and ${SATURDAY_SUBJECT}))::int as saturday_sent,
      (select count(*) from event_notify_signups n where n.event_id = e.id and n.notified_at is null)::int as notify_waiting,
      count(b.id) filter (where b.cancelled_late_at is null and b.group_id is not null)::int as grouped,
      count(b.id) filter (where b.cancelled_late_at is null and b.attendance_confirmed_at is not null)::int as confirmed,
      (select coalesce(sum(r.seats), 0) from bookings r where r.event_id = e.id and r.payment_status = 'paid'
        and r.created_at >= now() - interval '14 days')::int as recent_seats
    from events e
    left join bookings b on b.event_id = e.id and b.payment_status = 'paid' and b.lifecycle_status = 'active'
    where e.workflow_status = 'published'
      and e.experience_type in ('${SUNDAY_SOCIAL_TYPE}', '${JOUW_TAFEL_TYPE}')
      and e.starts_at > now() - interval '6 hours'
    group by e.id
    order by e.starts_at
    ${limit ? `limit ${Math.floor(limit)}` : ""}
  `));

  const sundays: UpcomingSunday[] = sundayRows.map((r) => ({
    id: r.id,
    city: r.city,
    startsAt: new Date(r.starts_at).toISOString(),
    venueNames: r.venue_names ?? [],
    venueId: r.venue_ids?.length === 1 ? r.venue_ids[0]! : null,
    notes: (r.notes ?? []).map((n) => ({ id: n.id, body: n.body, createdAt: new Date(n.created_at).toISOString() })),
    capacity: r.capacity,
    seatsSold: r.seats_sold,
    guests: r.guests,
    cancelledSeats: r.cancelled_seats,
    questionsOpen: r.questions_open,
    locationSent: r.location_sent,
    saturdaySent: r.saturday_sent,
    notifyWaiting: r.notify_waiting,
    visitedBars: [],
    daysUntil: daysBetween(today, amsterdamDay(new Date(r.starts_at))),
    grouped: r.grouped,
    confirmed: r.confirmed,
    recentSeats: r.recent_seats,
  }));

  return sundays;
}

export async function getTodayData(eventHref: (id: string, tab?: string) => string, now = new Date(), opts: { readOnly?: boolean } = {}): Promise<TodayData> {
  const db = getDb();
  const today = amsterdamDay(now);

  const sundays = await loadUpcomingSundays(12, now);

  // Where this Sunday's guests sat before: only Sundays they really came to
  // (no late cancel, no no-show), at their group's bar, else the Sunday's first.
  if (sundays.length > 0) {
    const ids = sundays.map((s) => `'${s.id}'`).join(",");
    const visited = (await db.execute(sql.raw(`
      with guest as (
        select distinct b.event_id, b.customer_id
        from bookings b
        where b.event_id in (${ids}) and b.payment_status = 'paid' and b.lifecycle_status = 'active' and b.cancelled_late_at is null
      ), past as (
        select b.customer_id, coalesce(gv.name, fv.name) as venue
        from bookings b
        join events e on e.id = b.event_id
        left join event_groups g on g.id = b.group_id
        left join venues gv on gv.id = g.venue_id
        left join lateral (
          select v.name from event_venues ev join venues v on v.id = ev.venue_id
          where ev.event_id = e.id order by ev.position limit 1
        ) fv on true
        where b.payment_status = 'paid' and b.lifecycle_status = 'active'
          and b.no_show_at is null and b.cancelled_late_at is null
          and e.experience_type in ('${SUNDAY_SOCIAL_TYPE}', '${JOUW_TAFEL_TYPE}')
          and e.starts_at < now()
      )
      select guest.event_id, past.venue as name, count(distinct guest.customer_id)::int as guests
      from guest join past on past.customer_id = guest.customer_id
      where past.venue is not null
      group by guest.event_id, past.venue
      order by guests desc, name`))) as unknown as Array<{ event_id: string; name: string; guests: number }>;
    for (const s of sundays) s.visitedBars = visited.filter((v) => v.event_id === s.id).map((v) => ({ name: v.name, guests: v.guests }));
  }

  const todos: Omit<TodoItem, "since">[] = [];
  const chip = (s: UpcomingSunday) => ({ label: dayLabel(s), daysUntil: s.daysUntil });
  const dayLabel = (s: UpcomingSunday) =>
    `${s.city}, ${new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(s.startsAt))}`;

  for (const s of sundays) {
    if (s.guests === 0) continue;
    if (s.daysUntil <= 7 && s.locationSent < s.guests) {
      todos.push({
        key: `loc-${s.id}`,
        kind: "location",
        sunday: chip(s),
        tone: s.daysUntil <= 3 ? "urgent" : "soon",
        title: `Locatiemail ${dayLabel(s)}`,
        detail: `${s.guests - s.locationSent} van ${s.guests} gasten hebben de locatie nog niet`,
        href: eventHref(s.id, "mails"),
      });
    }
    if (s.daysUntil <= 1 && s.saturdaySent < s.guests) {
      todos.push({
        key: `sat-${s.id}`,
        kind: "saturday",
        sunday: chip(s),
        tone: "urgent",
        title: `Groepsmail en aanraders ${dayLabel(s)}`,
        detail: `Groepsnummer, tafelgenoten en onze aanraders, de dag ervoor`,
        href: eventHref(s.id, "mails"),
      });
    }
    if (s.daysUntil <= 7 && s.questionsOpen > 0) {
      todos.push({
        key: `q-${s.id}`,
        kind: "questions",
        sunday: chip(s),
        tone: "info",
        title: `Vragen open ${dayLabel(s)}`,
        detail: `${s.questionsOpen} van ${s.guests} gasten hebben de vragen nog niet ingevuld`,
        href: eventHref(s.id, "gasten"),
      });
    }
    if (s.seatsSold >= s.capacity && s.daysUntil > 3) {
      todos.push({
        key: `full-${s.id}`,
        kind: "full",
        sunday: chip(s),
        tone: "info",
        title: `Uitverkocht: ${dayLabel(s)}`,
        detail: "Extra plekken of een tweede tafel? De ads voor deze zondag kunnen ook uit.",
        href: eventHref(s.id, "instellingen"),
      });
    }
  }
  for (const s of sundays) {
    if (s.notifyWaiting > 0) {
      todos.push({
        key: `notify-${s.id}`,
        kind: "notify",
        sunday: chip(s),
        tone: "soon",
        title: `"Houd me op de hoogte" ${dayLabel(s)}`,
        detail: `${s.notifyWaiting} ${s.notifyWaiting === 1 ? "persoon wacht" : "mensen wachten"} op bericht dat deze zondag open is`,
        href: eventHref(s.id, "gasten"),
      });
    }
  }

  const pending = await db.execute<{ id: string; name: string | null; email: string; city: string; created_at: Date }>(sql`
    select b.id, b.customer_name as name, b.email, e.city, b.created_at
    from bookings b join events e on e.id = b.event_id
    where b.payment_status = 'pending' and b.created_at > now() - interval '3 days' and e.starts_at > now()
      and not exists (select 1 from bookings p where p.customer_id = b.customer_id and p.payment_status = 'paid' and p.created_at >= b.created_at)
    order by b.created_at desc limit 5`);
  for (const p of pending) {
    todos.push({
      key: `pending-${p.id}`,
      kind: "pending",
      sunday: null,
      tone: "soon",
      title: `Niet afgerond: ${p.name?.trim() || p.email}`,
      detail: `Begon een boeking voor ${p.city} maar betaalde niet`,
      href: `mailto:${p.email}`,
    });
  }

  const drafts = await db.execute<{ id: string; city: string; starts_at: Date; seats: number }>(sql`
    select e.id, e.city, e.starts_at, sum(b.seats)::int as seats
    from events e join bookings b on b.event_id = e.id and b.payment_status = 'paid' and b.lifecycle_status = 'active'
    where e.workflow_status <> 'published' and e.starts_at > now() and b.amount_cents > 0
    group by e.id order by e.starts_at`);
  for (const d of drafts) {
    todos.push({
      key: `draft-${d.id}`,
      kind: "draft",
      sunday: null,
      tone: "urgent",
      title: `Betaalde gast op een concepttafel`,
      detail: `${d.city}: ${d.seats} betaalde ${d.seats === 1 ? "plek" : "plekken"} op een tafel die niet online staat`,
      href: eventHref(d.id, "gasten"),
    });
  }

  const reports = await db.execute<{ id: string; event_id: string; name: string | null; email: string; city: string; body: string }>(sql`
    select r.id, r.event_id, b.customer_name as name, b.email, e.city, r.body
    from feedback_reports r join bookings b on b.id = r.booking_id join events e on e.id = r.event_id
    where r.created_at > now() - interval '30 days' and ${sql.raw(REAL_REPORT_SQL)}
    order by r.created_at desc`);
  for (const r of reports) {
    todos.push({
      key: `report-${r.id}`,
      kind: "report",
      sunday: null,
      tone: "urgent",
      title: `Melding van ${r.name?.trim() || r.email} (${r.city})`,
      detail: r.body.length > 90 ? `${r.body.slice(0, 90)}...` : r.body,
      href: eventHref(r.event_id, "feedback"),
    });
  }

  // The automatic Sunday mails: guests still without one more than an hour after its time.
  for (const kind of AUTO_MAIL_KINDS) {
    for (const eventId of await dueAutoMailEvents(kind, new Date(now.getTime() - 70 * 60_000))) {
      const ctx = await loadSundayMailContext(eventId);
      if (!ctx || (kind === "feedback" && ctx.schedule.feedback)) continue;
      const open = mailRecipients(ctx, kind).filter((g) => !sentAuto(kind, g)).length;
      if (open === 0) continue;
      todos.push({
        key: `${kind}-${eventId}`,
        kind: "mail",
        sunday: null,
        tone: "urgent",
        title: `${kind === "confirm" ? "Kom je zondag?" : kind === "confirmAgain" ? "Herinnering kom je zondag?" : kind === "feedback" ? "Feedbackmail" : kind === "reminder" ? "Herinnering feedback" : "Ze vonden je gezellig"} ${ctx.city} niet verstuurd`,
        detail: `${open} ${open === 1 ? "gast heeft" : "gasten hebben"} hem nog niet (dagelijkse mail-limiet of fout)`,
        href: eventHref(eventId, "mails"),
      });
    }
  }

  const order = { urgent: 0, soon: 1, info: 2 } as const;
  todos.sort((a, b) => order[a.tone] - order[b.tone]);
  // Remember when each item came up; items that went away start over if they return.
  const keys = todos.map((t) => t.key);
  if (keys.length > 0 && !opts.readOnly) {
    await db.insert(adminTodos).values(keys.map((key) => ({ key }))).onConflictDoNothing();
  }
  if (!opts.readOnly) await db.delete(adminTodos).where(keys.length > 0 ? notInArray(adminTodos.key, keys) : undefined);
  const seen = new Map((await db.select().from(adminTodos)).map((r) => [r.key, r]));
  const items: TodoItem[] = todos.map((t) => ({ ...t, since: (seen.get(t.key)?.firstSeenAt ?? now).toISOString() }));
  const isDismissed = (t: TodoItem) => seen.get(t.key)?.dismissedDetail === t.detail;

  const monthKey = today.slice(0, 7);
  const [month] = await db.execute<{ revenue: number; seats: number }>(sql`
    select coalesce(sum(b.amount_cents), 0)::int as revenue, coalesce(sum(b.seats), 0)::int as seats
    from bookings b join events e on e.id = b.event_id
    where b.payment_status = 'paid' and b.lifecycle_status in ('active', 'transferred')
      and to_char(e.starts_at at time zone 'Europe/Amsterdam', 'YYYY-MM') = ${monthKey}`);

  // Paid bookings and members' own seats (€0), with whether it was their first.
  const recent = await db.execute<{
    id: string;
    name: string | null;
    city: string;
    starts_at: Date;
    created_at: Date;
    seats: number;
    customer_id: string | null;
    photo_url: string | null;
    member: boolean;
    earlier: boolean;
  }>(sql`
    select b.id, b.customer_name as name, e.city, e.starts_at, b.created_at, b.seats, b.customer_id, c.photo_url,
      b.membership_id is not null as member,
      exists (select 1 from bookings p where p.customer_id = b.customer_id and p.payment_status = 'paid' and p.created_at < b.created_at) as earlier
    from bookings b join events e on e.id = b.event_id left join customers c on c.id = b.customer_id
    where b.payment_status = 'paid' and (b.amount_cents > 0 or b.membership_id is not null) and b.transferred_from_booking_id is null
    order by b.created_at desc limit 10`);

  const booked = await db.execute<{ day: string; seats: number; revenue: number }>(sql`
    select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(b.seats), 0)::int as seats, coalesce(sum(b.amount_cents), 0)::int as revenue
    from generate_series(${today}::date - 6, ${today}::date, interval '1 day') d
    left join bookings b on b.payment_status = 'paid' and b.transferred_from_booking_id is null
      and (b.amount_cents > 0 or b.membership_id is not null)
      and (b.created_at at time zone 'Europe/Amsterdam')::date = d::date
    group by 1 order by 1`);

  return {
    sundays,
    todos: items.filter((t) => !isDismissed(t)),
    dismissed: items.filter(isDismissed),
    month: {
      label: new Intl.DateTimeFormat("nl-NL", { month: "long", timeZone: "UTC" }).format(new Date(`${monthKey}-15T12:00:00Z`)),
      revenueCents: month?.revenue ?? 0,
      seats: month?.seats ?? 0,
      targetCents: monthlyTargetCents(monthKey),
    },
    recentBookings: recent.map((r) => ({
      id: r.id,
      name: r.name?.trim() || "Gast",
      city: r.city,
      startsAt: new Date(r.starts_at).toISOString(),
      createdAt: new Date(r.created_at).toISOString(),
      seats: r.seats,
      photoUrl: r.photo_url,
      customerId: r.customer_id,
      tag: r.member ? "lid" : r.earlier ? "terug" : "nieuw",
    })),
    bookedDays: booked.map((d) => ({ day: d.day, seats: d.seats, revenueCents: d.revenue })),
  };
}
