"use client";

import Link from "next/link";
import type { Event } from "@/db/schema";
import type { UpcomingSunday } from "@/lib/admin/today-data";
import { PACE_STYLE, sundayPace } from "@/lib/admin/pace";
import { adminPath } from "@/lib/admin-url";
import { getSiteUrl } from "@/lib/admin-url";
import { StatusPill, getEventListStatus } from "./StatusPill";
import {
  deleteEventAction,
  duplicateEventAction,
} from "@/app/admin/(dashboard)/events/actions";

function TrashIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
}

function confirmDelete(event: Event) {
  const bookingNote =
    event.spotsSold > 0
      ? `\n\nLet op: ${event.spotsSold} boeking(en) worden ook verwijderd.`
      : "";
  return confirm(
    `Weet je zeker dat je "${event.nameNl}" wilt verwijderen? Dit kan niet ongedaan worden gemaakt.${bookingNote}`,
  );
}

const DAY = new Intl.DateTimeFormat("nl-NL", { day: "numeric", timeZone: "Europe/Amsterdam" });
const WEEKDAY = new Intl.DateTimeFormat("nl-NL", { weekday: "short", timeZone: "Europe/Amsterdam" });
const MONTH = new Intl.DateTimeFormat("nl-NL", { month: "short", timeZone: "Europe/Amsterdam" });
const TIME = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });

/** One Sunday: date, city and bar, seats with pace, status, and for the coming two weeks its checklist. */
export function EventRow({
  event,
  venueNames,
  stat,
  past,
}: {
  event: Event;
  venueNames: string[];
  stat: UpcomingSunday | null;
  past: boolean;
}) {
  const status = getEventListStatus(event);
  const publicUrl = `${getSiteUrl()}/nl/agenda/${event.slug}`;
  const pageHref = adminPath(`/events/${event.id}/guests`);
  const starts = new Date(event.startsAt);
  const sold = stat?.seatsSold ?? event.spotsSold;
  const capacity = stat?.capacity ?? event.capacity;
  const pct = capacity > 0 ? Math.min(100, Math.round((sold / capacity) * 100)) : 0;
  const pace = stat ? sundayPace({ capacity, sold, recent: stat.recentSeats, daysLeft: stat.daysUntil }) : null;
  const style = pace ? PACE_STYLE[pace.risk] : null;
  const showChecks = stat !== null && stat.daysUntil <= 14 && stat.guests > 0;

  return (
    <article className={`grid grid-cols-[3rem_minmax(0,1fr)_2.25rem] items-center gap-3 px-4 py-2.5 transition hover:bg-cream/70 md:grid-cols-[3rem_minmax(0,1.3fr)_minmax(9rem,1fr)_7rem_minmax(0,9rem)_2.25rem] ${past ? "opacity-60" : ""}`}>
      <Link href={pageHref} prefetch={false} className="flex flex-col items-center rounded-lg bg-cream py-1 leading-none ring-1 ring-wine/[0.07]">
        <span className="text-[10px] uppercase tracking-wide text-wine/50">{WEEKDAY.format(starts).replace(".", "")}</span>
        <span className="font-serif text-lg text-burgundy">{DAY.format(starts)}</span>
        <span className="text-[10px] text-wine/50">{MONTH.format(starts).replace(".", "")}</span>
      </Link>

      <Link href={pageHref} prefetch={false} className="min-w-0">
        <span className="flex items-center gap-2">
          <span className="font-medium text-wine">{event.city}</span>
          <span className="text-xs tabular-nums text-wine/45">{TIME.format(starts)}</span>
          {status === "draft" || status === "cancelled" ? <StatusPill status={status} /> : null}
        </span>
        <span className={`block truncate text-sm ${venueNames.length ? "text-wine/65" : past ? "text-wine/45" : "font-medium text-amber-700"}`}>
          {venueNames.length ? venueNames.join(" · ") : "Geen bar"}
        </span>
      </Link>

      <Link href={pageHref} prefetch={false} className="hidden items-center gap-2 md:flex">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-wine/10">
          <span
            className={`block h-full rounded-full ${sold >= capacity ? "bg-emerald-600" : pace?.risk === "behind" ? "bg-red-700" : "bg-burgundy/70"}`}
            style={{ width: `${pct}%` }}
          />
        </span>
        <span className="w-12 text-right text-xs tabular-nums text-wine/70">
          {sold}/{capacity}
        </span>
      </Link>

      <span className="hidden items-center gap-1.5 text-xs md:flex" title={stat ? `${stat.recentSeats} plekken in de laatste 14 dagen` : undefined}>
        {pace && style ? (
          <>
            <span className={`h-2 w-2 rounded-full ${style.dot}`} />
            <span className={style.text}>{pace.risk === "full" ? style.label : `${pace.pace.toFixed(1).replace(".", ",")}/dag`}</span>
          </>
        ) : past ? (
          <span className="text-wine/45">geweest</span>
        ) : null}
      </span>

      <span className="hidden items-center gap-1 md:flex">
        {showChecks && stat ? (
          <>
            <Dot label="Bar" n={venueNames.length ? 1 : 0} of={1} />
            <Dot label="Kom je zondag?" n={stat.confirmed} of={stat.guests} />
            <Dot label="Locatiemail" n={stat.locationSent} of={stat.guests} />
            <Dot label="Vragen" n={stat.guests - stat.questionsOpen} of={stat.guests} />
            <Dot label="Groepen" n={stat.grouped} of={stat.guests} />
            <Dot label="Groepsmail" n={stat.saturdaySent} of={stat.guests} />
          </>
        ) : null}
      </span>

      <details className="relative shrink-0">
        <summary
          aria-label="Meer acties"
          className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-full text-wine/45 transition hover:bg-cream hover:text-burgundy [&::-webkit-details-marker]:hidden"
        >
          …
        </summary>
        <div className="absolute right-0 z-20 mt-2 flex w-48 flex-col gap-1 rounded-xl border border-border-subtle bg-beige p-2 text-sm shadow-xl">
          <Link href={adminPath(`/events/${event.id}/edit`)} prefetch={false} className="rounded-lg px-3 py-2 text-wine hover:bg-cream">
            Bewerken
          </Link>
          <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg px-3 py-2 text-wine hover:bg-cream">
            Publieke pagina
          </a>
          <form action={duplicateEventAction.bind(null, event.id)}>
            <button type="submit" className="w-full rounded-lg px-3 py-2 text-left text-wine hover:bg-cream">
              Dupliceren
            </button>
          </form>
          <form
            action={deleteEventAction.bind(null, event.id)}
            onSubmit={(e) => {
              if (!confirmDelete(event)) e.preventDefault();
            }}
          >
            <button type="submit" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-red-900 hover:bg-red-50">
              <TrashIcon />
              Verwijderen
            </button>
          </form>
        </div>
      </details>
    </article>
  );
}

/** One checklist step as a dot: green when everyone has it, amber for some, open for none. */
function Dot({ label, n, of }: { label: string; n: number; of: number }) {
  const all = of > 0 && n >= of;
  const some = !all && n > 0;
  return (
    <span
      title={`${label}: ${all ? "klaar" : `${n}/${of}`}`}
      className={`h-2.5 w-2.5 rounded-full ${all ? "bg-emerald-600" : some ? "bg-amber-400" : "border border-wine/30"}`}
    />
  );
}
