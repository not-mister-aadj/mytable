import type { ChannelRow } from "@/lib/admin/board-data";

const euro = (cents: number | null, digits = 0) =>
  cents === null ? "–" : `€${(cents / 100).toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

type Totals = { seats: number; revenueCents: number; spendCents: number | null };

const COLS = "grid grid-cols-[minmax(0,1fr)_9rem_5rem_6rem_5.5rem_4.5rem] items-center gap-x-4";

function sum(rows: ChannelRow[]): Totals {
  const spent = rows.filter((r) => r.spendCents !== null);
  return {
    seats: rows.reduce((n, r) => n + r.seats, 0),
    revenueCents: rows.reduce((n, r) => n + r.revenueCents, 0),
    spendCents: spent.length ? spent.reduce((n, r) => n + (r.spendCents ?? 0), 0) : null,
  };
}

function Cells({ t, allSeats, avgPriceCents, strong }: { t: Totals; allSeats: number; avgPriceCents: number; strong?: boolean }) {
  const share = allSeats > 0 ? t.seats / allSeats : 0;
  const perSeat = t.spendCents !== null && t.seats > 0 ? t.spendCents / t.seats : null;
  const roas = t.spendCents ? t.revenueCents / t.spendCents : null;
  return (
    <>
      <span className="flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-wine/10">
          <span className={`block h-full rounded-full ${strong ? "bg-burgundy" : "bg-burgundy/55"}`} style={{ width: `${Math.round(share * 100)}%` }} />
        </span>
        <span className="w-14 text-right tabular-nums">
          {t.seats}
          <span className="ml-1 text-[11px] text-wine/45">{Math.round(share * 100)}%</span>
        </span>
      </span>
      <span className="text-right tabular-nums">{euro(t.revenueCents)}</span>
      <span className="text-right tabular-nums text-wine/70">{euro(t.spendCents)}</span>
      <span className={`text-right tabular-nums ${perSeat !== null && perSeat > avgPriceCents ? "font-semibold text-red-700" : ""}`}>
        {t.spendCents === null ? "–" : t.seats > 0 ? euro(perSeat, 2) : "0 plekken"}
      </span>
      <span className={`text-right tabular-nums ${roas !== null && roas < 1 ? "font-semibold text-red-700" : roas !== null ? "text-emerald-700" : ""}`}>
        {roas === null ? "–" : `${roas.toFixed(2).replace(".", ",")}×`}
      </span>
    </>
  );
}

/** Channels as groups (Meta ads, E-mail, ...) with their campaigns or mails folded underneath. */
export function ChannelTable({ rows, avgPriceCents }: { rows: ChannelRow[]; avgPriceCents: number }) {
  const allSeats = rows.reduce((n, r) => n + r.seats, 0);
  const groups = [...new Set(rows.map((r) => r.group))]
    .map((group) => ({ group, rows: rows.filter((r) => r.group === group).sort((a, b) => b.seats - a.seats || (b.spendCents ?? 0) - (a.spendCents ?? 0)) }))
    .map((g) => ({ ...g, totals: sum(g.rows) }))
    .sort((a, b) => b.totals.seats - a.totals.seats || (b.totals.spendCents ?? 0) - (a.totals.spendCents ?? 0));

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[680px] text-sm">
        <div className={`${COLS} border-b border-border-subtle px-4 py-2.5 text-xs font-medium uppercase tracking-[0.06em] text-wine/50`}>
          <span>Kanaal</span>
          <span className="text-right">Plekken</span>
          <span className="text-right">Omzet</span>
          <span className="text-right">Uitgegeven</span>
          <span className="text-right">Per plek</span>
          <span className="text-right">ROAS</span>
        </div>
        {groups.length === 0 ? <p className="px-4 py-3 text-wine/55">–</p> : null}
        {groups.map((g) => {
          const parts = g.rows.filter((r) => r.name);
          const head = (
            <>
              <span className="flex min-w-0 items-center gap-2 font-medium text-wine">
                {parts.length ? <span className="text-[10px] text-wine/40 transition group-open:rotate-90">▶</span> : <span className="w-[10px]" />}
                <span className="truncate">{g.group}</span>
                {parts.length ? <span className="text-xs font-normal text-wine/45">{parts.length}</span> : null}
              </span>
              <Cells t={g.totals} allSeats={allSeats} avgPriceCents={avgPriceCents} strong />
            </>
          );
          return parts.length ? (
            <details key={g.group} className="group border-b border-border-subtle last:border-0">
              <summary className={`${COLS} cursor-pointer list-none px-4 py-3 hover:bg-wine/[0.03] [&::-webkit-details-marker]:hidden`}>{head}</summary>
              <div className="pb-1.5">
                {g.rows.map((r) => (
                  <div key={r.channel} className={`${COLS} px-4 py-1.5 text-wine/80`}>
                    <span className="truncate pl-[18px]" title={r.name ?? r.group}>
                      {r.name ?? "zonder campagne"}
                    </span>
                    <Cells t={r} allSeats={allSeats} avgPriceCents={avgPriceCents} />
                  </div>
                ))}
              </div>
            </details>
          ) : (
            <div key={g.group} className={`${COLS} border-b border-border-subtle px-4 py-3 last:border-0`}>
              {head}
            </div>
          );
        })}
      </div>
    </div>
  );
}
