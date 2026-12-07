import { ANCHOR_SCORE } from "@/lib/guest-score/logic";
import type { GuestScoreStats } from "@/lib/guest-score/server";

const card = "rounded-xl border border-border-subtle bg-beige/60";
const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "-");
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date(iso));
const dayLabel = (key: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(`${key}T12:00:00Z`));

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={`${card} flex min-w-0 flex-col gap-1 p-4`}>
      <p className="text-xs font-medium text-wine/55">{label}</p>
      <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{value}</p>
      {sub ? <p className="text-xs text-wine/70">{sub}</p> : null}
    </div>
  );
}

/** Cijfers, tab Feedback: the guest score over all Sundays so far. */
export function GuestScoreBlock({ data }: { data: GuestScoreStats }) {
  const days = new Map<string, { came: number; gave: number; picked: number }>();
  for (const s of data.perSunday) {
    const k = dayKey(s.startsAt);
    const d = days.get(k) ?? { came: 0, gave: 0, picked: 0 };
    d.came += s.came;
    d.gave += s.gave;
    d.picked += s.picked;
    days.set(k, d);
  }
  const line = [...days.entries()].map(([key, d]) => ({ key, ...d, rate: d.came ? d.gave / d.came : 0 }));
  const gave = line.reduce((n, d) => n + d.gave, 0);
  const picked = line.reduce((n, d) => n + d.picked, 0);
  const maxCount = Math.max(1, ...data.spread.map((b) => b.count));

  const W = 640;
  const H = 140;
  const pad = 24;
  const x = (i: number) => (line.length > 1 ? pad + (i * (W - 2 * pad)) / (line.length - 1) : W / 2);
  const y = (r: number) => H - pad - r * (H - 2 * pad);

  return (
    <section className="space-y-4">
      <h2 className="font-serif text-2xl text-burgundy">Gastscore</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Gasten met score" value={String(data.guests)} />
        <Stat label="Kiest iemand" value={pct(picked, gave)} sub={`${picked} van ${gave} antwoorden`} />
        <Stat label="Beoordeeld (5+)" value={pct(data.sure, data.guests)} sub={`${data.sure} gasten`} />
        <Stat
          label="Ankers"
          value={String(data.anchors)}
          sub={data.anchorsByCity.map((c) => `${c.city} ${c.anchors}`).join(" · ")}
        />
        <Stat label="Met melding" value={String(data.flagged)} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className={`${card} p-4`}>
          <p className="text-xs font-medium text-wine/55">Verdeling</p>
          <div className="mt-3 flex h-36 items-end gap-1">
            {data.spread.map((b) => (
              <div key={b.from} className="flex flex-1 flex-col items-center gap-1" title={`${b.from} tot ${b.from + 25}: ${b.count}`}>
                <span className="text-[10px] tabular-nums text-wine/60">{b.count || ""}</span>
                <div
                  className={`w-full rounded-t ${b.from >= ANCHOR_SCORE ? "bg-gold" : "bg-burgundy/70"}`}
                  style={{ height: `${Math.max(2, (b.count / maxCount) * 100)}px` }}
                />
                <span className="text-[10px] tabular-nums text-wine/50">{b.from}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={`${card} p-4`}>
          <p className="text-xs font-medium text-wine/55">Feedbackrespons per zondag</p>
          {line.length ? (
            <svg viewBox={`0 0 ${W} ${H + 16}`} className="mt-3 w-full" role="img" aria-label="Feedbackrespons per zondag">
              {[0, 0.5, 1].map((r) => (
                <g key={r}>
                  <line x1={pad} x2={W - pad} y1={y(r)} y2={y(r)} className="stroke-wine/10" />
                  <text x={0} y={y(r) + 3} className="fill-wine/40 text-[10px]">
                    {Math.round(r * 100)}%
                  </text>
                </g>
              ))}
              <polyline
                fill="none"
                className="stroke-burgundy"
                strokeWidth={2}
                points={line.map((d, i) => `${x(i)},${y(d.rate)}`).join(" ")}
              />
              {line.map((d, i) => (
                <g key={d.key}>
                  <circle cx={x(i)} cy={y(d.rate)} r={3} className="fill-burgundy">
                    <title>{`${dayLabel(d.key)}: ${d.gave} van ${d.came}`}</title>
                  </circle>
                  <text x={x(i)} y={y(d.rate) - 7} textAnchor="middle" className="fill-wine/70 text-[10px] tabular-nums">
                    {Math.round(d.rate * 100)}%
                  </text>
                  <text x={x(i)} y={H + 12} textAnchor="middle" className="fill-wine/50 text-[10px]">
                    {dayLabel(d.key)}
                  </text>
                </g>
              ))}
            </svg>
          ) : (
            <p className="mt-3 text-sm text-wine/50">-</p>
          )}
        </div>
      </div>
    </section>
  );
}
