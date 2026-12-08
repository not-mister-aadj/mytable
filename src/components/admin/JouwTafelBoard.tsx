"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useMemo, useState, useTransition, type DragEvent } from "react";
import { SeatingScore } from "@/components/admin/ScoreBadge";
import {
  addEventVenueAction,
  addGroupAction,
  assignBookingAction,
  openForEveryoneNowAction,
  removeEventVenueAction,
  removeGroupAction,
  saveCancelNoteAction,
  saveEventVenueSeatsAction,
  setGroupsFinalAction,
} from "@/app/admin/(dashboard)/jouw-tafel/[id]/actions";
import { GuestDrawer, VenuePicksDrawer } from "@/components/admin/BoardDrawers";
import { GROUP_TARGET, groupLabel, groupWarning, tableLanguage } from "@/lib/jouw-tafel/groups-logic";
import type { BoardGuest, EventBoard } from "@/lib/jouw-tafel/groups-server";
import { GuestHistoryContext } from "@/components/admin/GuestHistoryChips";

const UNASSIGNED = "unassigned";

const button =
  "inline-flex min-h-9 items-center rounded-full bg-burgundy px-4 text-xs font-semibold uppercase tracking-[0.1em] text-cream transition hover:bg-wine disabled:opacity-50";
const ghost =
  "inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3.5 text-xs font-semibold text-wine/70 transition hover:border-burgundy/40 hover:text-burgundy disabled:opacity-50";
const field = "rounded-full border border-border-subtle bg-cream px-3 py-1.5 text-sm text-wine outline-none focus:border-burgundy/40";

/** "zondag 1 november om 14:00". */
const MAIL_NAMES: Record<string, string> = { saturday: "zaterdagmail", morning: "ochtendmail", feedback: "feedbackmail" };

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Amsterdam",
  }).format(new Date(iso));
}

const STATE_LABEL = {
  not_yet: "Nog niet te boeken",
  bookable: "Boekbaar",
  full: "Vol",
  closed: "Gesloten (geen boekingen)",
} as const;

export function JouwTafelBoard({
  board,
  calendarHref,
  tablePageHref,
  tablePages = {},
  attendance = {},
  embedded = false,
}: {
  board: EventBoard;
  calendarHref: string;
  tablePageHref: string;
  /** Each guest's own table page, by booking id. */
  tablePages?: Record<string, string>;
  /** "Kom je zondag?": "komt" after "Ja, ik kom", "open" when the mail went and no yes yet. Members and guests not mailed yet are left out. */
  attendance?: Record<string, "komt" | "open">;
  /** Shown as a tab on the Sunday page, which has its own heading. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const history = useContext(GuestHistoryContext);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Optimistic assignments: bookingId -> groupId (or null).
  const [moved, setMoved] = useState<Record<string, string | null>>({});
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [newVenue, setNewVenue] = useState(board.venueChoices[0]?.id ?? "");
  const [openGuest, setOpenGuest] = useState<string | null>(null);
  const [openVenue, setOpenVenue] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "problems" | "intro" | "noYes" | "unassigned">("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const { event } = board;

  const groupOf = (g: BoardGuest) => (g.bookingId in moved ? moved[g.bookingId] : g.groupId);
  const venueName = useMemo(() => new Map(board.venues.map((v) => [v.id, v.name])), [board.venues]);
  const groupOptions = board.groups.map((g) => ({ id: g.id, label: groupLabel(venueName.get(g.venueId) ?? "Zaak", g.number) }));
  const coming = board.guests.filter((g) => !g.cancelled);
  const cancelled = board.guests.filter((g) => g.cancelled);
  const byGroup = (groupId: string | null) => coming.filter((g) => (groupOf(g) ?? null) === groupId);
  const seatsIn = (groupId: string | null) => byGroup(groupId).reduce((n, g) => n + g.seats, 0);
  const unassignedSeats = seatsIn(null);
  const introOpenCount = coming.filter((g) => !g.intro.shared).length;
  const noYesCount = coming.filter((g) => attendance[g.bookingId] === "open").length;
  const confirmMailSent = Object.keys(attendance).length > 0;

  function run(action: () => Promise<void>, revert?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        router.refresh();
      } catch (e) {
        revert?.();
        setError(e instanceof Error ? e.message : "Opslaan lukte niet.");
      }
    });
  }

  function assign(bookingId: string, groupId: string | null) {
    const before = moved;
    setMoved((m) => ({ ...m, [bookingId]: groupId }));
    run(() => assignBookingAction(event.id, bookingId, groupId), () => setMoved(before));
  }

  function onDrop(e: DragEvent, target: string) {
    e.preventDefault();
    setDragOver(null);
    const bookingId = e.dataTransfer.getData("text/plain");
    if (bookingId) assign(bookingId, target === UNASSIGNED ? null : target);
  }

  function dropZone(target: string) {
    return {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        if (dragOver !== target) setDragOver(target);
      },
      onDragLeave: () => setDragOver((t) => (t === target ? null : t)),
      onDrop: (e: DragEvent) => onDrop(e, target),
    };
  }

  /** One line per guest: name, age, and only what stands out. The rest is in the drawer. */
  function guestRow(g: BoardGuest) {
    const h = history[g.bookingId];
    const match = h ? [...new Set([...h.wants, ...h.wantedBy])] : [];
    const clash = h ? [...new Set([...h.reported, ...h.reportedBy])] : [];
    const dim = (filter === "intro" && g.intro.shared) || (filter === "noYes" && attendance[g.bookingId] !== "open");
    return (
      <li
        key={g.bookingId}
        draggable
        onDragStart={(e) => e.dataTransfer.setData("text/plain", g.bookingId)}
        className={`flex cursor-grab items-center gap-2 rounded-lg px-2 py-1.5 text-sm active:cursor-grabbing ${
          (h?.missed ?? 0) > 0 || clash.length ? "bg-red-50" : "hover:bg-cream"
        } ${dim ? "opacity-40" : ""}`}
      >
        <button
          type="button"
          onClick={() => setOpenGuest(g.bookingId)}
          className="max-w-[60%] shrink-0 truncate text-left text-wine underline-offset-4 hover:text-burgundy hover:underline"
        >
          <span className="font-medium" title={g.name}>{g.name.trim().split(/\s+/)[0]}</span>
          {g.age !== null ? <span className="text-wine/55"> {g.age}</span> : null}
          {g.gender ? <span className={g.gender === "v" ? "text-rose-deep" : "text-sky-700"}> {g.gender}</span> : null}
          {g.seats > 1 ? <span className="text-wine/55"> +{g.plusOneName ?? g.seats - 1}</span> : null}
        </button>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px]">
          {attendance[g.bookingId] === "komt" ? (
            <span className="font-semibold text-emerald-700">komt</span>
          ) : attendance[g.bookingId] === "open" ? (
            <span className="text-wine/40">nog geen ja</span>
          ) : null}
          {clash.length ? <span className="rounded bg-red-100 px-1.5 font-semibold text-red-900" title={clash.join(", ")}>niet met {clash[0]}</span> : null}
          {(h?.missed ?? 0) > 0 ? <span className="rounded bg-red-600 px-1.5 font-semibold text-white">{h!.missed}× gemist</span> : null}
          {match.length ? (
            <span className="text-rose-deep" title={match.join(", ")}>
              ♥ {match[0]}
              {match.length > 1 ? ` +${match.length - 1}` : ""}
            </span>
          ) : null}
          {g.preferredVenueId ? <span className="text-gold">kiest {venueName.get(g.preferredVenueId) ?? "andere bar"}</span> : null}
          {g.ladies ? <span className="text-rose-deep">vrouwentafel</span> : null}
          {g.dietary ? <span className="text-wine/55" title={g.dietary}>dieet</span> : null}
          {!g.intro.shared ? (
            g.intro.answered ? (
              <span className="text-amber-800/70">niet gedeeld</span>
            ) : (
              <span className="rounded bg-amber-50 px-1.5 text-amber-900">intro open</span>
            )
          ) : null}
          <SeatingScore score={g.score} times={(h?.before ?? 0) + 1} />
        </span>
      </li>
    );
  }

  /** What a group needs looked at: size, language, or two people here who said "not together". */
  function groupState(groupId: string) {
    const guests = byGroup(groupId);
    const seats = guests.reduce((n, g) => n + g.seats, 0);
    const warning = groupWarning(seats);
    const lang = guests.length ? tableLanguage(guests.map((g) => g.language)) : null;
    const names = new Set(guests.map((g) => g.name.trim().split(/\s+/)[0]));
    const clash = guests.some((g) => {
      const h = history[g.bookingId];
      return h ? [...h.reported, ...h.reportedBy].some((n) => names.has(n.trim().split(/\s+/)[0])) : false;
    });
    const ages = guests.map((g) => g.age).filter((a): a is number => a !== null);
    const women = guests.filter((g) => g.gender === "v").length;
    const men = guests.filter((g) => g.gender === "m").length;
    const introOpen = guests.filter((g) => !g.intro.shared).length;
    // Guest score: the average of who has one (unknown counts as nothing), and whether an anchor sits here.
    const scored = guests.map((g) => g.score).filter((x): x is NonNullable<typeof x> => x !== null);
    const avgScore = scored.length ? Math.round(scored.reduce((n, x) => n + x.score, 0) / scored.length) : null;
    const anchor = guests.some((g) => g.score?.anchor);
    return { guests, seats, warning, lang, clash, ages, women, men, introOpen, avgScore, anchor, problem: Boolean(warning || lang?.clash || clash) };
  }

  function groupCard(groupId: string, number: number, venueLabel: string) {
    const s = groupState(groupId);
    const isCollapsed = collapsed[groupId] ?? false;
    const range = s.ages.length ? (Math.min(...s.ages) === Math.max(...s.ages) ? `${s.ages[0]} jr` : `${Math.min(...s.ages)}–${Math.max(...s.ages)} jr`) : "";
    return (
      <section
        key={groupId}
        {...dropZone(groupId)}
        className={`rounded-2xl border bg-white p-2 transition ${
          dragOver === groupId ? "border-burgundy ring-2 ring-burgundy/20" : s.problem ? "border-burgundy/40" : "border-border-subtle/70"
        }`}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed((c) => ({ ...c, [groupId]: !isCollapsed }))}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-cream"
            aria-expanded={!isCollapsed}
          >
            <span className="text-wine/40">{isCollapsed ? "▸" : "▾"}</span>
            <span className="font-semibold text-wine">Groep {number}</span>
            <span className={s.warning ? "font-semibold text-burgundy" : "text-wine/55"}>
              {s.seats}/{GROUP_TARGET}
            </span>
            <span className="truncate text-wine/55">
              {range}
              {s.women || s.men ? `${range ? " · " : ""}${s.women}v ${s.men}m` : ""}
            </span>
            {s.lang ? <span className={s.lang.clash ? "font-semibold text-burgundy" : "text-wine/55"}>{s.lang.clash ? "NL/EN" : s.lang.language === "en" ? "EN" : "NL"}</span> : null}
            <span className="flex-1" />
            {s.avgScore !== null ? (
              <span className="shrink-0 tabular-nums text-[11px] text-wine/55" title="Gemiddelde gastscore">
                ø {s.avgScore}
                {s.anchor ? <span className="ml-1 font-semibold text-gold">anker</span> : null}
              </span>
            ) : null}
            {s.warning ? (
              <span className="shrink-0 rounded-full bg-burgundy/10 px-2 text-[11px] font-semibold text-burgundy">
                {s.warning === "too_big" ? "te groot" : "te klein"}
              </span>
            ) : null}
            {s.lang?.clash ? <span className="shrink-0 rounded-full bg-burgundy/10 px-2 text-[11px] font-semibold text-burgundy">taal</span> : null}
            {s.clash ? <span className="shrink-0 rounded-full bg-red-100 px-2 text-[11px] font-semibold text-red-900">niet samen</span> : null}
            {isCollapsed && s.introOpen ? <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" /> : null}
          </button>
          <button
            type="button"
            aria-label={`${groupLabel(venueLabel, number)} weghalen`}
            className="px-1.5 text-sm text-wine/30 hover:text-burgundy"
            disabled={pending}
            onClick={() => run(() => removeGroupAction(event.id, groupId))}
          >
            ×
          </button>
        </div>
        {isCollapsed ? null : s.guests.length ? (
          <ul className="mt-1">{s.guests.map(guestRow)}</ul>
        ) : (
          <p className="px-2 py-3 text-xs text-wine/40">Sleep gasten hierheen</p>
        )}
      </section>
    );
  }

  const problemCount = board.groups.filter((g) => groupState(g.id).problem).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        {embedded ? (
          <p className="text-sm text-wine/65">
            Sleep gasten naar een groep. Het groepsnummer gaat mee in de zaterdagmail.
          </p>
        ) : (
        <div>
          <Link href={calendarHref} className="text-xs font-semibold text-wine/55 hover:text-burgundy">
            ← Kalender
          </Link>
          <h1 className="mt-2 font-serif text-3xl text-burgundy">
            {event.city} · {formatWhen(event.startsAt)}
          </h1>
          <p className="mt-1 text-sm text-wine/65">
            {event.spotsSold} / {event.capacity} geboekt · {STATE_LABEL[event.state]} ·{" "}
            <a href={tablePageHref} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
              tafelpagina
            </a>
          </p>
        </div>
        )}
        <div className="flex flex-col items-end gap-2">
          {event.finalAt ? (
            <>
              <span className="rounded-full bg-wine px-3 py-1 text-xs font-semibold uppercase tracking-[0.1em] text-cream">
                Definitief
              </span>
              <button type="button" className={ghost} disabled={pending} onClick={() => run(() => setGroupsFinalAction(event.id, false))}>
                Terug naar concept
              </button>
            </>
          ) : (
            <button
              type="button"
              className={button}
              disabled={pending || board.groups.length === 0}
              onClick={() => run(() => setGroupsFinalAction(event.id, true))}
            >
              Maak definitief
            </button>
          )}
          {/* Also reopens a table that closed because nobody booked it. */}
          {(!event.openForEveryone || event.state === "closed") && event.state !== "full" ? (
            <button
              type="button"
              className={ghost}
              disabled={pending}
              onClick={() => {
                if (window.confirm("Deze tafel nu voor iedereen boekbaar maken, zonder voorrang voor leden?")) {
                  run(() => openForEveryoneNowAction(event.id));
                }
              }}
            >
              Nu boekbaar maken
            </button>
          ) : null}
          {unassignedSeats > 0 && !event.finalAt ? (
            <p className="text-xs text-wine/55">{unassignedSeats} nog niet ingedeeld</p>
          ) : null}
        </div>
      </div>

      {error ? <p className="rounded-xl bg-burgundy/10 px-4 py-2 text-sm text-burgundy">{error}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        {board.venueChoices.length > 0 ? (
          <>
            <select value={newVenue} onChange={(e) => setNewVenue(e.target.value)} className={field} aria-label="Zaak toevoegen">
              {board.venueChoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={button}
              disabled={pending || !newVenue}
              onClick={() => run(() => addEventVenueAction(event.id, newVenue))}
            >
              Zaak toevoegen
            </button>
          </>
        ) : (
          <p className="text-sm text-wine/55">
            Geen (andere) zaken in {event.city}. Voeg ze toe onder Venues.
          </p>
        )}
      </div>

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-border-subtle/70 bg-white/95 px-4 py-2.5 text-sm shadow-sm backdrop-blur">
        <span className="font-semibold text-wine">{coming.reduce((n, g) => n + g.seats, 0)} gasten</span>
        <span className="text-wine/40">·</span>
        <span className="text-wine/70">{board.groups.length} groepen</span>
        <span className="flex-1" />
        {(
          [
            ["all", "Alles", 0],
            ["problems", `${problemCount} let op`, problemCount],
            ["intro", `${introOpenCount} intro open`, introOpenCount],
            ...(confirmMailSent ? ([["noYes", `${noYesCount} nog geen ja`, noYesCount]] as const) : []),
            ["unassigned", `${unassignedSeats} niet ingedeeld`, unassignedSeats],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              filter === key
                ? "bg-wine text-cream"
                : key === "all"
                  ? "bg-cream text-wine/70"
                  : count
                    ? key === "intro"
                      ? "bg-amber-50 text-amber-900"
                      : "bg-burgundy/10 text-burgundy"
                    : "bg-cream text-wine/40"
            }`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="rounded-full border border-border-subtle px-3 py-1 text-xs text-wine/70"
          onClick={() => setCollapsed(Object.fromEntries(board.groups.filter((g) => !groupState(g.id).problem).map((g) => [g.id, true])))}
        >
          Klap goede groepen in
        </button>
        <button type="button" className="rounded-full border border-border-subtle px-3 py-1 text-xs text-wine/70" onClick={() => setCollapsed({})}>
          Alles open
        </button>
      </div>

      {filter === "all" || filter === "unassigned" || filter === "intro" || filter === "noYes" ? (
        <section
          {...dropZone(UNASSIGNED)}
          className={`rounded-2xl border border-dashed p-3 transition ${
            dragOver === UNASSIGNED ? "border-burgundy bg-burgundy/5" : "border-wine/25 bg-white/60"
          } ${unassignedSeats === 0 && filter !== "unassigned" ? "py-2" : ""}`}
        >
          <p className="px-2 text-sm font-semibold text-wine">
            Nog niet ingedeeld <span className="font-normal text-wine/55">· {unassignedSeats}</span>
          </p>
          {byGroup(null).length ? (
            <ul className="mt-1 grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-3">{byGroup(null).map(guestRow)}</ul>
          ) : null}
        </section>
      ) : null}

      <div className="space-y-4 pb-4">
        {board.venues.map((venue) => {
          const groups = board.groups
            .filter((g) => g.venueId === venue.id)
            .filter((g) => {
              if (filter === "unassigned") return false;
              if (filter === "problems") return groupState(g.id).problem;
              if (filter === "intro") return groupState(g.id).introOpen > 0;
              if (filter === "noYes") return byGroup(g.id).some((x) => attendance[x.bookingId] === "open");
              return true;
            });
          return (
            <section key={venue.id} className="rounded-3xl border border-border-subtle/60 p-3">
              <div className="mb-3 flex items-center justify-between gap-3 px-1">
                <div>
                  <p className="font-serif text-lg text-burgundy">{venue.name}</p>
                  {venue.address ? <p className="text-xs text-wine/50">{venue.address}</p> : null}
                  <label className="mt-1 flex items-center gap-1.5 text-xs text-wine/60">
                    Plekken
                    <input
                      type="number"
                      min={1}
                      defaultValue={venue.seats ?? ""}
                      placeholder="–"
                      disabled={pending}
                      className="w-14 rounded-md border border-border-subtle bg-white px-1.5 py-0.5 text-xs text-wine"
                      onBlur={(e) => {
                        const raw = e.currentTarget.value.trim();
                        const next = raw ? Number(raw) : null;
                        if (next === venue.seats) return;
                        run(() => saveEventVenueSeatsAction(event.id, venue.id, next));
                      }}
                    />
                    <span>
                      · {board.guests.filter((x) => x.preferredVenueId === venue.id && !x.cancelled).reduce((n, x) => n + x.seats, 0)} gekozen
                    </span>
                  </label>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOpenVenue(venue.id)}
                    className={
                      venue.picks.length === 0 && event.picksDueSoon
                        ? "inline-flex min-h-9 items-center rounded-full border border-burgundy/50 bg-burgundy/10 px-3.5 text-xs font-semibold text-burgundy transition hover:bg-burgundy/15"
                        : ghost
                    }
                  >
                    Aanraders {venue.picks.length > 0 ? `· ${venue.picks.length}` : "· –"}
                  </button>
                  <button type="button" className={ghost} disabled={pending} onClick={() => run(() => addGroupAction(event.id, venue.id))}>
                    + Groep
                  </button>
                  <button
                    type="button"
                    className={ghost}
                    disabled={pending}
                    onClick={() => {
                      if (window.confirm(`${venue.name} weghalen? De gasten gaan terug naar "nog niet ingedeeld".`)) {
                        run(() => removeEventVenueAction(event.id, venue.id));
                      }
                    }}
                  >
                    Weghalen
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {groups.map((g) => groupCard(g.id, g.number, venue.name))}
              </div>
            </section>
          );
        })}
      </div>

      {cancelled.length > 0 ? (
        <section className="rounded-2xl border border-border-subtle/60 p-4">
          <p className="font-serif text-lg text-burgundy">Afgemeld</p>
          <ul className="mt-3 space-y-3">
            {cancelled.map((g) => (
              <li key={g.bookingId} className="rounded-xl bg-white p-3 ring-1 ring-border-subtle/60">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setOpenGuest(g.bookingId)}
                    className="text-left text-sm font-semibold text-wine underline-offset-4 hover:text-burgundy hover:underline"
                  >
                    {g.name}
                    {g.seats > 1 ? <span className="font-normal text-wine/55"> + {g.plusOneName ?? g.seats - 1}</span> : null}
                  </button>
                  <span className="text-xs text-wine/55">
                    {formatWhen(g.cancelled!.at)}
                    {g.groupId ? ` · was ${groupOptions.find((o) => o.id === g.groupId)?.label ?? "ingedeeld"}` : ""}
                  </span>
                </div>
                {g.cancelled!.plannedMails.length > 0 ? (
                  <p className="mt-1 text-xs font-medium text-amber-900">
                    Nog ingepland bij Resend: {g.cancelled!.plannedMails.map((k) => MAIL_NAMES[k] ?? k).join(", ")}
                  </p>
                ) : null}
                <textarea
                  rows={2}
                  defaultValue={g.cancelled!.note}
                  placeholder="Notitie"
                  onBlur={(e) => {
                    if (e.target.value !== g.cancelled!.note) run(() => saveCancelNoteAction(event.id, g.bookingId, e.target.value));
                  }}
                  className="mt-2 w-full rounded-lg border border-border-subtle bg-cream px-2.5 py-1.5 text-sm text-wine"
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {board.guests.length === 0 ? <p className="text-sm text-wine/55">Nog geen boekingen.</p> : null}

      <GuestDrawer
        guest={board.guests.find((g) => g.bookingId === openGuest) ?? null}
        groupLabel={(() => {
          const g = board.guests.find((x) => x.bookingId === openGuest);
          const id = g ? groupOf(g) : null;
          return groupOptions.find((o) => o.id === id)?.label ?? null;
        })()}
        tablePageHref={openGuest ? (tablePages[openGuest] ?? null) : null}
        move={(() => {
          const g = coming.find((x) => x.bookingId === openGuest);
          if (!g) return null;
          return { value: groupOf(g) ?? null, options: groupOptions, onChange: (groupId: string | null) => assign(g.bookingId, groupId) };
        })()}
        onClose={() => setOpenGuest(null)}
      />
      <VenuePicksDrawer
        eventId={event.id}
        venue={board.venues.find((v) => v.id === openVenue) ?? null}
        onClose={() => setOpenVenue(null)}
        onSaved={() => router.refresh()}
      />
    </div>
  );
}
