import Link from "next/link";
import type { UpcomingSunday } from "@/lib/admin/today-data";
import { SundayNotes } from "@/components/admin/SundayNotes";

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
        <p className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-wine/55">
          <span>
            Vragen {answered}/{sunday.guests}
          </span>
          <span>Locatie {sunday.locationSent > 0 ? `${sunday.locationSent}/${sunday.guests}` : "nog niet"}</span>
        </p>
      ) : (
        <p className="mt-2.5 text-xs text-wine/45">Nog geen gasten</p>
      )}
      {sunday.visitedBars.length > 0 ? <VisitedBars bars={sunday.visitedBars} /> : null}
    </Link>
    <SundayNotes eventId={sunday.id} venueId={sunday.venueId} notes={sunday.notes} />
    </div>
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
