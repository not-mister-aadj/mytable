import Link from "next/link";
import type { UpcomingSunday } from "@/lib/admin/today-data";
import { SundayNotes } from "@/components/admin/SundayNotes";
import { PACE_STYLE, sundayPace } from "@/lib/admin/pace";

/** A coming Sunday on "Vandaag": bar, seats, mails, where its guests sat before, notes. */
export function SundayCard({ sunday, href }: { sunday: UpcomingSunday; href: string }) {
  const pct = sunday.capacity > 0 ? Math.min(100, Math.round((sunday.seatsSold / sunday.capacity) * 100)) : 0;
  const full = sunday.seatsSold >= sunday.capacity;
  const date = new Intl.DateTimeFormat("nl-NL", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/Amsterdam",
  }).format(new Date(sunday.startsAt));
  const when =
    sunday.daysUntil <= 0 ? "vandaag" : sunday.daysUntil === 1 ? "morgen" : `over ${sunday.daysUntil} dagen`;
  const answered = sunday.guests - sunday.questionsOpen;

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-beige/60 transition hover:border-burgundy/30">
    <Link href={href} className="block p-4 transition hover:bg-cream/70">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium text-wine">{sunday.city}</p>
        <p className="text-xs text-wine/50">{when}</p>
      </div>
      <p className="text-sm text-wine/60">{date}</p>
      {sunday.venueNames.length > 0 ? (
        <p className="mt-1.5 truncate text-sm font-medium text-wine">{sunday.venueNames.join(" · ")}</p>
      ) : (
        <p className="mt-1.5 text-sm font-medium text-amber-700">Geen bar</p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-wine/10">
          <div className={`h-full rounded-full ${full ? "bg-emerald-600" : "bg-burgundy/70"}`} style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs tabular-nums text-wine/70">
          {sunday.seatsSold}/{sunday.capacity}
          {sunday.cancelledSeats > 0 ? <span className="text-wine/45"> · {sunday.cancelledSeats} afgezegd</span> : null}
        </span>
      </div>
      {sunday.guests > 0 ? (
        <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          <Check label="Bar" done={sunday.venueNames.length > 0} />
          <Check label="Kom je zondag?" n={sunday.confirmed} of={sunday.guests} />
          <Check label="Locatiemail" n={sunday.locationSent} of={sunday.guests} />
          <Check label="Vragen" n={answered} of={sunday.guests} />
          <Check label="Groepen" n={sunday.grouped} of={sunday.guests} />
          <Check label="Groepsmail" n={sunday.saturdaySent} of={sunday.guests} />
        </ul>
      ) : (
        <p className="mt-2.5 text-xs text-wine/45">Nog geen gasten</p>
      )}
      {sunday.visitedBars.length > 0 ? <VisitedBars bars={sunday.visitedBars} /> : null}
    </Link>
    <SundayNotes eventId={sunday.id} venueId={sunday.venueId} notes={sunday.notes} />
    </div>
  );
}

/** One line of a Sunday's checklist: a tick when everyone has it, the count when some have, open when none. */
function Check({ label, done, n, of }: { label: string; done?: boolean; n?: number; of?: number }) {
  const all = done ?? (of !== undefined && of > 0 && (n ?? 0) >= of);
  const some = !all && (n ?? 0) > 0;
  return (
    <li className="flex items-center gap-1.5">
      <span
        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
          all ? "bg-emerald-600 text-white" : some ? "bg-amber-400/80 text-white" : "border border-wine/25"
        }`}
        aria-hidden
      >
        {all ? "✓" : ""}
      </span>
      <span className={all ? "text-wine/70" : "text-wine"}>{label}</span>
      {!all && of !== undefined ? <span className="ml-auto tabular-nums text-wine/45">{n ? `${n}/${of}` : "nog niet"}</span> : null}
    </li>
  );
}

/** A Sunday further away: one line with bar, seats and pace; folds open for where guests sat before and notes. */
export function SundayLine({ sunday, href }: { sunday: UpcomingSunday; href: string }) {
  const { pace, risk } = sundayPace({ capacity: sunday.capacity, sold: sunday.seatsSold, recent: sunday.recentSeats, daysLeft: sunday.daysUntil });
  const style = PACE_STYLE[risk];
  const pct = sunday.capacity > 0 ? Math.min(100, Math.round((sunday.seatsSold / sunday.capacity) * 100)) : 0;
  const date = new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(sunday.startsAt));
  return (
    <details className="group border-b border-border-subtle last:border-0">
      <summary className="grid cursor-pointer list-none grid-cols-[6.5rem_6.5rem_minmax(0,1fr)_minmax(8rem,1.2fr)_6.5rem_1.25rem] items-center gap-3 px-4 py-2.5 text-sm hover:bg-cream/70 [&::-webkit-details-marker]:hidden">
        <span className="tabular-nums text-wine/70">{date}</span>
        <span className="font-medium text-wine">{sunday.city}</span>
        <span className={`truncate ${sunday.venueNames.length ? "text-wine/75" : "font-medium text-amber-700"}`}>
          {sunday.venueNames.length ? sunday.venueNames.join(" · ") : "Geen bar"}
        </span>
        <span className="flex items-center gap-2">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-wine/10">
            <span className={`block h-full rounded-full ${risk === "full" ? "bg-emerald-600" : risk === "behind" ? "bg-red-700" : "bg-burgundy/70"}`} style={{ width: `${pct}%` }} />
          </span>
          <span className="w-12 text-right text-xs tabular-nums text-wine/70">
            {sunday.seatsSold}/{sunday.capacity}
          </span>
        </span>
        <span className="flex items-center justify-end gap-1.5 text-xs" title={`${sunday.recentSeats} plekken in de laatste 14 dagen`}>
          <span className={`h-2 w-2 rounded-full ${style.dot}`} />
          <span className={style.text}>{risk === "full" ? style.label : `${pace.toFixed(1).replace(".", ",")}/dag`}</span>
        </span>
        <span className="flex items-center justify-end gap-1 text-xs text-wine/40">
          {sunday.notes.length ? <span title={`${sunday.notes.length} notities`}>✎</span> : null}
          <span className="transition group-open:rotate-90">›</span>
        </span>
      </summary>
      <div className="bg-cream/40 px-4 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-wine/55">
          <span>
            {sunday.daysUntil} dagen · {sunday.guests} gasten
            {sunday.cancelledSeats > 0 ? ` · ${sunday.cancelledSeats} afgezegd` : ""}
          </span>
          <Link href={href} className="text-burgundy hover:underline">
            Open zondag →
          </Link>
        </div>
        {sunday.visitedBars.length > 0 ? <VisitedBars bars={sunday.visitedBars} /> : null}
        <div className="mt-2 overflow-hidden rounded-lg border border-border-subtle bg-beige/60">
          <SundayNotes eventId={sunday.id} venueId={sunday.venueId} notes={sunday.notes} />
        </div>
      </div>
    </details>
  );
}

/** Where this Sunday's guests sat before: a chip per bar with how many. */
function VisitedBars({ bars }: { bars: Array<{ name: string; guests: number }> }) {
  const shown = bars.slice(0, 4);
  const more = bars.length - shown.length;
  return (
    <div className="mt-3 border-t border-wine/[0.07] pt-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-wine/40">Al geweest</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {shown.map((b) => (
          <li
            key={b.name}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-cream py-0.5 pl-2.5 pr-1 text-xs text-wine/75 ring-1 ring-wine/[0.08]"
          >
            <span className="truncate">{b.name}</span>
            <span className="min-w-[1.25rem] rounded-full bg-burgundy/10 px-1.5 text-center text-[11px] font-semibold tabular-nums text-burgundy">
              {b.guests}
            </span>
          </li>
        ))}
        {more > 0 ? <li className="self-center text-xs text-wine/45">+{more}</li> : null}
      </ul>
    </div>
  );
}
