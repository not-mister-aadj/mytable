import Link from "next/link";
import { BOARD_PERIODS } from "@/lib/admin/board-data";
import type { BoardData, Kpi, Share } from "@/lib/admin/board-data";
import { SnapshotButton } from "./SnapshotButton";

/** Cijfers: every number on one page, no tabs. The month at the top, then
 * per city, growth per month, whether guests come back, members, how it was,
 * where guests come from, the coming Sundays and who the guest is. */

export type FeedbackSummary = { answered: number; mailed: number; nps: number | null; stars: number | null; picked: number; mutual: number };

const euro = (cents: number | null, digits = 0) =>
  cents === null ? "–" : `€${(cents / 100).toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const monthName = (key: string, withYear = true) =>
  new Intl.DateTimeFormat("nl-NL", { month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(
    new Date(`${key}-15T12:00:00Z`),
  );
const monthShort = (key: string) =>
  new Intl.DateTimeFormat("nl-NL", { month: "short", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`)).replace(".", "");
const dayShort = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)).replace(".", "");
const dateShort = (value: string) =>
  new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(value)).replace(/\./g, "");

type Direction = "up" | "down";

function Delta({ kpi, good, format, label: compare = "vs vorige maand" }: { kpi: Kpi; good: Direction; format: "count" | "money" | "pct" | "euro" | "x"; label?: string }) {
  if (kpi.value === null || kpi.previous === null) return null;
  const diff = kpi.value - kpi.previous;
  if (Math.abs(diff) < 1e-9) return <span className="text-xs text-wine/45">gelijk</span>;
  const better = good === "up" ? diff > 0 : diff < 0;
  const label =
    format === "pct"
      ? `${diff > 0 ? "+" : "−"}${Math.abs(Math.round(diff * 100))} pp`
      : format === "euro"
        ? `${diff > 0 ? "+" : "−"}${euro(Math.abs(diff))}`
        : format === "x"
          ? `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(1)}×`
          : kpi.previous > 0
            ? `${diff > 0 ? "+" : "−"}${Math.abs(Math.round((diff / kpi.previous) * 100))}%`
            : format === "money"
              ? `+${euro(diff)}`
              : `+${Math.round(diff)}`;
  return (
    <span className={`text-xs font-semibold ${better ? "text-emerald-700" : "text-red-700"}`}>
      {diff > 0 ? "▲" : "▼"} {label} <span className="font-normal text-wine/45">{compare}</span>
    </span>
  );
}

const card = "rounded-xl border border-border-subtle bg-beige/60 break-inside-avoid";
const th = "px-4 py-2.5 font-medium";
const headRow = "border-b border-border-subtle text-xs uppercase tracking-[0.06em] text-wine/50";
const td = "px-4 py-2.5 text-right tabular-nums";

function Stat({ label, value, tone, children }: { label: string; value: string; tone?: "bad"; children?: React.ReactNode }) {
  return (
    <div className={`${card} flex min-w-0 flex-col gap-1 p-4`}>
      <p className="text-xs font-medium text-wine/55">{label}</p>
      <p className={`font-serif text-3xl leading-tight tabular-nums ${tone === "bad" ? "text-red-700" : "text-burgundy"}`}>{value}</p>
      {children}
    </div>
  );
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-4 border-t border-border-subtle pt-8 print:pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-serif text-2xl text-burgundy">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Panel({ title, aside, children, className = "" }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`${card} p-4 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-wine">{title}</p>
        {aside ? <p className="text-xs text-wine/55">{aside}</p> : null}
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

/** One row per item: a label, a bar from 0 to 100%, and the count behind it. */
function RateRows({ rows }: { rows: { label: string; rate: number | null; detail: string }[] }) {
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate capitalize text-wine">{r.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-wine/10">
            <span className="block h-full rounded-full bg-burgundy" style={{ width: `${Math.round((r.rate ?? 0) * 100)}%` }} />
          </span>
          <span className="tabular-nums text-wine">
            {pct(r.rate)} <span className="text-wine/45">· {r.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function ShareBar({ title, shares }: { title: string; shares: Share[] }) {
  const total = shares.reduce((s, x) => s + x.count, 0);
  const tones = ["bg-burgundy", "bg-burgundy/70", "bg-burgundy/45", "bg-burgundy/25", "bg-wine/10"];
  return (
    <div className={`${card} p-4`}>
      <p className="text-sm font-medium text-wine">{title}</p>
      <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {shares.map((s, i) =>
          s.count > 0 ? <div key={s.label} className={tones[i % tones.length]} style={{ width: `${(s.count / Math.max(1, total)) * 100}%` }} /> : null,
        )}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {shares.map((s, i) => (
          <li key={s.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-wine/75">
              <span className={`h-2 w-2 rounded-full ${tones[i % tones.length]}`} />
              {s.label}
            </span>
            <span className="tabular-nums text-wine">
              {s.count} <span className="text-wine/45">· {total > 0 ? Math.round((s.count / total) * 100) : 0}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Legend({ items }: { items: { swatch: string; label: string }[] }) {
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-wine/55">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className={i.swatch} /> {i.label}
        </span>
      ))}
    </p>
  );
}

/** Tickets bought per month, by the day they paid. */
function SalesChart({ data }: { data: BoardData }) {
  const max = Math.max(1, ...data.sales.map((m) => m.seats));
  return (
    <Panel title="Verkocht per maand" aside="op aankoopdatum">
      <div className="flex h-40 items-end gap-2">
        {data.sales.map((m) => (
          <div key={m.month} className="flex h-full flex-1 flex-col justify-end" title={`${monthName(m.month)}: ${m.seats} plekken verkocht, ${euro(m.revenueCents)}`}>
            <span className="mb-1 text-center text-[11px] tabular-nums text-wine/70">{m.seats > 0 ? m.seats : ""}</span>
            <div className="rounded-t bg-burgundy" style={{ height: `${(m.seats / max) * 85}%`, minHeight: m.seats > 0 ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2 text-center text-[11px] text-wine/50">
        {data.sales.map((m) => (
          <span key={m.month} className={`flex-1 ${m.month === data.month ? "font-semibold text-wine" : ""}`}>
            {monthShort(m.month)}
            <span className="block tabular-nums text-wine/70">{m.revenueCents > 0 ? euro(m.revenueCents) : ""}</span>
          </span>
        ))}
      </div>
    </Panel>
  );
}

/** Per Sunday month: how many days before the Sunday its tickets were bought.
 * Box p25 to p75, line at the median, whiskers to the first and last ticket. */
function LeadTimeChart({ data }: { data: BoardData }) {
  const rows = data.leadTimes;
  const axis = Math.max(28, Math.ceil(Math.max(0, ...rows.map((r) => r.max)) / 14) * 14);
  const x = (days: number) => `${(Math.min(days, axis) / axis) * 100}%`;
  const ticks = Array.from({ length: axis / 14 + 1 }, (_, i) => i * 14);
  const recent = data.leadMedianRecent;
  return (
    <Panel title="Hoe vroeg boeken ze" aside="dagen voor de zondag">
      {rows.length === 0 ? (
        <p className="text-sm text-wine/60">–</p>
      ) : (
        <div className="grid grid-cols-[2.5rem_1fr_3rem] items-center gap-x-3 gap-y-2 text-[11px]">
          {rows.map((r) => {
            const few = r.tickets < 10;
            return (
              <div key={r.month} className="contents" title={`${monthName(r.month)}: ${r.tickets} tickets, mediaan ${r.median} dagen, helft tussen ${r.p25} en ${r.p75}, ${r.min} tot ${r.max}`}>
                <span className={r.month === data.month ? "font-semibold text-wine" : "text-wine/50"}>{monthShort(r.month)}</span>
                <span className={`relative h-5 ${few ? "opacity-40" : ""}`}>
                  <span className="absolute top-1/2 h-px bg-wine/40" style={{ left: x(r.min), width: `calc(${x(r.max)} - ${x(r.min)})` }} />
                  <span className="absolute top-1 bottom-1 w-px bg-wine/40" style={{ left: x(r.min) }} />
                  <span className="absolute top-1 bottom-1 w-px bg-wine/40" style={{ left: x(r.max) }} />
                  <span
                    className="absolute inset-y-0 rounded-sm border border-burgundy bg-burgundy/20"
                    style={{ left: x(r.p25), width: `calc(${x(r.p75)} - ${x(r.p25)})`, minWidth: 2 }}
                  />
                  <span className="absolute inset-y-0 w-0.5 bg-burgundy" style={{ left: x(r.median) }} />
                </span>
                <span className="tabular-nums text-wine">
                  {r.median} d{few ? <span className="block text-[10px] text-wine/45">{r.tickets} tickets</span> : null}
                </span>
              </div>
            );
          })}
          <span />
          <span className="relative mt-1 h-4 text-wine/45">
            {ticks.map((t) => (
              <span key={t} className="absolute -translate-x-1/2 tabular-nums" style={{ left: x(t) }}>
                {t}
              </span>
            ))}
          </span>
          <span />
        </div>
      )}
      {recent ? (
        <p className="mt-4 border-t border-border-subtle pt-3 text-sm text-wine/70">
          Helft van de tickets verkocht vanaf <span className="font-semibold text-wine">{recent.days} dagen</span> voor de zondag
          <span className="text-wine/45"> · zondagen afgelopen 90 dagen, {recent.tickets} tickets</span>
        </p>
      ) : null}
    </Panel>
  );
}

export function BoardView({
  data,
  feedback,
  monthHref,
  eventHref,
  periodHref,
  feedbackHref,
  waitlistHref,
}: {
  data: BoardData;
  feedback: FeedbackSummary | null;
  monthHref: (month: string) => string;
  eventHref: (id: string) => string;
  periodHref: (days: number) => string;
  feedbackHref: string;
  waitlistHref: string;
}) {
  const k = data.kpis;
  const maxRevenue = Math.max(1, ...data.months.map((m) => Math.max(m.revenueCents, m.targetCents ?? 0)));
  const maxGuests = Math.max(1, ...data.months.map((m) => m.newGuests + m.returningGuests));
  const hasMembershipRevenue = data.months.some((m) => m.membershipCents > 0);
  const funnelTop = data.funnel.posthog?.[0]?.count ?? 0;
  const contribution = data.unit.contributionCents;
  const points = data.series.points;
  const maxDaySeats = Math.max(1, ...points.map((d) => d.seats));
  const maxDaySpend = Math.max(1, ...points.map((d) => d.spendCents ?? 0));
  const labelStep = Math.max(1, Math.ceil(points.length / 8));
  const periodName = (days: number) => (days >= 365 ? "jaar" : `${days} dagen`);
  const periodLabel = periodName(data.period.days);
  const bucketName = (day: string) => (data.series.bucket === "week" ? `Week van ${dayShort(day)}` : dayShort(day));
  const r = data.retention;
  const newest = [...data.cohorts].reverse();
  const thisMonth = monthName(data.month, false);
  const returningNow = data.months.find((m) => m.month === data.month);
  const cityTotal = data.cityMonth.reduce(
    (t, c) => ({
      sundays: t.sundays + c.sundays,
      seats: t.seats + c.seats,
      capacity: t.capacity + c.capacity,
      newFaces: t.newFaces + c.newFaces,
      returning: t.returning + c.returning,
      revenueCents: t.revenueCents + c.revenueCents,
    }),
    { sundays: 0, seats: 0, capacity: 0, newFaces: 0, returning: 0, revenueCents: 0 },
  );
  const nextMonth = (() => {
    const [y, m] = data.month.split("-").map(Number) as [number, number];
    return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  })();

  return (
    <div className="space-y-10 print:space-y-6">
      <style>{`@media print {
        aside, header.fixed, .no-print { display: none !important; }
        .lg\\:pl-60 { padding-left: 0 !important; }
        main { padding-top: 0 !important; max-width: none !important; }
        body { background: #fff !important; }
      }`}</style>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-wine/45">Cijfers</p>
          <h1 className="mt-1 font-serif text-4xl capitalize text-burgundy">{monthName(data.month)}</h1>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <Link href={monthHref(data.previousMonth)} className="rounded-full border border-border-subtle bg-cream px-3 py-1.5 text-sm text-wine hover:border-burgundy/30">
            ← {monthName(data.previousMonth, false)}
          </Link>
          {!data.isCurrentMonth ? (
            <>
              <Link href={monthHref(nextMonth)} className="rounded-full border border-border-subtle bg-cream px-3 py-1.5 text-sm text-wine hover:border-burgundy/30">
                {monthName(nextMonth, false)} →
              </Link>
              <Link href={monthHref("")} className="rounded-full border border-border-subtle bg-cream px-3 py-1.5 text-sm text-wine hover:border-burgundy/30">
                Deze maand
              </Link>
            </>
          ) : null}
          <SnapshotButton />
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label={`Plekken ${thisMonth}`} value={String(k.seats.value ?? 0)}>
          {k.projectedSeats !== null ? <p className="text-xs text-wine/70">Verwacht {k.projectedSeats}</p> : null}
          <Delta kpi={k.seats} good="up" format="count" />
        </Stat>
        <Stat label="Nieuwe gezichten" value={String(k.newFaces.value ?? 0)}>
          <p className="text-xs text-wine/70">Voor het eerst bij MyTable</p>
          <Delta kpi={k.newFaces} good="up" format="count" />
        </Stat>
        <Stat label="Terugkerend" value={pct(k.returningShare.value)}>
          <p className="text-xs text-wine/70">
            {returningNow?.returningGuests ?? 0} van {(returningNow?.returningGuests ?? 0) + (returningNow?.newGuests ?? 0)} gasten
          </p>
          <Delta kpi={k.returningShare} good="up" format="pct" />
        </Stat>
        <Stat label={`Omzet ${thisMonth}`} value={euro(k.revenueCents.value)}>
          <p className="text-xs text-wine/70">
            Tickets {euro(k.ticketRevenueCents.value)} · Leden {euro(k.membershipRevenueCents.value)}
          </p>
          {k.targetCents !== null ? (
            <>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-wine/10">
                <div
                  className={`h-full rounded-full ${(k.revenueCents.value ?? 0) >= k.targetCents ? "bg-emerald-600" : "bg-burgundy"}`}
                  style={{ width: `${Math.min(100, ((k.revenueCents.value ?? 0) / k.targetCents) * 100)}%` }}
                />
              </div>
              <p className="text-xs text-wine/55">Doel {euro(k.targetCents)}</p>
            </>
          ) : null}
          <Delta kpi={k.revenueCents} good="up" format="money" />
        </Stat>
        <Stat label="Vulgraad" value={pct(k.fillRate.value)}>
          <p className="text-xs text-wine/70">Zondagen die al geweest zijn</p>
          <Delta kpi={k.fillRate} good="up" format="pct" />
        </Stat>
      </div>

      <Section title={`Per stad · ${thisMonth}`}>
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className={headRow}>
                <th className={th}>Stad</th>
                <th className={`${th} text-right`}>Zondagen</th>
                <th className={`${th} text-right`}>Plekken</th>
                <th className={`${th} text-right`}>Vol</th>
                <th className={`${th} text-right`}>Nieuwe gezichten</th>
                <th className={`${th} text-right`}>Terug</th>
                <th className={`${th} text-right`}>Omzet</th>
                <th className={`${th} text-right`}>Op de lijst</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.cityMonth.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-4 text-wine/55">
                    –
                  </td>
                </tr>
              ) : (
                data.cityMonth.map((c) => (
                  <tr key={c.city}>
                    <td className="px-4 py-2.5 font-medium text-wine">{c.city}</td>
                    <td className={td}>{c.sundays}</td>
                    <td className={td}>
                      {c.seats}
                      <span className="text-wine/45">/{c.capacity}</span>
                    </td>
                    <td className={td}>{pct(c.capacity > 0 ? c.seats / c.capacity : null)}</td>
                    <td className={td}>{c.newFaces}</td>
                    <td className={td}>{c.returning}</td>
                    <td className={td}>{euro(c.revenueCents)}</td>
                    <td className={`${td} text-wine/70`}>{c.waitlist}</td>
                  </tr>
                ))
              )}
            </tbody>
            {data.cityMonth.length > 1 ? (
              <tfoot>
                <tr className="border-t border-border-subtle font-semibold text-wine">
                  <td className="px-4 py-2.5">Totaal</td>
                  <td className={td}>{cityTotal.sundays}</td>
                  <td className={td}>
                    {cityTotal.seats}
                    <span className="font-normal text-wine/45">/{cityTotal.capacity}</span>
                  </td>
                  <td className={td}>{pct(cityTotal.capacity > 0 ? cityTotal.seats / cityTotal.capacity : null)}</td>
                  <td className={td}>{cityTotal.newFaces}</td>
                  <td className={td}>{cityTotal.returning}</td>
                  <td className={td}>{euro(cityTotal.revenueCents)}</td>
                  <td className={td} />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </Section>

      <Section title="Groei per maand">
        <div className="grid gap-3 lg:grid-cols-2">
          <Panel title="Gasten per maand">
            <div className="flex h-40 items-end gap-2">
              {data.months.map((m) => {
                const total = m.newGuests + m.returningGuests;
                return (
                  <div
                    key={m.month}
                    className="flex h-full flex-1 flex-col justify-end"
                    title={`${monthName(m.month)}: ${m.newGuests} nieuw, ${m.returningGuests} terug`}
                  >
                    <span className="mb-1 text-center text-[11px] tabular-nums text-wine/70">{total > 0 ? total : ""}</span>
                    <div className="flex flex-col justify-end gap-0.5" style={{ height: `${(total / maxGuests) * 85}%`, minHeight: total > 0 ? 2 : 0 }}>
                      {m.returningGuests > 0 ? (
                        <div className="rounded-t bg-amber-500" style={{ height: `${(m.returningGuests / total) * 100}%`, minHeight: 2 }} />
                      ) : null}
                      <div
                        className={`${m.returningGuests > 0 ? "" : "rounded-t"} ${m.future ? "border border-dashed border-burgundy/50 bg-burgundy/15" : "bg-burgundy"}`}
                        style={{ height: `${total > 0 ? (m.newGuests / total) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex gap-2 text-center text-[11px] text-wine/50">
              {data.months.map((m) => (
                <span key={m.month} className={`flex-1 ${m.month === data.month ? "font-semibold text-wine" : ""}`}>
                  {monthShort(m.month)}
                </span>
              ))}
            </div>
            <Legend
              items={[
                { swatch: "h-2.5 w-2.5 rounded-sm bg-burgundy", label: "Nieuw" },
                { swatch: "h-2.5 w-2.5 rounded-sm bg-amber-500", label: "Terug" },
                { swatch: "h-2.5 w-2.5 rounded-sm border border-dashed border-burgundy/50 bg-burgundy/15", label: "Al geboekt" },
              ]}
            />
          </Panel>

          <Panel title="Omzet per maand">
            <div className="flex h-40 items-end gap-2">
              {data.months.map((m) => (
                <div key={m.month} className="relative flex h-full flex-1 flex-col justify-end">
                  {m.targetCents !== null ? (
                    <div className="absolute inset-x-0 border-t-2 border-dashed border-wine/40" style={{ bottom: `${(m.targetCents / maxRevenue) * 100}%` }} />
                  ) : null}
                  <div
                    className="flex flex-col justify-end gap-0.5"
                    style={{ height: `${(m.revenueCents / maxRevenue) * 100}%`, minHeight: m.revenueCents > 0 ? 2 : 0 }}
                    title={`${monthName(m.month)}: ${euro(m.revenueCents)} (tickets ${euro(m.ticketCents)}, leden ${euro(m.membershipCents)}), ${m.seats} plekken${m.targetCents !== null ? `, doel ${euro(m.targetCents)}` : ""}`}
                  >
                    {m.membershipCents > 0 ? (
                      <div className="rounded-t bg-amber-500" style={{ height: `${(m.membershipCents / m.revenueCents) * 100}%`, minHeight: 2 }} />
                    ) : null}
                    <div
                      className={`${m.membershipCents > 0 ? "" : "rounded-t"} ${m.future ? "border border-dashed border-burgundy/50 bg-burgundy/15" : "bg-burgundy"}`}
                      style={{ height: `${m.revenueCents > 0 ? (m.ticketCents / m.revenueCents) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2 text-center text-[11px] text-wine/50">
              {data.months.map((m) => (
                <span key={m.month} className={`flex-1 ${m.month === data.month ? "font-semibold text-wine" : ""}`}>
                  {monthShort(m.month)}
                  <span className="block tabular-nums text-wine/70">{m.revenueCents > 0 ? euro(m.revenueCents) : ""}</span>
                </span>
              ))}
            </div>
            <Legend
              items={[
                { swatch: "h-2.5 w-2.5 rounded-sm bg-burgundy", label: "Tickets" },
                ...(hasMembershipRevenue ? [{ swatch: "h-2.5 w-2.5 rounded-sm bg-amber-500", label: "Leden" }] : []),
                { swatch: "h-2.5 w-2.5 rounded-sm border border-dashed border-burgundy/50 bg-burgundy/15", label: "Al verkocht" },
                { swatch: "w-4 border-t-2 border-dashed border-wine/40", label: "Doel" },
              ]}
            />
          </Panel>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <SalesChart data={data} />
          <LeadTimeChart data={data} />
        </div>
      </Section>

      <Section title="Komen ze terug?">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Stat label="Boekt binnen 60 dagen opnieuw" value={pct(k.comeBack60.rate)}>
            <p className="text-xs text-wine/70">
              {k.comeBack60.back} van {k.comeBack60.base} gasten met hun eerste zondag 60+ dagen geleden
            </p>
            <p className="text-xs text-wine/55">{r.winBackTotal} zonder nieuwe boeking, met een open zondag in hun stad</p>
          </Stat>
          <div className="grid gap-3 sm:grid-cols-2">
            <Panel title="Per stad, ooit terug">
              <RateRows rows={r.cities.map((c) => ({ label: c.city, rate: c.guests > 0 ? c.back / c.guests : null, detail: `${c.back}/${c.guests}` }))} />
            </Panel>
            <Panel title="Per maand van de eerste zondag">
              <RateRows rows={newest.map((c) => ({ label: monthName(c.month, false), rate: c.guests > 0 ? c.backEver / c.guests : null, detail: `${c.backEver}/${c.guests}` }))} />
            </Panel>
          </div>
        </div>

        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className={headRow}>
                <th className={th}>Eerste zondag</th>
                <th className={`${th} text-right`}>Gasten</th>
                <th className={`${th} text-right`}>Binnen 30 dagen</th>
                <th className={`${th} text-right`}>60 dagen</th>
                <th className={`${th} text-right`}>90 dagen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {newest.map((c) => (
                <tr key={c.month}>
                  <td className="px-4 py-2.5 capitalize text-wine">{monthName(c.month)}</td>
                  <td className={td}>{c.guests}</td>
                  {([
                    [c.back30, 30],
                    [c.back60, 60],
                    [c.back90, 90],
                  ] as const).map(([n, days]) => (
                    <td key={days} className={td}>
                      {c.matured >= days ? `${Math.round((n / Math.max(1, c.guests)) * 100)}%` : <span className="text-wine/30">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {r.winBack.length > 0 ? (
          <details className={`${card} no-print`}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-wine">Nog niet terug · {r.winBackTotal}</summary>
            <div className="overflow-x-auto border-t border-border-subtle">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className={headRow}>
                    <th className={th}>Gast</th>
                    <th className={th}>Stad</th>
                    <th className={th}>Was er op</th>
                    <th className={th}>Open zondag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {r.winBack.map((g) => (
                    <tr key={g.email}>
                      <td className="px-4 py-2 text-wine">
                        {g.name || "–"} <span className="text-wine/45">{g.email}</span>
                      </td>
                      <td className="px-4 py-2">{g.city}</td>
                      <td className="px-4 py-2 tabular-nums text-wine/75">{dateShort(g.lastAt)}</td>
                      <td className="px-4 py-2 tabular-nums text-wine/75">{dateShort(g.nextAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}
      </Section>

      <Section title="Club members">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Stat label="Betalend" value={String(data.members.paying)} />
          <Stat label="Gratis" value={String(data.members.complimentary)} />
          <Stat label={`Nieuw in ${thisMonth}`} value={String(k.members.new)} />
          <Stat label={`Opgezegd in ${thisMonth}`} value={String(k.members.churned)} tone={k.members.churned > 0 ? "bad" : undefined} />
          <Stat label="MRR" value={euro(k.mrrCents.value)}>
            <Delta kpi={k.mrrCents} good="up" format="money" />
          </Stat>
        </div>
      </Section>

      <Section
        title="Hoe was het?"
        aside={
          <Link href={feedbackHref} className="no-print text-sm text-burgundy hover:underline">
            Alle feedback →
          </Link>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Gezelschap NPS, 90 dagen" value={feedback?.nps === null || !feedback ? "–" : `${feedback.nps > 0 ? "+" : ""}${feedback.nps}`} />
          <Stat label="Bar" value={feedback?.stars ? `${feedback.stars.toFixed(1).replace(".", ",")} ★` : "–"} />
          <Stat label="Klik" value={feedback && feedback.answered > 0 ? pct(feedback.picked / feedback.answered) : "–"}>
            {feedback ? <p className="text-xs text-wine/70">{feedback.mutual} wederzijds</p> : null}
          </Stat>
          <Stat label="Respons" value={feedback && feedback.mailed > 0 ? pct(feedback.answered / feedback.mailed) : "–"}>
            {feedback ? (
              <p className="text-xs text-wine/70">
                {feedback.answered} van {feedback.mailed}
              </p>
            ) : null}
          </Stat>
        </div>
      </Section>

      <Section
        title="Waar komen ze vandaan?"
        aside={
          <div className="no-print flex overflow-hidden rounded-full border border-border-subtle bg-cream text-sm">
            {BOARD_PERIODS.map((days) => (
              <Link
                key={days}
                href={periodHref(days)}
                className={`px-3 py-1.5 ${days === data.period.days ? "bg-burgundy text-cream" : "text-wine hover:bg-beige"}`}
              >
                {periodName(days)}
              </Link>
            ))}
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label={`Plekken geboekt, ${periodLabel}`} value={String(data.period.seats.value ?? 0)}>
            <p className="text-xs text-wine/70">{euro(data.period.revenueCents.value)}</p>
            <Delta kpi={data.period.seats} good="up" format="count" label={`vs ${periodLabel} ervoor`} />
          </Stat>
          <Stat
            label={`Advertentiekosten per plek, ${periodLabel}`}
            value={euro(data.period.costPerSeatCents, 2)}
            tone={data.period.costPerSeatCents !== null && data.period.costPerSeatCents > data.unit.avgPriceCents ? "bad" : undefined}
          >
            <p className="text-xs text-wine/70">
              Uitgegeven {euro(data.period.spendCents)} · ROAS {k.roas.value === null ? "–" : `${k.roas.value.toFixed(2)}×`}
            </p>
            {contribution !== null ? <p className="text-xs text-wine/55">Over per plek {euro(contribution, 2)}</p> : null}
          </Stat>
          <Stat label="Waarde per gast" value={euro(data.unit.ltvCents, 2)}>
            <p className="text-xs text-wine/70">
              Kosten per nieuwe gast {euro(data.unit.cacCents, 2)} · {data.unit.ticketsPerGuest.toFixed(2)} plekken per gast
            </p>
          </Stat>
          <Stat label="Wachtlijst" value={k.waitlistTotal.toLocaleString("nl-NL")}>
            <p className="text-xs text-wine/70">+{k.waitlistNew.value ?? 0} in {thisMonth}</p>
            <Link href={waitlistHref} className="no-print text-xs text-burgundy hover:underline">
              Details →
            </Link>
          </Stat>
        </div>

        <Panel
          title={data.series.bucket === "week" ? "Per week, een jaar" : `Per dag, ${points.length} dagen`}
          aside={
            data.adSpendStale && data.adSpendThrough ? (
              <span className="font-semibold text-red-700">Advertentiekosten t/m {dayShort(data.adSpendThrough)}</span>
            ) : null
          }
        >
          <p className="text-xs text-wine/55">Plekken geboekt</p>
          <div className="mt-1 flex h-24 items-end gap-px">
            {points.map((d) => (
              <div key={d.day} className="flex h-full flex-1 flex-col justify-end" title={`${bucketName(d.day)}: ${d.seats} plekken`}>
                <div className="rounded-t-sm bg-burgundy" style={{ height: `${(d.seats / maxDaySeats) * 100}%`, minHeight: d.seats > 0 ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-wine/55">Advertenties</p>
          <div className="mt-1 flex h-16 items-end gap-px">
            {points.map((d) => (
              <div
                key={d.day}
                className={`flex h-full flex-1 flex-col justify-end ${d.spendCents === null ? "bg-wine/5" : ""}`}
                title={`${bucketName(d.day)}: ${d.spendCents === null ? "niet ingelezen" : euro(d.spendCents, 2)}`}
              >
                <div
                  className="rounded-t-sm bg-amber-500"
                  style={{ height: `${((d.spendCents ?? 0) / maxDaySpend) * 100}%`, minHeight: (d.spendCents ?? 0) > 0 ? 2 : 0 }}
                />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-wine/50">
            {points.filter((_, i) => i % labelStep === 0).map((d) => (
              <span key={d.day}>{dayShort(d.day)}</span>
            ))}
          </div>
        </Panel>

        <div className="grid gap-3 lg:grid-cols-2">
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className={headRow}>
                  <th className={th}>Kanaal, {periodLabel}</th>
                  <th className={`${th} text-right`}>Plekken</th>
                  <th className={`${th} text-right`}>Omzet</th>
                  <th className={`${th} text-right`}>Uitgegeven</th>
                  <th className={`${th} text-right`}>Per plek</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {data.channels.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-4 text-wine/55">
                      –
                    </td>
                  </tr>
                ) : (
                  data.channels.map((c) => (
                    <tr key={c.channel}>
                      <td className="px-4 py-2.5 text-wine">{c.channel}</td>
                      <td className={td}>{c.seats}</td>
                      <td className={td}>{euro(c.revenueCents)}</td>
                      <td className={`${td} text-wine/70`}>{c.spendCents === null ? "–" : euro(c.spendCents)}</td>
                      <td
                        className={`${td} ${
                          c.spendCents !== null && c.seats > 0 && c.spendCents / c.seats > data.unit.avgPriceCents ? "font-semibold text-red-700" : "text-wine"
                        }`}
                      >
                        {c.spendCents === null ? "–" : c.seats > 0 ? euro(c.spendCents / c.seats, 2) : "0 plekken"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Panel title="Van bezoek tot boeking, 30 dagen">
            {data.funnel.posthog ? (
              <ol className="space-y-3">
                {data.funnel.posthog.map((step, i, all) => {
                  const prevCount = i > 0 ? all[i - 1]!.count : null;
                  return (
                    <li key={step.label}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-wine">{step.label}</span>
                        <span className="tabular-nums text-wine">
                          {step.count.toLocaleString("nl-NL")}
                          {prevCount ? <span className="ml-2 text-xs text-wine/45">{Math.round((step.count / prevCount) * 100)}%</span> : null}
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-wine/10">
                        <div className="h-full rounded-full bg-burgundy" style={{ width: `${funnelTop > 0 ? Math.max(1, (step.count / funnelTop) * 100) : 0}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="text-sm text-wine/60">–</p>
            )}
            <p className="mt-4 border-t border-border-subtle pt-3 text-sm text-wine/70">
              Wachtlijst, 30 dagen: {data.funnel.waitlistNew} nieuw, {data.funnel.waitlistBooked} geboekt (
              {data.funnel.waitlistNew > 0 ? Math.round((data.funnel.waitlistBooked / data.funnel.waitlistNew) * 100) : 0}%)
            </p>
          </Panel>
        </div>
      </Section>

      <Section title="Komende zondagen">
        <div className="grid gap-3 sm:grid-cols-2">
          <Stat label={`Niet gekomen, ${thisMonth}`} value={pct(k.noShowRate.value)} />
          <Stat label={`Vragen ingevuld, ${thisMonth}`} value={pct(k.answeredRate.value)}>
            <Delta kpi={k.answeredRate} good="up" format="pct" />
          </Stat>
        </div>

        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead>
              <tr className={headRow}>
                <th className={th}>Zondag</th>
                <th className={th}>Stad</th>
                <th className={`${th} w-1/3`}>Verkocht</th>
                <th className={`${th} text-right`}>Open</th>
                <th className={`${th} text-right`}>Dagen</th>
                <th className={`${th} text-right`}>Nodig per dag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.upcoming.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-4 text-wine/55">
                    –
                  </td>
                </tr>
              ) : (
                data.upcoming.map((u) => {
                  const open = Math.max(0, u.capacity - u.sold);
                  const fill = u.capacity > 0 ? u.sold / u.capacity : 0;
                  const urgent = u.daysLeft <= 14 && fill < 0.5;
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-2.5">
                        <Link href={eventHref(u.id)} className="text-burgundy hover:underline">
                          {dateShort(u.date)}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-wine">{u.city}</td>
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-3">
                          <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-wine/10">
                            <span className={`block h-full rounded-full ${urgent ? "bg-red-700" : "bg-burgundy"}`} style={{ width: `${Math.min(100, fill * 100)}%` }} />
                          </span>
                          <span className={`tabular-nums ${urgent ? "font-semibold text-red-700" : "text-wine"}`}>
                            {u.sold}/{u.capacity}
                          </span>
                        </span>
                      </td>
                      <td className={td}>{open}</td>
                      <td className={td}>{u.daysLeft}</td>
                      <td className={td}>{open === 0 ? "vol" : (open / Math.max(1, u.daysLeft)).toFixed(1).replace(".", ",")}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Wie is onze gast?">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ShareBar title="Leeftijd" shares={data.guests.age} />
          <ShareBar title="Komt" shares={data.guests.company} />
          <ShareBar title="Taal aan tafel" shares={data.guests.language} />
          <ShareBar title="Nieuw of terug" shares={data.guests.newVsReturning} />
        </div>
      </Section>
    </div>
  );
}
