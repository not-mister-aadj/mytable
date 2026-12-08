import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { LIVE_MUSIC, summarizeVenueAnswers, type VenueAnswersSummary } from "@/lib/venue-questions";
import { DISLIKED_REASONS, LIKED_REASONS, onlyKnown } from "@/lib/feedback-reasons";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { EventGuestsView } from "@/components/admin/EventGuestsView";
import { JouwTafelBoard } from "@/components/admin/JouwTafelBoard";
import { FeedbackPanel } from "@/components/admin/FeedbackPanel";
import { SundayMailsPanel } from "@/components/admin/SundayMailsPanel";
import { VenueNotesPanel } from "@/components/admin/VenueNotesPanel";
import { GuestHistoryProvider } from "@/components/admin/GuestHistoryChips";
import { guestHistories, loadTableHistory } from "@/lib/admin/table-history";
import { notesForEvent } from "@/lib/admin/venue-notes";
import { bookingFeedback, bookings, customers, eventGroups, eventVenues, events, feedbackReports, venues } from "@/db/schema";
import { sundayNumberSql } from "@/lib/admin/sunday-number";
import { getDb } from "@/db/index";
import { requireAdmin } from "@/lib/admin-auth";
import { adminPath, getSiteUrl, resolveHostname } from "@/lib/admin-url";
import { SundayMailTimeline } from "@/components/admin/SundayMailTimeline";
import { loadSundayTimeline } from "@/lib/admin/mail-overview";
import { defaultScheduleAt, loadSundayMailContext, mailBlocker, type ScheduledMail } from "@/lib/admin/sunday-mails";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";
import { formatEventAdminListDate } from "@/lib/event-datetime-local";
import { getEventTicketsData } from "@/lib/event-tickets-data";
import { loadEventBoard } from "@/lib/jouw-tafel/groups-server";
import { tablePageUrl } from "@/lib/table-page";
import { setCapacityAction } from "./settings-actions";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> };

const TABS = [
  { id: "gasten", label: "Gasten" },
  { id: "tafelindeling", label: "Tafelindeling" },
  { id: "bar", label: "Bar" },
  { id: "mails", label: "Mails" },
  { id: "feedback", label: "Feedback" },
  { id: "instellingen", label: "Instellingen" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** One Sunday: its guests, how they sit, the mails they get, its settings. */
export default async function EventGuestsPage({ params, searchParams }: Props) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = getDb();
  const [event] = await db.select().from(events).where(eq(events.id, id)).limit(1);
  if (!event) notFound();

  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3001";
  const hostname = resolveHostname(host) ?? host.split(":")[0].toLowerCase();

  const isSunday = event.experienceType === SUNDAY_SOCIAL_TYPE || event.experienceType === JOUW_TAFEL_TYPE;
  const visibleTabs = isSunday ? TABS : TABS.filter((t) => t.id === "gasten" || t.id === "instellingen");
  const requested = (await searchParams).tab;
  const tab: TabId = visibleTabs.some((t) => t.id === requested) ? (requested as TabId) : "gasten";
  const tabHref = (t: TabId) => adminPath(`/events/${id}/guests${t === "gasten" ? "" : `?tab=${t}`}`, hostname);

  const pct = event.capacity > 0 ? Math.min(100, Math.round((event.spotsSold / event.capacity) * 100)) : 0;
  const publicUrl = `${getSiteUrl()}/nl/agenda/${event.slug}`;

  return (
    <div className="space-y-6">
      <header>
        <Link href={adminPath("/events", hostname)} className="text-sm text-wine/55 transition hover:text-burgundy">
          ← Alle zondagen
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-serif text-3xl text-burgundy">
              {event.city} · {formatEventAdminListDate(new Date(event.startsAt), "nl", { weekday: "short" })}
            </h1>
            <p className="mt-1 text-sm text-wine/60">{event.nameNl}</p>
          </div>
          <div className="w-full max-w-xs">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-wine/60">Bezetting</span>
              <span className="tabular-nums text-wine">
                {event.spotsSold}/{event.capacity}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-wine/10">
              <div
                className={`h-full rounded-full ${event.spotsSold >= event.capacity ? "bg-emerald-600" : "bg-burgundy/70"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>
        <nav aria-label="Onderdelen van deze zondag" className="mt-5 flex gap-1 overflow-x-auto border-b border-border-subtle">
          {visibleTabs.map((t) => (
            <Link
              key={t.id}
              href={tabHref(t.id)}
              aria-current={t.id === tab ? "page" : undefined}
              className={`-mb-px whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition ${
                t.id === tab ? "border-burgundy text-burgundy" : "border-transparent text-wine/60 hover:text-burgundy"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </header>

      {tab === "gasten" ? <GuestsTab eventId={id} event={event} /> : null}
      {tab === "tafelindeling" ? <SeatingTab eventId={id} hostname={hostname} publicUrl={publicUrl} /> : null}
      {tab === "bar" ? <BarTab eventId={id} hostname={hostname} seatingHref={tabHref("tafelindeling")} /> : null}
      {tab === "mails" ? <MailsTab eventId={id} /> : null}
      {tab === "feedback" ? <FeedbackTab eventId={id} /> : null}
      {tab === "instellingen" ? (
        <SettingsTab
          eventId={id}
          capacity={event.capacity}
          spotsSold={event.spotsSold}
          editHref={adminPath(`/events/${id}/edit`, hostname)}
          publicUrl={publicUrl}
        />
      ) : null}
    </div>
  );
}

/** Labels from earlier Sundays for every booking on this one.
 *
 * One after the other on purpose: the pool has 3 connections, and with more
 * queries in flight than that postgres.js pipelines them on one connection,
 * which the Supabase transaction pooler sometimes never answers (the page then
 * hung until Vercel's 300 s timeout). loadTableHistory alone runs 3 at once. */
async function historyFor(eventId: string, startsAt: Date) {
  const history = await loadTableHistory();
  const rows = await getDb()
    .select({ bookingId: bookings.id, email: bookings.email, customerId: bookings.customerId })
    .from(bookings)
    .where(and(eq(bookings.eventId, eventId), eq(bookings.paymentStatus, "paid")));
  return guestHistories(history, eventId, startsAt, rows);
}

/** Logs how long one loader took, so a slow or stuck tab shows where in the logs. */
async function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
  const started = Date.now();
  console.info(`[guests] ${label} start`);
  try {
    return await run();
  } finally {
    console.info(`[guests] ${label} ${Date.now() - started}ms`);
  }
}

async function GuestsTab({ eventId, event }: { eventId: string; event: typeof events.$inferSelect }) {
  // Sequential, see historyFor.
  const ticketsData = await timed("tickets", () => getEventTicketsData(eventId));
  const history = await timed("history", () => historyFor(eventId, event.startsAt));
  const answers = await timed("venue answers", () => venueAnswersFor(eventId));
  return (
    <>
    {answers ? <VenueAnswersPanel summary={answers.summary} music={answers.music} /> : null}
    <EventGuestsView
      event={{
        id: event.id,
        nameNl: event.nameNl,
        city: event.city,
        startsAt: event.startsAt,
        spotsSold: event.spotsSold,
        capacity: event.capacity,
        slug: event.slug,
      }}
      tickets={ticketsData.tickets}
      transferTargets={ticketsData.transferTargets}
      history={history}
    />
    </>
  );
}

/** The venue's questions (diet, live music) for this Sunday, when there is something to show. */
async function venueAnswersFor(eventId: string) {
  const rows = await getDb()
    .select({ name: bookings.customerName, email: bookings.email, answers: bookings.venueAnswers, dietaryNotes: bookings.dietaryNotes })
    .from(bookings)
    .where(and(eq(bookings.eventId, eventId), eq(bookings.paymentStatus, "paid"), eq(bookings.lifecycleStatus, "active"), isNull(bookings.cancelledLateAt)));
  const music = LIVE_MUSIC[eventId]?.from ?? null;
  const summary = summarizeVenueAnswers(rows.map((r) => ({ name: r.name?.trim() || r.email, answers: r.answers, dietaryNotes: r.dietaryNotes })));
  return music || summary.answered > 0 || summary.diets.length > 0 ? { summary, music } : null;
}

function VenueAnswersPanel({ summary, music }: { summary: VenueAnswersSummary; music: string | null }) {
  const names = (list: string[]) => (list.length ? list.join(", ") : "-");
  return (
    <section className="rounded-xl border border-border-subtle bg-beige/60 p-5 text-sm">
      <h2 className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">Vragen van de zaak</h2>
      <p className="mt-2 text-wine">
        {summary.answered} van {summary.total} geantwoord
      </p>
      <p className="mt-2 font-medium text-wine">Dieet</p>
      {summary.diets.length ? (
        <ul className="mt-1 space-y-0.5 text-wine/80">
          {summary.diets.map((d) => (
            <li key={d.name + d.notes}>
              {d.name}: {d.notes}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-wine/60">-</p>
      )}
      {music ? (
        <>
          <p className="mt-3 font-medium text-wine">Live muziek vanaf {music}</p>
          <ul className="mt-1 space-y-0.5 text-wine/80">
            <li>Ja ({summary.liveMusic.yes.length}): {names(summary.liveMusic.yes)}</li>
            <li>Misschien ({summary.liveMusic.maybe.length}): {names(summary.liveMusic.maybe)}</li>
            <li>Nee ({summary.liveMusic.no.length}): {names(summary.liveMusic.no)}</li>
          </ul>
        </>
      ) : null}
    </section>
  );
}

async function SeatingTab({ eventId, hostname, publicUrl }: { eventId: string; hostname: string; publicUrl: string }) {
  const board = await loadEventBoard(eventId);
  if (!board) return <p className="text-sm text-wine/60">Deze zondag heeft geen tafelindeling.</p>;
  const [tablePages, history, mailCtx] = await Promise.all([
    Promise.all(board.guests.map(async (g) => [g.bookingId, await tablePageUrl(g.bookingId, "nl", getSiteUrl())] as const)).then(Object.fromEntries),
    historyFor(eventId, new Date(board.event.startsAt)),
    loadSundayMailContext(eventId).catch(() => null),
  ]);
  // "Kom je zondag?": who said yes, and who got it without a yes yet (members never get it).
  const attendance: Record<string, "komt" | "open"> = {};
  for (const g of mailCtx?.guests ?? []) {
    if (g.member) continue;
    if (g.confirmed) attendance[g.bookingId] = "komt";
    else if (g.sentConfirm) attendance[g.bookingId] = "open";
  }
  return (
    <GuestHistoryProvider value={history}>
      <JouwTafelBoard
        board={board}
        tablePages={tablePages}
        attendance={attendance}
        embedded
        calendarHref={adminPath(`/jouw-tafel/kalender?maand=${board.event.startsAt.slice(0, 7)}`, hostname)}
        tablePageHref={publicUrl}
      />
    </GuestHistoryProvider>
  );
}

async function BarTab({ eventId, hostname, seatingHref }: { eventId: string; hostname: string; seatingHref: string }) {
  const [linked, notes] = await Promise.all([
    getDb()
      .select({ id: venues.id, name: venues.name, address: venues.address })
      .from(eventVenues)
      .innerJoin(venues, eq(venues.id, eventVenues.venueId))
      .where(eq(eventVenues.eventId, eventId))
      .orderBy(asc(eventVenues.position)),
    notesForEvent(eventId),
  ]);
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border-subtle bg-beige/60 p-5">
        <h2 className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">Gekoppeld</h2>
        {linked.length === 0 ? (
          <p className="mt-2 text-sm">
            <span className="font-medium text-amber-700">Geen bar</span>
            <span className="text-wine/40"> · </span>
            <Link href={seatingHref} className="text-burgundy hover:underline">
              Koppelen in Tafelindeling
            </Link>
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {linked.map((v) => (
              <li key={v.id}>
                <Link href={adminPath(`/venues/${v.id}`, hostname)} className="font-medium text-wine hover:text-burgundy hover:underline">
                  {v.name}
                </Link>
                {v.address ? <span className="text-sm text-wine/55"> · {v.address}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <VenueNotesPanel notes={notes} eventId={eventId} venues={linked} show="venue" />
    </div>
  );
}

async function MailsTab({ eventId }: { eventId: string }) {
  const loaded = await loadSundayTimeline(eventId);
  if (!loaded) return null;
  const { ctx, steps } = loaded;
  return (
    <div className="space-y-6">
      <SundayMailTimeline steps={steps} />
      <SundayMailsPanel
      eventId={eventId}
      blockers={{
        location: mailBlocker(ctx, "location"),
        confirm: mailBlocker(ctx, "confirm"),
        saturday: mailBlocker(ctx, "saturday"),
        morning: mailBlocker(ctx, "morning"),
        feedback: mailBlocker(ctx, "feedback"),
        reminder: mailBlocker(ctx, "reminder"),
        liked: mailBlocker(ctx, "liked"),
      }}
      plans={{ saturday: planOf(ctx.schedule.saturday), morning: planOf(ctx.schedule.morning), feedback: planOf(ctx.schedule.feedback) }}
      defaultTimes={{
        saturday: localInput(defaultScheduleAt(ctx.startsAt, "saturday")),
        morning: localInput(defaultScheduleAt(ctx.startsAt, "morning")),
        feedback: localInput(defaultScheduleAt(ctx.startsAt, "feedback")),
      }}
      guests={ctx.guests.map((g) => ({
        bookingId: g.bookingId,
        name: g.firstName || g.email,
        groupNumber: g.groupNumber,
        needsIntro: g.needsIntro,
        sentLocation: g.sentLocation,
        sentConfirm: g.sentConfirm,
        confirmed: g.confirmed,
        sentSaturday: g.sentSaturday,
        sentMorning: g.sentMorning,
        sentFeedback: g.sentFeedback,
        sentReminder: g.sentReminder,
        sentLiked: g.sentLiked,
        liked: g.likedBy > 0,
        noShow: g.noShow,
        feedbackDone: g.feedbackGiven || g.reported,
      }))}
      />
    </div>
  );
}

async function FeedbackTab({ eventId }: { eventId: string }) {
  const db = getDb();
  const [rows, guests, venue, reports] = await Promise.all([
    db
      .select({
        f: bookingFeedback,
        name: bookings.customerName,
        email: bookings.email,
        group: eventGroups.number,
        profilePhoto: customers.photoUrl,
        sundayNumber: sundayNumberSql(bookings.email, events.startsAt),
      })
      .from(bookingFeedback)
      .innerJoin(bookings, eq(bookings.id, bookingFeedback.bookingId))
      .innerJoin(events, eq(events.id, bookings.eventId))
      .leftJoin(eventGroups, eq(eventGroups.id, bookings.groupId))
      .leftJoin(customers, sql`${customers.emailNormalized} = lower(trim(${bookings.email}))`)
      .where(eq(bookingFeedback.eventId, eventId)),
    db
      .select({ id: bookings.id, name: bookings.customerName, noShowAt: bookings.noShowAt })
      .from(bookings)
      .where(and(eq(bookings.eventId, eventId), eq(bookings.paymentStatus, "paid"), eq(bookings.lifecycleStatus, "active"))),
    db
      .select({ name: venues.name })
      .from(eventVenues)
      .innerJoin(venues, eq(venues.id, eventVenues.venueId))
      .where(eq(eventVenues.eventId, eventId))
      .orderBy(asc(eventVenues.position))
      .limit(1),
    db
      .select({ r: feedbackReports, name: bookings.customerName, email: bookings.email })
      .from(feedbackReports)
      .innerJoin(bookings, eq(bookings.id, feedbackReports.bookingId))
      .where(eq(feedbackReports.eventId, eventId))
      .orderBy(desc(feedbackReports.createdAt)),
  ]);
  const nameOf = new Map(guests.map((g) => [g.id, g.name?.trim().split(/\s+/)[0] ?? "Gast"]));
  // "Was er iemand niet?": per guest, who said they weren't there.
  const reportedBy = new Map<string, string[]>();
  for (const r of rows) {
    for (const id of r.f.missing ?? []) reportedBy.set(id, [...(reportedBy.get(id) ?? []), r.name?.trim().split(/\s+/)[0] ?? "Gast"]);
  }
  const missing = guests
    .filter((g) => reportedBy.has(g.id))
    .map((g) => ({ bookingId: g.id, name: g.name?.trim() || "Gast", by: reportedBy.get(g.id)!, noShow: Boolean(g.noShowAt) }));
  return (
    <FeedbackPanel
      eventId={eventId}
      venueName={venue[0]?.name ?? null}
      guests={guests.length}
      missing={missing}
      reports={reports.map(({ r, name, email }) => ({
        id: r.id,
        by: name?.trim() || email,
        email,
        about: [
          ...r.about.map((id) => nameOf.get(id) ?? "?"),
          ...(r.aboutVenue ? [venue[0]?.name ?? "de bar"] : []),
          ...(r.aboutOther ? [r.aboutOtherNote ? `iemand anders: ${r.aboutOtherNote}` : "iemand anders"] : []),
        ],
        body: r.body,
        contactOk: r.contactOk,
        createdAt: r.createdAt.toISOString(),
        withdrawnAt: r.withdrawnAt?.toISOString() ?? null,
      }))}
      rows={rows
        .filter((r) => r.f.mood)
        .map((r) => ({
          id: r.f.id,
          name: r.name?.trim() || r.email,
          group: r.group ?? null,
          mood: r.f.mood,
          venueMood: r.f.venueMood,
          venueRating: r.f.venueRating,
          spend: r.f.spendRange,
          liked: onlyKnown(LIKED_REASONS, r.f.liked),
          highlight: r.f.highlight,
          disliked: onlyKnown(DISLIKED_REASONS, r.f.disliked),
          improve: r.f.improve,
          quoteConsent: r.f.quoteConsent,
          photoUrl: r.profilePhoto ?? r.f.photoUrl,
          sundayNumber: r.sundayNumber ?? null,
          contactOk: r.f.contactOk,
          email: r.email,
          wantToSee: (r.f.wantToSee ?? []).map((id) => nameOf.get(id) ?? "?"),
          used: Boolean(r.f.usedAt),
          completed: Boolean(r.f.completedAt),
        }))}
    />
  );
}

/** "2026-10-24T16:00" in Amsterdam, for a datetime-local field. */
function localInput(d: Date) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
  return parts.replace(" ", "T");
}

/** A planned send still to come; once its time has passed it counts as sent. */
function planOf(plan: ScheduledMail | undefined) {
  if (!plan || Date.parse(plan.at) <= Date.now()) return null;
  const label = new Intl.DateTimeFormat("nl-NL", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Amsterdam",
  }).format(new Date(plan.at));
  return { label, count: plan.ids.length, bookingIds: plan.ids.map((i) => i.bookingId) };
}

function SettingsTab({
  eventId,
  capacity,
  spotsSold,
  editHref,
  publicUrl,
}: {
  eventId: string;
  capacity: number;
  spotsSold: number;
  editHref: string;
  publicUrl: string;
}) {
  const save = setCapacityAction.bind(null, eventId);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form action={save} className="rounded-xl border border-border-subtle bg-beige/60 p-5">
        <label htmlFor="capacity" className="font-medium text-wine">
          Aantal plekken
        </label>
        <p className="mt-1 text-sm text-wine/60">
          {spotsSold} verkocht. Tafels vullen per 5, dus 10 extra plekken zijn twee tafels.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <input
            id="capacity"
            name="capacity"
            type="number"
            min={Math.max(1, spotsSold)}
            max={200}
            defaultValue={capacity}
            className="w-24 rounded-full border border-border-subtle bg-cream px-3 py-1.5 text-sm text-wine"
          />
          <button type="submit" className="rounded-full bg-burgundy px-4 py-1.5 text-sm font-medium text-cream hover:bg-burgundy/90">
            Opslaan
          </button>
        </div>
      </form>
      <div className="rounded-xl border border-border-subtle bg-beige/60 p-5">
        <p className="font-medium text-wine">Meer</p>
        <ul className="mt-2 space-y-2 text-sm">
          <li>
            <Link href={editHref} prefetch={false} className="text-burgundy hover:underline">
              Tafel bewerken (tekst, foto&apos;s, locatie, publicatie)
            </Link>
          </li>
          <li>
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">
              Publieke pagina
            </a>
          </li>
          <li>
            <a href={`/api/admin/events/${eventId}/guests/export`} className="text-burgundy hover:underline">
              Gastenlijst als Excel
            </a>
          </li>
        </ul>
      </div>
    </div>
  );
}
