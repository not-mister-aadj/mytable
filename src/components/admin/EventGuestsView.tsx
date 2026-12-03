"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useMemo, useState, useTransition } from "react";
import {
  markBookingNoShowAction,
  removeBookingFromEventAction,
  resendBookingConfirmationAction,
  transferBookingToEventAction,
} from "@/app/admin/(dashboard)/events/actions";
import { adminPath } from "@/lib/admin-url";
import { formatSeatingPreference, isSeatingPreference } from "@/lib/booking-seating";
import {
  formatTableLanguagePreference,
  isTableLanguagePreference,
} from "@/lib/booking-table-language";
import type {
  EventTicketRow,
  TransferTargetEvent,
} from "@/lib/event-tickets-types";
import { formatEventAdminListDate } from "@/lib/event-datetime-local";
import { EmailPreviewDialog } from "@/components/admin/EmailPreviewDialog";
import { GuestAvatar } from "@/components/admin/GuestAvatar";
import { GuestHistoryChips, GuestHistoryContext, useMissedSundays } from "@/components/admin/GuestHistoryChips";
import type { GuestHistory } from "@/lib/admin/table-history";

type EventSummary = {
  id: string;
  nameNl: string;
  city: string;
  startsAt: Date | string;
  spotsSold: number;
  capacity: number;
  slug: string;
};

function formatEventDate(iso: string) {
  return formatEventAdminListDate(new Date(iso), "nl", { weekday: "short" });
}

function guestLabel(ticket: EventTicketRow) {
  return ticket.customerName?.trim() || "Gast zonder naam";
}

function GuestNotes({ ticket }: { ticket: EventTicketRow }) {
  const notes: string[] = [];

  if (
    ticket.seatingPreference &&
    isSeatingPreference(ticket.seatingPreference)
  ) {
    notes.push(formatSeatingPreference(ticket.seatingPreference, "nl"));
  }
  if (
    ticket.seatingPreference === "join_others" &&
    ticket.tableLanguagePreference &&
    isTableLanguagePreference(ticket.tableLanguagePreference)
  ) {
    notes.push(
      formatTableLanguagePreference(ticket.tableLanguagePreference, "nl"),
    );
  }
  if (ticket.dietaryNotes?.trim()) {
    notes.push(ticket.dietaryNotes.trim());
  }

  if (notes.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {notes.map((note) => (
        <span
          key={note}
          className="inline-flex rounded-full bg-wine/[0.05] px-2.5 py-1 text-xs text-wine/65 ring-1 ring-inset ring-border-subtle/60"
        >
          {note}
        </span>
      ))}
    </div>
  );
}

const shortDate = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
const longDateTime = new Intl.DateTimeFormat("nl-NL", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Amsterdam",
});

/** "Vragen ingevuld" when the open questions have an answer, "Deels" when
 * only a click (talker/listener or wine) came in, "Vragen open" otherwise. */
function introState(ticket: EventTicketRow): { label: string; className: string } {
  const { intro } = ticket;
  const open = [intro.askMeAbout, intro.favoriteSpot, intro.intoNow].some((v) => v?.trim());
  const date = intro.answeredAt ? ` · ${shortDate.format(new Date(intro.answeredAt))}` : "";
  if (open) {
    return { label: `Vragen ingevuld${date}`, className: "bg-emerald-50 text-emerald-800 ring-emerald-200/70" };
  }
  if (intro.answeredAt) {
    return { label: `Deels ingevuld${date}`, className: "bg-amber-50 text-amber-900 ring-amber-200/80" };
  }
  return { label: "Vragen open", className: "bg-orange-50 text-orange-900 ring-orange-300/70" };
}

function IntroAnswers({ ticket }: { ticket: EventTicketRow }) {
  const { intro } = ticket;
  const rows = [
    ["Aan tafel", intro.conversationStyle ? (CONVERSATION_STYLE_LABELS[intro.conversationStyle] ?? intro.conversationStyle) : null],
    ["Vraag me over", intro.askMeAbout],
    ["Favoriete plek", intro.favoriteSpot],
    ["Wijn", intro.wine ? (WINE_LABELS[intro.wine] ?? intro.wine) : null],
    ["Nu into", intro.intoNow],
    ["+1", ticket.seats === 2 ? intro.plusOneName : null],
  ] as const;
  const filled = rows.filter(([, value]) => value?.trim());
  return (
    <div className="mt-2 rounded-xl border border-border-subtle bg-cream px-3.5 py-3 text-sm">
      {filled.length > 0 ? (
        <dl className="space-y-1">
          {filled.map(([label, value]) => (
            <div key={label} className="flex gap-2">
              <dt className="w-28 shrink-0 text-wine/50">{label}</dt>
              <dd className="text-wine">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-wine/55">Nog niets ingevuld.</p>
      )}
      <p className="mt-2 text-xs text-wine/45">
        Delen met tafelgenoten: {intro.shareConsent ? "ja" : "nee"}
        {intro.requestSentAt ? ` · vragenmail ${shortDate.format(new Date(intro.requestSentAt))}` : ""}
      </p>
    </div>
  );
}


function TransferDestinationBlock({ ticket }: { ticket: EventTicketRow }) {
  if (!ticket.transferDestination) return null;

  const dest = ticket.transferDestination;

  return (
    <div className="mt-3 rounded-xl border border-orange-200/80 bg-orange-50/70 px-3 py-2.5 text-xs text-orange-950">
      <p className="font-semibold uppercase tracking-[0.05em] text-orange-800/80">
        Verplaatst naar
      </p>
      <p className="mt-1 font-medium">{dest.nameNl}</p>
      <p className="text-orange-900/75">
        {dest.city} · {formatEventDate(dest.startsAt)}
      </p>
      {ticket.transferredBy ? (
        <p className="mt-1 text-orange-900/60">Door {ticket.transferredBy}</p>
      ) : null}
      <Link
        href={adminPath(`/events/${dest.eventId}/guests`)}
        className="mt-2 inline-flex items-center gap-1 font-medium text-orange-900 underline-offset-2 hover:underline"
      >
        Open doeltafel →
      </Link>
    </div>
  );
}

function GuestActions({
  ticket,
  eventId,
  targets,
  onChanged,
  layout = "card",
}: {
  ticket: EventTicketRow;
  eventId: string;
  targets: TransferTargetEvent[];
  onChanged: () => void;
  layout?: "card" | "inline";
}) {
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const isTransferred = ticket.lifecycleStatus === "transferred";

  const eligibleTargets = useMemo(
    () => targets.filter((t) => t.spotsAvailable >= ticket.seats),
    [targets, ticket.seats],
  );

  function handleTransfer() {
    if (!targetId) return;
    setError(null);
    startTransition(async () => {
      const result = await transferBookingToEventAction(ticket.id, targetId);
      if (result.error) {
        setError(result.error);
        return;
      }
      setTargetId("");
      onChanged();
    });
  }

  function handleResendConfirmation() {
    setError(null);
    startTransition(async () => {
      const result = await resendBookingConfirmationAction(ticket.id);
      if (result.error) {
        setError(result.error);
        return;
      }
      alert("Bevestigingsmail verstuurd.");
    });
  }

  function handleNoShow() {
    const undo = Boolean(ticket.noShowAt);
    const name = guestLabel(ticket);
    const confirmed = confirm(
      undo
        ? `"Niet gekomen" terugdraaien voor ${name}? Een mail die al is verstuurd, blijft verstuurd.`
        : ticket.isMember
          ? `${name} markeren als niet gekomen?

Dit is een lid: de eerste keer krijgt ze een vriendelijke waarschuwing, daarna kan ze een maand niet boeken (het lidmaatschap loopt door). Ze krijgt daar een mail over.`
          : `${name} markeren als niet gekomen?`,
    );
    if (!confirmed) return;
    setError(null);
    startTransition(async () => {
      const result = await markBookingNoShowAction(ticket.id, undo);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.notice) alert(result.notice);
      onChanged();
    });
  }

  function handleRemove() {
    const name = guestLabel(ticket);
    const confirmed = confirm(
      `Weet je zeker dat je ${name} wilt verwijderen van deze tafel?\n\n` +
        `${ticket.seats} ${ticket.seats === 1 ? "plek wordt" : "plekken worden"} vrijgegeven. ` +
        "Dit annuleert het ticket in MyTable. Stripe wordt niet automatisch terugbetaald.",
    );
    if (!confirmed) return;

    setError(null);
    startTransition(async () => {
      const result = await removeBookingFromEventAction(ticket.id, eventId);
      if (result.error) {
        setError(result.error);
        return;
      }
      onChanged();
    });
  }

  if (isTransferred) {
    return (
      <p className="text-xs text-wine/50">
        Alleen ter referentie - telt niet mee voor bezetting.
      </p>
    );
  }

  const transferRow = (
    <div
      className={
        layout === "card"
          ? "flex flex-col gap-2 sm:flex-row sm:items-center"
          : "flex min-w-[240px] flex-col gap-2"
      }
    >
      <select
        value={targetId}
        onChange={(e) => setTargetId(e.target.value)}
        disabled={isPending || eligibleTargets.length === 0}
        className="w-full rounded-xl border border-border-subtle bg-cream px-3 py-2 text-sm text-wine outline-none focus:border-burgundy/40 focus:ring-2 focus:ring-burgundy/10 disabled:opacity-50"
        aria-label={`Verplaats ${guestLabel(ticket)}`}
      >
        <option value="">
          {eligibleTargets.length === 0
            ? "Geen tafel met plek"
            : "Verplaats naar…"}
        </option>
        {eligibleTargets.map((target) => (
          <option key={target.id} value={target.id}>
            {target.nameNl} · {target.city} · {formatEventDate(target.startsAt)}{" "}
            ({target.spotsAvailable} vrij)
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={handleTransfer}
        disabled={!targetId || isPending}
        className="shrink-0 rounded-full bg-burgundy px-4 py-2 text-sm font-medium text-cream transition hover:bg-burgundy/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Verplaats
      </button>
    </div>
  );

  const actionButtons = (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={handleResendConfirmation}
        disabled={isPending}
        className="rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm font-medium text-wine/75 transition hover:border-burgundy/25 hover:bg-beige disabled:cursor-not-allowed disabled:opacity-50"
      >
        Mail opnieuw
      </button>
      {ticket.eventStarted ? (
        <button
          type="button"
          onClick={handleNoShow}
          disabled={isPending}
          className="rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm font-medium text-wine/75 transition hover:border-burgundy/25 hover:bg-beige disabled:cursor-not-allowed disabled:opacity-50"
        >
          {ticket.noShowAt ? "Toch gekomen" : "Niet gekomen"}
        </button>
      ) : null}
      <button
        type="button"
        onClick={handleRemove}
        disabled={isPending}
        className="rounded-full border border-red-800/20 bg-cream px-4 py-2 text-sm font-medium text-red-900 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isPending ? "Bezig…" : "Verwijder"}
      </button>
    </div>
  );

  return (
    <div className={layout === "card" ? "mt-4 space-y-3 border-t border-border-subtle/60 pt-4" : "space-y-2"}>
      {transferRow}
      {actionButtons}
      {error ? <p className="text-xs text-red-800">{error}</p> : null}
    </div>
  );
}

const CONVERSATION_STYLE_LABELS: Record<string, string> = {
  talker: "Prater",
  listener: "Luisteraar",
  both: "Allebei",
};

const WINE_LABELS: Record<string, string> = {
  red: "Rood",
  white: "Wit",
  bubbles: "Bubbels",
};


const MOOD_SHORT: Record<string, string> = { great: "Geweldig", good: "Leuk", meh: "Matig", bad: "Niet leuk" };

type Filter = "alle" | "nieuw" | "lid" | "vragen" | "bevestigd" | "afgezegd" | "verplaatst";
type Sort = "naam" | "geboekt";

const CONFIRM_KIND = /kom je zondag|are you coming/i;

function questionsDone(ticket: EventTicketRow): "yes" | "half" | "no" {
  const { intro } = ticket;
  if ([intro.askMeAbout, intro.favoriteSpot, intro.intoNow].some((v) => v?.trim())) return "yes";
  return intro.answeredAt ? "half" : "no";
}

/** Asked "Kom je zondag?" and no yes yet. */
function waitsForConfirm(ticket: EventTicketRow): boolean {
  return !ticket.confirmedAt && ticket.emails.some((m) => CONFIRM_KIND.test(m.subject));
}

function isActive(ticket: EventTicketRow): boolean {
  return ticket.lifecycleStatus === "active" && !ticket.cancelledLateAt;
}

function Mark({ state, title }: { state: "yes" | "half" | "wait" | "no" | "none"; title: string }) {
  if (state === "none") return <span className="sr-only">{title}</span>;
  const look = {
    yes: { cls: "text-emerald-600", path: "M5 12.5l4.5 4.5L19 7.5" },
    half: { cls: "text-amber-600", path: "M6 12h12" },
    wait: { cls: "text-amber-600", path: "M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z" },
    no: { cls: "text-wine/25", path: "M12 12h.01" },
  }[state];
  return (
    <svg viewBox="0 0 24 24" className={`h-4 w-4 ${look.cls}`} fill="none" stroke="currentColor" strokeWidth={state === "no" ? 4 : 2.2} strokeLinecap="round" strokeLinejoin="round" aria-label={title} role="img">
      <title>{title}</title>
      <path d={look.path} />
    </svg>
  );
}

const tagCls = "rounded-full px-2 py-0.5 text-[11px] font-semibold leading-tight";

/** The tags that matter at a glance; everything else is in the unfolded part. */
function RowTags({ ticket }: { ticket: EventTicketRow }) {
  const h = useContext(GuestHistoryContext)[ticket.id];
  return (
    <span className="flex flex-wrap items-center gap-1">
      {h ? (
        <span className={`${tagCls} ${h.before === 0 ? "bg-sky-50 text-sky-900" : "bg-wine/[0.06] text-wine/65"}`}>
          {h.before === 0 ? "Nieuw" : `${h.before + 1}e keer`}
          {h.lastMood ? ` · ${MOOD_SHORT[h.lastMood]}` : ""}
        </span>
      ) : null}
      {ticket.isMember ? <span className={`${tagCls} bg-gold/15 text-[#7d5c2c]`}>Lid</span> : null}
      {ticket.seats >= 2 ? <span className={`${tagCls} bg-amber-50 text-amber-900`}>+{ticket.seats - 1}</span> : null}
      {ticket.dietaryNotes?.trim() ? (
        <span className={`${tagCls} max-w-[14rem] truncate bg-red-50 text-red-900`} title={ticket.dietaryNotes.trim()}>
          {ticket.dietaryNotes.trim()}
        </span>
      ) : null}
      {h && h.missed > 0 ? <span className={`${tagCls} bg-red-600 text-white`}>{h.missed}× gemist</span> : null}
      {h && (h.reported.length > 0 || h.reportedBy.length > 0) ? <span className={`${tagCls} bg-red-100 text-red-900`}>Melding</span> : null}
      {ticket.cancelledLateAt ? <span className={`${tagCls} bg-red-50 text-red-900`}>Afgezegd</span> : null}
      {ticket.lifecycleStatus === "transferred" ? <span className={`${tagCls} bg-orange-50 text-orange-900`}>Verplaatst</span> : null}
      {ticket.noShowAt ? <span className={`${tagCls} bg-red-50 text-red-900`}>Niet gekomen</span> : null}
    </span>
  );
}

function MailLinks({ ticket }: { ticket: EventTicketRow }) {
  const [preview, setPreview] = useState<EventTicketRow["emails"][number] | null>(null);
  return (
    <>
      {ticket.emails.length === 0 ? (
        <span className="text-wine/40">-</span>
      ) : (
        ticket.emails.map((mail, i) => (
          <span key={mail.id} className="inline-flex items-center">
            {i > 0 ? <span className="mx-1 text-wine/25">·</span> : null}
            <button
              type="button"
              onClick={() => setPreview(mail)}
              title={`${mail.subject} · ${longDateTime.format(new Date(mail.sentAt))}`}
              className="underline decoration-wine/25 underline-offset-2 transition hover:text-burgundy hover:decoration-burgundy/50"
            >
              {mail.kind} {shortDate.format(new Date(mail.sentAt))}
            </button>
          </span>
        ))
      )}
      {preview ? (
        <EmailPreviewDialog logId={preview.id} subject={preview.subject} sentAt={preview.sentAt} to={ticket.email} onClose={() => setPreview(null)} />
      ) : null}
    </>
  );
}

function GuestDetail({
  ticket,
  eventId,
  targets,
  onChanged,
}: {
  ticket: EventTicketRow;
  eventId: string;
  targets: TransferTargetEvent[];
  onChanged: () => void;
}) {
  const state = introState(ticket);
  return (
    <div className="border-t border-border-subtle/50 bg-cream/60 px-4 pb-5 pt-3 text-sm sm:pl-[4.25rem]">
      <p className="text-wine/70">
        <span className="break-all">{ticket.email}</span>
        <span className="mx-1.5 text-wine/25">·</span>
        <span className="font-mono text-xs tracking-wide">{ticket.reservationCode}</span>
        <span className="mx-1.5 text-wine/25">·</span>
        {ticket.seats} {ticket.seats === 1 ? "plek" : "plekken"} · {ticket.amountLabel}
        {ticket.customerId ? (
          <>
            <span className="mx-1.5 text-wine/25">·</span>
            <Link href={adminPath(`/customers/${ticket.customerId}`)} className="font-medium text-burgundy underline-offset-2 hover:underline">
              Klantprofiel
            </Link>
          </>
        ) : null}
      </p>
      <GuestNotes ticket={ticket} />
      <GuestHistoryChips bookingId={ticket.id} />
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-wine/40">{state.label}</p>
      <IntroAnswers ticket={ticket} />
      <p className="mt-3 flex flex-wrap items-center gap-y-1 text-xs text-wine/60">
        <span className="mr-1.5 text-wine/40">Mails</span>
        <MailLinks ticket={ticket} />
      </p>
      {ticket.lifecycleStatus === "transferred" ? <TransferDestinationBlock ticket={ticket} /> : null}
      <div className="mt-1">
        <GuestActions ticket={ticket} eventId={eventId} targets={targets} onChanged={onChanged} layout="card" />
      </div>
    </div>
  );
}

const ROW_COLS = "grid-cols-[2.5rem_minmax(0,1fr)_1.25rem_1.25rem_1rem] items-center gap-x-3 sm:grid-cols-[2.5rem_minmax(0,1fr)_3rem_8.5rem_3.5rem_3.5rem_1rem]";
const ROW_GRID = `grid ${ROW_COLS}`;

function GuestRow({
  ticket,
  open,
  onToggle,
  ...rest
}: {
  ticket: EventTicketRow;
  open: boolean;
  onToggle: () => void;
  eventId: string;
  targets: TransferTargetEvent[];
  onChanged: () => void;
}) {
  const missed = useMissedSundays(ticket.id) > 0;
  const gone = !isActive(ticket);
  const last = ticket.emails[ticket.emails.length - 1];
  const q = questionsDone(ticket);
  const confirm = ticket.confirmedAt ? "yes" : waitsForConfirm(ticket) ? "wait" : "none";
  return (
    <li className={`border-t border-border-subtle/50 first:border-t-0 ${missed ? "bg-red-50/70" : ""}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className={`${ROW_GRID} w-full px-4 py-2.5 text-left transition hover:bg-cream/70 ${open ? "bg-cream/60" : ""}`}>
        <span className={gone ? "opacity-45" : ""}>
          <GuestAvatar name={guestLabel(ticket)} photoUrl={ticket.photoUrl} size={40} />
        </span>
        <span className="min-w-0">
          <span className={`block truncate font-medium ${gone ? "text-wine/45" : "text-wine"}`}>{guestLabel(ticket)}</span>
          <span className="mt-0.5 block">
            <RowTags ticket={ticket} />
          </span>
        </span>
        <span className="hidden text-center text-xs font-semibold tabular-nums text-wine/60 sm:block">
          {ticket.groupNumber ? `G${ticket.groupNumber}` : <span className="text-wine/25">-</span>}
        </span>
        <span className="hidden truncate text-xs text-wine/50 sm:block" title={last?.subject}>
          {last ? `${last.kind} ${shortDate.format(new Date(last.sentAt))}` : "-"}
        </span>
        <span className="flex justify-center">
          {gone ? null : <Mark state={q === "yes" ? "yes" : q === "half" ? "half" : "no"} title={q === "yes" ? "Vragen ingevuld" : q === "half" ? "Deels ingevuld" : "Vragen open"} />}
        </span>
        <span className="flex justify-center">
          {gone ? null : <Mark state={confirm} title={confirm === "yes" ? "Komt" : confirm === "wait" ? "Nog geen antwoord op Kom je zondag?" : "Nog niet gevraagd"} />}
        </span>
        <svg viewBox="0 0 20 20" className={`h-4 w-4 text-wine/35 transition ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path d="M5 8l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? <GuestDetail ticket={ticket} {...rest} /> : null}
    </li>
  );
}

export function EventGuestsView({
  event,
  tickets,
  transferTargets,
  history,
}: {
  event: EventSummary;
  tickets: EventTicketRow[];
  transferTargets: TransferTargetEvent[];
  /** Labels from earlier Sundays, per booking id. */
  history?: Record<string, GuestHistory>;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("alle");
  const [sort, setSort] = useState<Sort>("naam");
  const [openId, setOpenId] = useState<string | null>(null);
  const hist = history ?? {};

  const tests: Record<Filter, (t: EventTicketRow) => boolean> = {
    alle: (t) => t.lifecycleStatus === "active",
    nieuw: (t) => isActive(t) && hist[t.id]?.before === 0,
    lid: (t) => isActive(t) && t.isMember,
    vragen: (t) => isActive(t) && questionsDone(t) !== "yes",
    bevestigd: (t) => isActive(t) && waitsForConfirm(t),
    afgezegd: (t) => t.lifecycleStatus === "active" && Boolean(t.cancelledLateAt),
    verplaatst: (t) => t.lifecycleStatus === "transferred",
  };
  const FILTERS: Array<{ id: Filter; label: string }> = [
    { id: "alle", label: "Alle" },
    { id: "nieuw", label: "Nieuw" },
    { id: "lid", label: "Lid" },
    { id: "vragen", label: "Vragen open" },
    { id: "bevestigd", label: "Niet bevestigd" },
    { id: "afgezegd", label: "Afgezegd" },
    { id: "verplaatst", label: "Verplaatst" },
  ];
  const count = (f: Filter) => tickets.filter(tests[f]).length;
  const seats = tickets.filter(isActive).reduce((n, t) => n + t.seats, 0);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tickets.filter((t) =>
      q
        ? [guestLabel(t), t.email, t.reservationCode, t.dietaryNotes ?? ""].join(" ").toLowerCase().includes(q)
        : tests[filter](t),
    );
    return list.sort((a, b) =>
      sort === "geboekt" ? b.createdAt.localeCompare(a.createdAt) : guestLabel(a).localeCompare(guestLabel(b), "nl"),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickets, search, filter, sort, history]);

  const onChanged = () => router.refresh();

  return (
    <GuestHistoryContext.Provider value={hist}>
      <div className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTERS.map((f) => {
              const n = count(f.id);
              if (f.id !== "alle" && n === 0) return null;
              const on = filter === f.id && !search.trim();
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFilter(f.id);
                    setSearch("");
                  }}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 ring-inset transition ${
                    on ? "bg-burgundy text-cream ring-burgundy" : "bg-cream text-wine/70 ring-border-subtle hover:ring-burgundy/30"
                  }`}
                >
                  {f.label}
                  <span className={`tabular-nums ${on ? "text-cream" : "font-semibold text-wine"}`}>{n}</span>
                </button>
              );
            })}
            <span className="ml-1 text-xs text-wine/45 tabular-nums">{seats} plekken</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex rounded-full bg-cream p-0.5 text-xs ring-1 ring-inset ring-border-subtle">
              {(["naam", "geboekt"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSort(s)}
                  className={`rounded-full px-3 py-1.5 font-medium transition ${sort === s ? "bg-beige text-wine shadow-sm" : "text-wine/55 hover:text-wine"}`}
                >
                  {s === "naam" ? "Naam" : "Geboekt"}
                </button>
              ))}
            </div>
            <label className="relative w-full sm:w-64">
              <span className="sr-only">Zoek gasten</span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Zoek naam, e-mail of code"
                className="w-full rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm text-wine outline-none transition placeholder:text-wine/35 focus:border-burgundy/35 focus:ring-2 focus:ring-burgundy/10"
              />
            </label>
          </div>
        </div>

        {tickets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border-subtle bg-beige/40 px-6 py-16 text-center">
            <p className="font-serif text-xl text-burgundy">Nog geen gasten</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border-subtle/80 bg-beige/50 shadow-[0_12px_40px_rgba(43,13,18,0.05)]">
            <div className={`hidden ${ROW_COLS} border-b border-border-subtle/70 sm:grid bg-cream/60 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-wine/40`}>
              <span />
              <span>Gast</span>
              <span className="hidden text-center sm:block">Groep</span>
              <span className="hidden sm:block">Laatste mail</span>
              <span className="text-center">Vragen</span>
              <span className="text-center" title="Antwoord op Kom je zondag?">Komt</span>
              <span />
            </div>
            {shown.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-wine/50">Geen gasten</p>
            ) : (
              <ul>
                {shown.map((ticket) => (
                  <GuestRow
                    key={ticket.id}
                    ticket={ticket}
                    open={openId === ticket.id}
                    onToggle={() => setOpenId((id) => (id === ticket.id ? null : ticket.id))}
                    eventId={event.id}
                    targets={transferTargets}
                    onChanged={onChanged}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </GuestHistoryContext.Provider>
  );
}
