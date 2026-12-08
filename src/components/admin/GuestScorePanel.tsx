import { ScoreBadge } from "@/components/admin/ScoreBadge";
import { badgeData, type GuestScore } from "@/lib/guest-score/logic";

const day = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Amsterdam" }).format(new Date(iso));

/** The guest score on the klantprofiel: the number, and how each Sunday
 * moved it. Hidden before their first Sunday Social. Admin only. */
export function GuestScorePanel({ score, eventCity }: { score: GuestScore | null; eventCity: Map<string, string> }) {
  if (!score) return null;
  const rows = [...score.history].reverse();
  return (
    <section className="rounded-2xl border border-border-subtle/80 bg-cream/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">Gastscore</h2>
        <ScoreBadge score={badgeData(score)} className="text-base" />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-wine/45">Beoordelaars</dt>
          <dd className="font-semibold text-wine tabular-nums">{score.raters}</dd>
        </div>
        <div>
          <dt className="text-wine/45">Gekozen</dt>
          <dd className="font-semibold text-wine tabular-nums">{score.picks}</dd>
        </div>
        <div>
          <dt className="text-wine/45">Meldingen</dt>
          <dd className={`font-semibold tabular-nums ${score.reports ? "text-red-700" : "text-wine"}`}>{score.reports}</dd>
        </div>
      </dl>
      <ul className="mt-3 divide-y divide-border-subtle/60 text-sm">
        {rows.map((h) => (
          <li key={h.eventId} className="flex items-center justify-between gap-3 py-2">
            <span className="text-wine">
              {day(h.startsAt)} · {eventCity.get(h.eventId) ?? "–"}
            </span>
            <span className="tabular-nums text-wine/60">
              {h.picks} gekozen · {h.raters} beoordeeld ·{" "}
              <span className={Math.round(h.gain) > 0 ? "font-semibold text-wine" : "text-wine/40"}>
                {Math.round(h.gain) > 0 ? "+" : Math.round(h.gain) < 0 ? "−" : "±"}
                {Math.abs(Math.round(h.gain))}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
