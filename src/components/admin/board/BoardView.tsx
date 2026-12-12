import type { IntakeRow, IntakeUnit } from "@/lib/admin/intake-data";
import { INTAKE_UNITS } from "@/lib/admin/intake-data";
import Link from "next/link";
import { Fragment } from "react";
import { PACE_STYLE, sundayPace } from "@/lib/admin/pace";
import { BUCKETS, FIRST_MONTH, monthsIn, shiftMonth } from "@/lib/admin/board-data";
import type { BoardData, Bucket, Kpi, Range, Share } from "@/lib/admin/board-data";
import type { FeedbackOverview } from "@/lib/admin/feedback-overview";
import { BookedAdsChart } from "./BookedAdsChart";
import { ChannelTable } from "./ChannelTable";
import { CsvButton } from "./CsvButton";
import { FeedbackTab } from "./FeedbackTab";
import { GrowthChart } from "./GrowthChart";
import type { Growth } from "@/lib/admin/growth-types";
import { SnapshotButton } from "./SnapshotButton";
import { VenueGrowthMap } from "./VenueGrowthMap";
import type { ProspectMapRow, VenueMapRow } from "@/lib/admin/venue-map-data";

/** Cijfers: one period picker on top, used by every tab. Charts show all
 * history per week, month or quarter, with the chosen period highlighted. */

export const TABS = [
  { id: "overzicht", label: "Overzicht" },
  { id: "verkoop", label: "Verkoop" },
  { id: "gasten", label: "Gasten" },
  { id: "marketing", label: "Marketing" },
  { id: "zondagen", label: "Zondagen" },
  { id: "feedback", label: "Feedback" },
  { id: "kaart", label: "Kaart" },
] as const;
export type Tab = (typeof TABS)[number]["id"];

const BUCKET_LABEL: Record<Bucket, string> = { week: "Week", month: "Maand", quarter: "Kwartaal" };

const euro = (cents: number | null, digits = 0) =>
  cents === null ? "–" : `€${(cents / 100).toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const monthName = (key: string, withYear = true) =>
  new Intl.DateTimeFormat("nl-NL", { month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(
    new Date(`${key.slice(0, 7)}-15T12:00:00Z`),
  );
const monthShort = (key: string) =>
  new Intl.DateTimeFormat("nl-NL", { month: "short", timeZone: "UTC" }).format(new Date(`${key.slice(0, 7)}-15T12:00:00Z`)).replace(".", "");
const dayShort = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)).replace(".", "");
const dateShort = (value: string) =>
  new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(value)).replace(/\./g, "");
const quarterOf = (key: string) => Math.floor((Number(key.slice(5, 7)) - 1) / 3) + 1;

/** Short label under a bar, and the full name in its tooltip. */
const keyLabel = (key: string, b: Bucket) => (b === "week" ? dayShort(key) : b === "quarter" ? `K${quarterOf(key)} '${key.slice(2, 4)}` : monthShort(key));
const keyTitle = (key: string, b: Bucket) =>
  b === "week" ? `Week van ${dayShort(key)}` : b === "quarter" ? `K${quarterOf(key)} ${key.slice(0, 4)}` : monthName(key);

export function rangeTitle(r: Range) {
  if (r.from === r.to) return monthName(r.from);
  if (r.from.slice(0, 4) === r.to.slice(0, 4)) return `${monthShort(r.from)} t/m ${monthName(r.to)}`;
  return `${monthShort(r.from)} ${r.from.slice(0, 4)} t/m ${monthName(r.to)}`;
}

type Direction = "up" | "down";

function Delta({ kpi, good, format, label }: { kpi: Kpi; good: Direction; format: "count" | "money" | "pct" | "x"; label: string }) {
  if (kpi.value === null || kpi.previous === null) return null;
  const diff = kpi.value - kpi.previous;
  if (Math.abs(diff) < 1e-9) return <span className="text-xs text-wine/45">gelijk</span>;
  const better = good === "up" ? diff > 0 : diff < 0;
  const text =
    format === "pct"
      ? `${diff > 0 ? "+" : "−"}${Math.abs(Math.round(diff * 100))} pp`
      : format === "x"
        ? `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(2).replace(".", ",")}×`
        : kpi.previous > 0 && Math.abs(diff / kpi.previous) > 3
          ? // From next to nothing a percentage says little: show where it came from.
            `was ${format === "money" ? euro(kpi.previous) : Math.round(kpi.previous).toLocaleString("nl-NL")}`
          : kpi.previous > 0
            ? `${diff > 0 ? "+" : "−"}${Math.abs(Math.round((diff / kpi.previous) * 100))}%`
          : format === "money"
            ? `+${euro(diff)}`
            : `+${Math.round(diff)}`;
  return (
    <span className={`text-xs font-semibold ${better ? "text-emerald-700" : "text-red-700"}`}>
      {diff > 0 ? "▲" : "▼"} {text} <span className="font-normal text-wine/45">{label}</span>
    </span>
  );
}

/** Ad cost per seat against what a seat brings in: the bar turns red past the ticket price. */
function CostBar({ cost, price }: { cost: number | null; price: number }) {
  if (cost === null || price <= 0) return null;
  const over = cost > price;
  return (
    <div className="space-y-1">
      <span className="block h-1.5 overflow-hidden rounded-full bg-wine/10">
        <span className={`block h-full rounded-full ${over ? "bg-red-700" : "bg-emerald-600"}`} style={{ width: `${Math.min(100, (cost / price) * 100)}%` }} />
      </span>
      <p className="text-xs text-wine/70">
        {Math.round((cost / price) * 100)}% van een plek ({euro(price, 2)})
      </p>
    </div>
  );
}

const card = "rounded-xl border border-border-subtle bg-beige/60 break-inside-avoid";
const th = "px-4 py-2.5 font-medium";
const headRow = "border-b border-border-subtle text-xs uppercase tracking-[0.06em] text-wine/50";
const td = "px-4 py-2.5 text-right tabular-nums";

function Stat({ label, value, tone, spark, children }: { label: string; value: string; tone?: "bad"; spark?: SparkPoint[]; children?: React.ReactNode }) {
  return (
    <div className={`${card} flex min-w-0 flex-col gap-1 p-4`}>
      <p className="text-xs font-medium text-wine/55">{label}</p>
      <div className="flex items-end justify-between gap-2">
        <p className={`font-serif text-3xl leading-tight tabular-nums ${tone === "bad" ? "text-red-700" : "text-burgundy"}`}>{value}</p>
        {spark ? <Spark points={spark} /> : null}
      </div>
      {children}
    </div>
  );
}

type SparkPoint = { key: string; value: number; inRange: boolean; title: string };

/** A small bar per month (or week): the chosen period dark, the rest faint. */
function Spark({ points }: { points: SparkPoint[] }) {
  const shown = points.slice(-12);
  const max = Math.max(1, ...shown.map((p) => p.value));
  if (shown.length < 2) return null;
  return (
    <span className="mb-1.5 flex h-6 w-16 shrink-0 items-end gap-[2px]" aria-hidden>
      {shown.map((p) => (
        <span
          key={p.key}
          title={p.title}
          className={`flex-1 rounded-t-[2px] ${p.inRange ? "bg-burgundy" : "bg-burgundy/25"}`}
          style={{ height: `${(p.value / max) * 100}%`, minHeight: p.value > 0 ? 2 : 1 }}
        />
      ))}
    </span>
  );
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-serif text-2xl text-burgundy">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Panel({ title, aside, csv, children, className = "" }: { title: string; aside?: React.ReactNode; csv?: { filename: string; rows: (string | number | null)[][] }; children: React.ReactNode; className?: string }) {
  return (
    <div className={`${card} min-w-0 p-4 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-wine">{title}</p>
        <span className="flex items-baseline gap-3">
          {aside ? <span className="text-xs text-wine/55">{aside}</span> : null}
          {csv ? <CsvButton filename={csv.filename} rows={csv.rows} /> : null}
        </span>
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
  const tones = ["bg-burgundy", "bg-burgundy/75", "bg-burgundy/55", "bg-burgundy/40", "bg-burgundy/25", "bg-burgundy/15"];
  // "Onbekend" is always the faintest.
  const tone = (s: Share, i: number) => (s.label === "Onbekend" ? "bg-wine/10" : tones[i % tones.length]);
  return (
    <div className={`${card} p-4`}>
      <p className="text-sm font-medium text-wine">{title}</p>
      <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-wine/5">
        {shares.map((s, i) =>
          s.count > 0 ? <div key={s.label} className={tone(s, i)} style={{ width: `${(s.count / Math.max(1, total)) * 100}%` }} /> : null,
        )}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {shares.map((s, i) => (
          <li key={s.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-wine/75">
              <span className={`h-2 w-2 rounded-full ${tone(s, i)}`} />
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

function Legend({ items, className = "mt-3" }: { items: { swatch: string; label: string }[]; className?: string }) {
  return (
    <p className={`${className} flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-wine/55`}>
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className={i.swatch} /> {i.label}
        </span>
      ))}
    </p>
  );
}

const SWATCH = {
  main: "h-2.5 w-2.5 rounded-sm bg-burgundy",
  second: "h-2.5 w-2.5 rounded-sm bg-amber-500",
  future: "h-2.5 w-2.5 rounded-sm border border-dashed border-burgundy/50 bg-burgundy/15",
  target: "w-4 border-t-2 border-dashed border-wine/40",
};
const FUTURE = "border border-dashed border-burgundy/50 bg-burgundy/15";

type Bar = {
  key: string;
  /** Outside the chosen period: drawn faint. */
  dim: boolean;
  /** Top segment first. */
  segments: { value: number; className: string }[];
  top?: string;
  label: string;
  sub?: string;
  title: string;
  target?: number | null;
};

/** Stacked bars with a label under each (every few when there are many). */
function Bars({ bars, max, height = "h-44" }: { bars: Bar[]; max: number; height?: string }) {
  const dense = bars.length > 16;
  const step = Math.max(1, Math.ceil(bars.length / 12));
  return (
    <>
      <div className={`flex ${height} items-end ${dense ? "gap-0.5" : "gap-1.5"}`}>
        {bars.map((b, i) => {
          const total = b.segments.reduce((s, x) => s + x.value, 0);
          const shown = b.segments.filter((s) => s.value > 0);
          return (
            <div key={b.key} className={`relative flex h-full min-w-0 flex-1 flex-col justify-end ${b.dim ? "opacity-35" : ""}`} title={b.title}>
              {b.target != null ? (
                <div className="absolute inset-x-0 border-t-2 border-dashed border-wine/40" style={{ bottom: `${(b.target / max) * 88}%` }} />
              ) : null}
              {b.top && (!dense || i % step === 0) ? (
                <span className="mb-1 whitespace-nowrap text-center text-[11px] font-medium tabular-nums text-wine/80">{b.top}</span>
              ) : null}
              <div className="flex flex-col justify-end gap-px" style={{ height: `${(total / max) * 88}%`, minHeight: total > 0 ? 2 : 0 }}>
                {shown.map((s, i) => (
                  <div key={i} className={`${i === 0 ? "rounded-t" : ""} ${s.className}`} style={{ height: `${(s.value / total) * 100}%`, minHeight: 2 }} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className={`mt-2 flex ${dense ? "gap-0.5" : "gap-1.5"} text-center text-[11px] text-wine/45`}>
        {bars.map((b, i) => (
          <span key={b.key} className={`min-w-0 flex-1 whitespace-nowrap ${b.dim ? "" : "text-wine/80"}`}>
            {i % step === 0 ? b.label : " "}
            {b.sub && !dense ? <span className="block tabular-nums text-wine/60">{b.sub}</span> : null}
          </span>
        ))}
      </div>
    </>
  );
}

const maxOf = (values: number[]) => Math.max(1, ...values);

function RevenueChart({ data }: { data: BoardData }) {
  const b = data.bucket;
  const hasMembership = data.points.some((p) => p.membershipCents > 0);
  return (
    <Panel
      title="Omzet"
      aside={
        <>
          op datum van de zondag · <span className="font-semibold text-wine">{euro(data.points.filter((p) => p.inRange).reduce((n, p) => n + p.revenueCents, 0))}</span>
        </>
      }
      csv={{
        filename: `omzet-per-${b}`,
        rows: [["Periode", "Tickets (€)", "Leden (€)", "Totaal (€)", "Doel (€)", "Plekken"], ...data.points.map((p) => [p.key, p.ticketCents / 100, p.membershipCents / 100, p.revenueCents / 100, p.targetCents === null ? null : p.targetCents / 100, p.seats])],
      }}
    >
      <Bars
        max={maxOf(data.points.map((p) => Math.max(p.revenueCents, p.targetCents ?? 0)))}
        bars={data.points.map((p) => ({
          key: p.key,
          dim: !p.inRange,
          segments: [
            { value: p.membershipCents, className: "bg-amber-500" },
            { value: p.ticketCents, className: p.future ? FUTURE : "bg-burgundy" },
          ],
          target: p.targetCents,
          label: keyLabel(p.key, b),
          top: p.revenueCents > 0 ? euro(p.revenueCents) : "",
          title: `${keyTitle(p.key, b)}: ${euro(p.revenueCents)} (tickets ${euro(p.ticketCents)}, leden ${euro(p.membershipCents)}), ${p.seats} plekken${p.targetCents !== null ? `, doel ${euro(p.targetCents)}` : ""}`,
        }))}
      />
      <Legend
        items={[
          { swatch: SWATCH.main, label: "Tickets" },
          ...(hasMembership ? [{ swatch: SWATCH.second, label: "Leden" }] : []),
          { swatch: SWATCH.future, label: "Al verkocht" },
          ...(b !== "week" ? [{ swatch: SWATCH.target, label: "Doel" }] : []),
        ]}
      />
    </Panel>
  );
}

function GuestsChart({ data }: { data: BoardData }) {
  const b = data.bucket;
  return (
    <Panel
      title="Gasten aan tafel"
      aside={
        <>
          nieuw of eerder geweest · <span className="font-semibold text-wine">{data.points.filter((p) => p.inRange).reduce((n, p) => n + p.newGuests + p.returningGuests, 0)} gasten</span>
        </>
      }
      csv={{
        filename: `gasten-per-${b}`,
        rows: [["Periode", "Nieuw", "Terug", "Totaal"], ...data.points.map((p) => [p.key, p.newGuests, p.returningGuests, p.newGuests + p.returningGuests])],
      }}
    >
      <Bars
        max={maxOf(data.points.map((p) => p.newGuests + p.returningGuests))}
        bars={data.points.map((p) => {
          const total = p.newGuests + p.returningGuests;
          return {
            key: p.key,
            dim: !p.inRange,
            segments: [
              { value: p.returningGuests, className: "bg-amber-500" },
              { value: p.newGuests, className: p.future ? FUTURE : "bg-burgundy" },
            ],
            top: total > 0 ? String(total) : "",
            label: keyLabel(p.key, b),
            title: `${keyTitle(p.key, b)}: ${p.newGuests} nieuw, ${p.returningGuests} terug`,
          };
        })}
      />
      <Legend
        items={[
          { swatch: SWATCH.main, label: "Nieuw" },
          { swatch: SWATCH.second, label: "Terug" },
          { swatch: SWATCH.future, label: "Al geboekt" },
        ]}
      />
    </Panel>
  );
}

/** Tickets bought, by the day they paid. */
function SalesChart({ data }: { data: BoardData }) {
  const b = data.bucket;
  return (
    <Panel
      title="Tickets verkocht"
      aside={
        <>
          op aankoopdatum · <span className="font-semibold text-wine">{data.sales.filter((s) => s.inRange).reduce((n, s) => n + s.seats, 0)} plekken</span>
        </>
      }
      csv={{ filename: `verkocht-per-${b}`, rows: [["Periode", "Plekken", "Omzet (€)"], ...data.sales.map((s) => [s.key, s.seats, s.revenueCents / 100])] }}
    >
      <Bars
        max={maxOf(data.sales.map((s) => s.seats))}
        bars={data.sales.map((s) => ({
          key: s.key,
          dim: !s.inRange,
          segments: [{ value: s.seats, className: "bg-burgundy" }],
          top: s.seats > 0 ? String(s.seats) : "",
          label: keyLabel(s.key, b),
          sub: s.revenueCents > 0 ? euro(s.revenueCents) : "",
          title: `${keyTitle(s.key, b)}: ${s.seats} plekken verkocht, ${euro(s.revenueCents)}`,
        }))}
      />
    </Panel>
  );
}

/** Per month (or quarter) of the Sunday: how many days before it its tickets
 * were bought. Box p25 to p75, line at the median, whiskers to the first and last ticket. */
function LeadTimeChart({ data }: { data: BoardData }) {
  const rows = data.leadTimes;
  const lb = data.leadBucket;
  const axis = Math.max(28, Math.ceil(Math.max(0, ...rows.map((r) => r.max)) / 14) * 14);
  const x = (days: number) => `${(Math.min(days, axis) / axis) * 100}%`;
  const ticks = Array.from({ length: axis / 14 + 1 }, (_, i) => i * 14);
  const med = data.leadMedianRange;
  return (
    <Panel
      title="Hoeveel dagen vooraf geboekt"
      aside={lb === "quarter" ? "per kwartaal van de zondag" : "per maand van de zondag"}
      csv={{ filename: "hoe-vroeg", rows: [["Zondagen in", "Tickets", "Min", "P25", "Mediaan", "P75", "Max"], ...rows.map((r) => [r.key, r.tickets, r.min, r.p25, r.median, r.p75, r.max])] }}
    >
      {rows.length === 0 ? (
        <p className="text-sm text-wine/60">–</p>
      ) : (
        <div className="grid grid-cols-[3rem_1fr_3rem] items-center gap-x-3 gap-y-2 text-[11px]">
          {rows.map((r) => {
            const few = r.tickets < 10;
            return (
              <div
                key={r.key}
                className={`contents ${r.inRange ? "" : "[&>*]:opacity-35"}`}
                title={`${keyTitle(r.key, lb)}: ${r.tickets} tickets, mediaan ${r.median} dagen, helft tussen ${r.p25} en ${r.p75}, ${r.min} tot ${r.max}`}
              >
                <span className="text-wine/70">{keyLabel(r.key, lb)}</span>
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
      {med ? (
        <p className="mt-4 border-t border-border-subtle pt-3 text-sm text-wine/70">
          Helft van de tickets verkocht vanaf <span className="font-semibold text-wine">{med.days} dagen</span> voor de zondag
          <span className="text-wine/45"> · gehouden zondagen in {rangeTitle(data.range)}, {med.tickets} tickets</span>
        </p>
      ) : null}
    </Panel>
  );
}

function FunnelPanel({ data }: { data: BoardData }) {
  const top = data.funnel.posthog?.[0]?.count ?? 0;
  return (
    <Panel title="Van bezoek tot boeking">
      {data.funnel.posthog ? (
        <ol className="space-y-3">
          {data.funnel.posthog.map((step, i, all) => {
            const prevCount = i > 0 ? all[i - 1]!.count : null;
            const kept = prevCount ? step.count / prevCount : null;
            return (
              <li key={step.label}>
                {kept !== null ? (
                  <p className="-mt-1 mb-1.5 flex items-center gap-2 pl-1 text-[11px] tabular-nums text-wine/50">
                    <span aria-hidden>↓</span>
                    <span>{Math.round(kept * 100)}% door</span>
                    <span className={kept < 0.25 ? "font-semibold text-red-700" : "text-wine/45"}>−{Math.round((1 - kept) * 100)}% valt af</span>
                  </p>
                ) : null}
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-wine">{step.label}</span>
                  <span className="tabular-nums text-wine">
                    {step.count.toLocaleString("nl-NL")}
                    {top > 0 && i > 0 ? <span className="ml-2 text-xs text-wine/45">{((step.count / top) * 100).toLocaleString("nl-NL", { maximumFractionDigits: 1 })}% van bezoekers</span> : null}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-wine/10">
                  <div className="h-full rounded-full bg-burgundy" style={{ width: `${top > 0 ? Math.max(1, (step.count / top) * 100) : 0}%` }} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-wine/60">–</p>
      )}
      <p className="mt-4 border-t border-border-subtle pt-3 text-sm text-wine/70">
        Wachtlijst: {data.funnel.waitlistNew} nieuw, {data.funnel.waitlistBooked} geboekt (
        {data.funnel.waitlistNew > 0 ? Math.round((data.funnel.waitlistBooked / data.funnel.waitlistNew) * 100) : 0}%)
      </p>
    </Panel>
  );
}

function EmptyRow({ cols }: { cols: number }) {
  return (
    <tr>
      <td colSpan={cols} className="px-4 py-4 text-wine/55">
        –
      </td>
    </tr>
  );
}

/** A short bar with its number next to it, for a table cell. */
function MiniBar({ share, text, tone }: { share: number | null; text?: string; tone?: "good" }) {
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-wine/10">
        <span className={`block h-full rounded-full ${tone === "good" ? "bg-emerald-600" : "bg-burgundy/70"}`} style={{ width: `${Math.min(100, Math.round((share ?? 0) * 100))}%` }} />
      </span>
      <span className="w-12 text-right">{text ?? pct(share)}</span>
    </span>
  );
}

function CityTable({ data }: { data: BoardData }) {
  const total = data.cities.reduce(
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
  return (
    <Panel
      title="Per stad"
      className="p-0 [&>div:first-child]:px-4 [&>div:first-child]:pt-4"
      csv={{
        filename: "per-stad",
        rows: [["Stad", "Zondagen", "Plekken", "Capaciteit", "Nieuw", "Terug", "Omzet (€)", "Op de lijst"], ...data.cities.map((c) => [c.city, c.sundays, c.seats, c.capacity, c.newFaces, c.returning, c.revenueCents / 100, c.waitlist])],
      }}
    >
      <div className="overflow-x-auto">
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
            {data.cities.length === 0 ? (
              <EmptyRow cols={8} />
            ) : (
              data.cities.map((c) => (
                <tr key={c.city}>
                  <td className="px-4 py-2.5 font-medium text-wine">{c.city}</td>
                  <td className={td}>{c.sundays}</td>
                  <td className={td}>
                    {c.seats}
                    <span className="text-wine/45">/{c.capacity}</span>
                  </td>
                  <td className={td}>
                    <MiniBar share={c.capacity > 0 ? c.seats / c.capacity : null} tone={c.capacity > 0 && c.seats / c.capacity >= 0.9 ? "good" : undefined} />
                  </td>
                  <td className={td}>{c.newFaces}</td>
                  <td className={td}>{c.returning}</td>
                  <td className={td}>
                    <MiniBar share={total.revenueCents > 0 ? c.revenueCents / total.revenueCents : null} text={euro(c.revenueCents)} />
                  </td>
                  <td className={`${td} text-wine/70`}>{c.waitlist}</td>
                </tr>
              ))
            )}
          </tbody>
          {data.cities.length > 1 ? (
            <tfoot>
              <tr className="border-t border-border-subtle font-semibold text-wine">
                <td className="px-4 py-2.5">Totaal</td>
                <td className={td}>{total.sundays}</td>
                <td className={td}>
                  {total.seats}
                  <span className="font-normal text-wine/45">/{total.capacity}</span>
                </td>
                <td className={td}>{pct(total.capacity > 0 ? total.seats / total.capacity : null)}</td>
                <td className={td}>{total.newFaces}</td>
                <td className={td}>{total.returning}</td>
                <td className={td}>{euro(total.revenueCents)}</td>
                <td className={td} />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </Panel>
  );
}

const INTAKE_LABEL: Record<IntakeUnit, string> = { day: "Dag", week: "Week", month: "Maand" };
const intakeTitle = (key: string, u: IntakeUnit) => (u === "day" ? dateShort(`${key}T12:00:00Z`) : u === "week" ? `Week van ${dayShort(key)}` : monthName(key));
const intakeLabel = (key: string, u: IntakeUnit) => (u === "day" ? dayShort(key) : u === "week" ? dayShort(key) : monthShort(key));
const dash = (n: number) => (n > 0 ? String(n) : "–");

type IntakePart = { label: string; color: string; value: (r: IntakeRow) => number };

/** One stacked bar per day, week or month; the first part sits at the bottom. */
function IntakeChart({ title, rows, unit, parts }: { title: string; rows: IntakeRow[]; unit: IntakeUnit; parts: IntakePart[] }) {
  const totals = rows.map((r) => parts.reduce((n, p) => n + p.value(r), 0));
  const max = maxOf(totals);
  const gap = rows.length > 16 ? "gap-0.5" : "gap-1.5";
  return (
    <div className="mt-5 first:mt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold text-wine">{title}</h3>
        <Legend items={parts.map((p) => ({ swatch: `h-2.5 w-2.5 rounded-sm ${p.color}`, label: p.label }))} className="" />
      </div>
      <div className={`mt-2 flex h-32 items-end ${gap}`}>
        {rows.map((r, i) => (
          <div
            key={r.key}
            className="flex min-w-0 flex-1 flex-col-reverse overflow-hidden rounded-t"
            style={{ height: `${(totals[i]! / max) * 100}%`, minHeight: totals[i]! > 0 ? 2 : 0 }}
            title={`${intakeTitle(r.key, unit)}: ${parts.map((p) => `${p.value(r)} ${p.label.toLowerCase()}`).join(", ")}`}
          >
            {parts.map((p) => (p.value(r) > 0 ? <div key={p.label} className={p.color} style={{ height: `${(p.value(r) / totals[i]!) * 100}%` }} /> : null))}
          </div>
        ))}
      </div>
      <div className={`mt-1.5 flex ${gap} text-center text-[11px] text-wine/60`}>
        {rows.map((r, i) => (
          <span key={r.key} className="min-w-0 flex-1 whitespace-nowrap">
            {i % Math.max(1, Math.ceil(rows.length / 12)) === 0 ? intakeLabel(r.key, unit) : " "}
          </span>
        ))}
      </div>
    </div>
  );
}

function IntakePanel({ rows, unit, unitHref }: { rows: IntakeRow[]; unit: IntakeUnit; unitHref: (u: IntakeUnit) => string }) {
  const sum = (f: (r: IntakeRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  const total = { bookings: sum((r) => r.bookings), members: sum((r) => r.memberBookings), seats: sum((r) => r.seats), people: sum((r) => r.newPeople), direct: sum((r) => r.direct), sunday: sum((r) => r.sundayWaitlist) };
  const share = (direct: number, people: number) => (people > 0 ? pct(direct / people) : "–");
  const chart = [...rows].reverse();
  return (
    <Panel
      title="Instroom"
      aside={
        <span className="no-print inline-flex overflow-hidden rounded-full border border-border-subtle bg-cream">
          {INTAKE_UNITS.map((u) => (
            <Link key={u} href={unitHref(u)} className={`px-3 py-1 ${u === unit ? "bg-burgundy text-cream" : "text-wine hover:bg-beige"}`}>
              {INTAKE_LABEL[u]}
            </Link>
          ))}
        </span>
      }
      csv={{
        filename: `instroom-per-${unit}`,
        rows: [["Periode", "Boekingen", "Waarvan leden", "Plekken", "Nieuw op wachtlijst", "Direct geboekt", "Wachtlijst zondag"], ...rows.map((r) => [r.key, r.bookings, r.memberBookings, r.seats, r.newPeople, r.direct, r.sundayWaitlist])],
      }}
    >
      <IntakeChart
        title="Boekingen"
        rows={chart}
        unit={unit}
        parts={[
          { label: "Tickets", color: "bg-burgundy", value: (r) => r.bookings - r.memberBookings },
          { label: "Leden", color: "bg-burgundy/40", value: (r) => r.memberBookings },
        ]}
      />
      <IntakeChart
        title="Nieuwe mensen"
        rows={chart}
        unit={unit}
        parts={[
          { label: "Direct geboekt", color: "bg-emerald-600", value: (r) => r.direct },
          { label: "Alleen wachtlijst", color: "bg-amber-500", value: (r) => r.newPeople - r.direct },
        ]}
      />
      <div className="mt-4 max-h-96 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-cream text-left text-xs text-wine/55">
            <tr>
              <th className={th}>{INTAKE_LABEL[unit]}</th>
              <th className={`${th} text-right`}>Boekingen</th>
              <th className={`${th} text-right`}>Plekken</th>
              <th className={`${th} text-right`}>Nieuw op wachtlijst</th>
              <th className={`${th} text-right`}>Direct geboekt</th>
              <th className={`${th} text-right`}>Direct %</th>
              <th className={`${th} text-right`}>Wachtlijst zondag</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border-subtle font-semibold text-wine">
              <td className="px-4 py-2.5">Totaal</td>
              <td className={td}>{total.bookings}</td>
              <td className={td}>{total.seats}</td>
              <td className={td}>{total.people}</td>
              <td className={td}>{total.direct}</td>
              <td className={td}>{share(total.direct, total.people)}</td>
              <td className={td}>{total.sunday}</td>
            </tr>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-border-subtle/60 text-wine/80">
                <td className="px-4 py-2.5 whitespace-nowrap">{intakeTitle(r.key, unit)}</td>
                <td className={td}>{dash(r.bookings)}</td>
                <td className={td}>{dash(r.seats)}</td>
                <td className={td}>{dash(r.newPeople)}</td>
                <td className={td}>{dash(r.direct)}</td>
                <td className={td}>{share(r.direct, r.newPeople)}</td>
                <td className={td}>{dash(r.sundayWaitlist)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function OverviewTab({ data, cmp, when, intake }: { data: BoardData; cmp: string; when: string; intake: React.ReactNode }) {
  const k = data.kpis;
  const guestsNow = k.guests.value ?? 0;
  const returningNow = k.returning;
  // Only what already happened: a future bar of "al verkocht" would look like a drop.
  const past = data.points.filter((p) => !p.future);
  const spark = (value: (p: (typeof past)[number]) => number, unit: string, money = false): SparkPoint[] =>
    past.map((p) => ({ key: p.key, value: value(p), inRange: p.inRange, title: `${keyTitle(p.key, data.bucket)}: ${money ? euro(value(p)) : `${value(p)} ${unit}`}` }));
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label={`Plekken ${when}`} value={String(k.seats.value ?? 0)} spark={spark((p) => p.seats, "plekken")}>
          {k.projectedSeats !== null ? <p className="text-xs text-wine/70">Verwacht {k.projectedSeats}</p> : null}
          <Delta kpi={k.seats} good="up" format="count" label={cmp} />
        </Stat>
        <Stat label="Nieuwe gezichten" value={String(k.newFaces.value ?? 0)} spark={spark((p) => p.newGuests, "nieuw")}>
          <p className="text-xs text-wine/70">Voor het eerst bij MyTable</p>
          <Delta kpi={k.newFaces} good="up" format="count" label={cmp} />
        </Stat>
        <Stat
          label="Terugkerend"
          value={pct(k.returningShare.value)}
          spark={spark((p) => (p.newGuests + p.returningGuests > 0 ? Math.round((p.returningGuests / (p.newGuests + p.returningGuests)) * 100) : 0), "% terug")}
        >
          <p className="text-xs text-wine/70">
            {returningNow} van {guestsNow} gasten
          </p>
          <Delta kpi={k.returningShare} good="up" format="pct" label={cmp} />
        </Stat>
        <Stat label={`Omzet ${when}`} value={euro(k.revenueCents.value)} spark={spark((p) => p.revenueCents, "", true)}>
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
          <Delta kpi={k.revenueCents} good="up" format="money" label={cmp} />
        </Stat>
        <Stat label="Vulgraad" value={pct(k.fillRate.value)}>
          <p className="text-xs text-wine/70">Zondagen die al geweest zijn</p>
          <Delta kpi={k.fillRate} good="up" format="pct" label={cmp} />
        </Stat>
      </div>
      {intake}
      <CityTable data={data} />
    </div>
  );
}

function SalesTab({ data }: { data: BoardData }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <RevenueChart data={data} />
        <SalesChart data={data} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <LeadTimeChart data={data} />
        <FunnelPanel data={data} />
      </div>
    </div>
  );
}

/** A cohort cell: the more come back, the darker. Still running: dashed and lighter. */
function HeatCell({ rate, running }: { rate: number; running?: boolean }) {
  // 50% back is as dark as it gets; most months sit well below that.
  const strength = Math.min(1, rate / 0.5);
  return (
    <span
      className={`flex items-center justify-end rounded-md px-2.5 py-1.5 ${strength > 0.55 ? "text-cream" : "text-wine"} ${running ? "border border-dashed border-burgundy/40" : ""}`}
      style={{ backgroundColor: `rgb(90 15 27 / ${(running ? 0.08 : 0.06) + strength * (running ? 0.4 : 0.85)})` }}
      title={running ? "Loopt nog: nog niet iedereen is zo lang geleden geweest" : undefined}
    >
      {Math.round(rate * 100)}%{running ? <span className="ml-1 text-[10px] opacity-60">loopt</span> : null}
    </span>
  );
}

const WIN_BACK_SHOWN = 8;

function WinBackRows({ rows }: { rows: BoardData["retention"]["winBack"] }) {
  return (
    <ul className="divide-y divide-border-subtle border-t border-border-subtle text-sm">
      {rows.map((g) => (
        <li key={g.email} className="grid grid-cols-[minmax(0,1fr)_7rem_8rem_8rem] items-center gap-3 px-4 py-2">
          <span className="min-w-0 truncate text-wine">
            {g.name || "–"} <span className="text-wine/45">{g.email}</span>
          </span>
          <span className="text-wine/80">{g.city}</span>
          <span className="tabular-nums text-wine/60">was {dateShort(g.lastAt)}</span>
          <span className="tabular-nums text-burgundy">open {dateShort(g.nextAt)}</span>
        </li>
      ))}
    </ul>
  );
}

function GuestsTab({ data, when, growth }: { data: BoardData; when: string; growth: Growth | null }) {
  const k = data.kpis;
  const r = data.retention;
  const newest = [...data.cohorts].reverse();
  return (
    <div className="space-y-10">
      {growth ? <GrowthChart growth={growth} /> : null}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <GuestsChart data={data} />
        <div className="grid gap-3">
          <Stat label="Boekt binnen 60 dagen opnieuw" value={pct(k.comeBack.rate)}>
            <p className="text-xs text-wine/70">
              {k.comeBack.back} van {k.comeBack.base} gasten
            </p>
            {k.comeBack.open > 0 ? <p className="text-xs text-wine/55">{k.comeBack.open} nog binnen hun 60 dagen</p> : null}
          </Stat>
          <Panel title="Opnieuw geboekt, per stad" aside="na hun eerste zondag">
            <RateRows rows={r.cities.map((c) => ({ label: c.city, rate: c.guests > 0 ? c.back / c.guests : null, detail: `${c.back}/${c.guests}` }))} />
          </Panel>
        </div>
      </div>

      <Section title="Komen ze terug?" aside={<span className="text-xs text-wine/55">alle gasten sinds de eerste zondag</span>}>
        <Panel
          title="Opnieuw geboekt, per startmaand" aside="maand van hun eerste zondag"
          className="p-0 [&>div:first-child]:px-4 [&>div:first-child]:pt-4"
          csv={{ filename: "terugkomst", rows: [["Eerste zondag", "Gasten", "30 dagen", "60 dagen", "90 dagen", "Ooit"], ...data.cohorts.map((c) => [c.month, c.guests, c.back30, c.back60, c.back90, c.backEver])] }}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className={headRow}>
                  <th className={th}>Startmaand</th>
                  <th className={`${th} text-right`}>Gasten</th>
                  <th className={`${th} text-right`}>Binnen 30 dagen</th>
                  <th className={`${th} text-right`}>60 dagen</th>
                  <th className={`${th} text-right`}>90 dagen</th>
                  <th className={`${th} text-right`}>Tot nu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {newest.length === 0 ? (
                  <EmptyRow cols={6} />
                ) : (
                  newest.map((c) => (
                    <tr key={c.month}>
                      <td className="px-4 py-2.5 capitalize text-wine">{monthName(c.month)}</td>
                      <td className={td}>{c.guests}</td>
                      {([
                        [c.back30, 30],
                        [c.back60, 60],
                        [c.back90, 90],
                      ] as const).map(([n, days]) => (
                        <td key={days} className="px-1.5 py-1.5 text-right tabular-nums">
                          <HeatCell rate={n / Math.max(1, c.guests)} running={c.matured < days} />
                        </td>
                      ))}
                      <td className="px-1.5 py-1.5 pr-4 text-right tabular-nums">
                        <HeatCell rate={c.backEver / Math.max(1, c.guests)} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        {r.winBack.length > 0 ? (
          <Panel
            title={`Nog niet terug · ${r.winBackTotal}`}
            aside="er is een zondag met plek in hun stad"
            className="no-print p-0 [&>div:first-child]:px-4 [&>div:first-child]:pt-4"
            csv={{ filename: "nog-niet-terug", rows: [["Naam", "E-mail", "Stad", "Was er op", "Open zondag"], ...r.winBack.map((g) => [g.name, g.email, g.city, g.lastAt.slice(0, 10), g.nextAt.slice(0, 10)])] }}
          >
            <WinBackRows rows={r.winBack.slice(0, WIN_BACK_SHOWN)} />
            {r.winBack.length > WIN_BACK_SHOWN ? (
              <details className="group border-t border-border-subtle">
                <summary className="cursor-pointer list-none px-4 py-2.5 text-sm text-burgundy hover:underline [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Toon nog {r.winBack.length - WIN_BACK_SHOWN}</span>
                  <span className="hidden group-open:inline">Minder</span>
                </summary>
                <WinBackRows rows={r.winBack.slice(WIN_BACK_SHOWN)} />
              </details>
            ) : null}
          </Panel>
        ) : null}
      </Section>

      <Section
        title="Wie is onze gast?"
        aside={
          <span className="text-xs text-wine/55">
            {data.guests.people} gasten die boekten in {rangeTitle(data.range)}
          </span>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ShareBar title="Geslacht" shares={data.guests.gender} />
          <ShareBar title="Leeftijd" shares={data.guests.age} />
          <ShareBar title="Komt" shares={data.guests.company} />
          <ShareBar title="Nieuw of terug" shares={data.guests.newVsReturning} />
          <ShareBar title="Waarom ze komen" shares={data.guests.why} />
          <ShareBar title="Hoe ze ons vonden" shares={data.guests.heardFrom} />
          <ShareBar title="Taal aan tafel" shares={data.guests.language} />
          <ShareBar title="Tafel" shares={data.guests.tableType} />
          <ShareBar title="Wijn" shares={data.guests.wine} />
          <ShareBar title="Aan tafel" shares={data.guests.conversation} />
          <ShareBar title="Dieetwensen" shares={data.guests.dietary} />
        </div>
      </Section>

      <Section title="Club members">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Stat label="Betalend" value={String(data.members.paying)} />
          <Stat label="Gratis" value={String(data.members.complimentary)} />
          <Stat label={`Nieuw ${when}`} value={String(k.members.new)} />
          <Stat label={`Opgezegd ${when}`} value={String(k.members.churned)} tone={k.members.churned > 0 ? "bad" : undefined} />
          <Stat label="MRR" value={euro(k.mrrCents.value)}>
            <Delta kpi={k.mrrCents} good="up" format="money" label="vs begin periode" />
          </Stat>
        </div>
      </Section>
    </div>
  );
}

function MarketingTab({ data, cmp, when, waitlistHref }: { data: BoardData; cmp: string; when: string; waitlistHref: string }) {
  const k = data.kpis;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label={`Plekken geboekt ${when}`} value={String(data.booked.seats.value ?? 0)}>
          <p className="text-xs text-wine/70">{euro(data.booked.revenueCents.value)}</p>
          <Delta kpi={data.booked.seats} good="up" format="count" label={cmp} />
        </Stat>
        <Stat label="ROAS" value={k.roas.value === null ? "–" : `${k.roas.value.toFixed(2).replace(".", ",")}×`} tone={k.roas.value !== null && k.roas.value < 1 ? "bad" : undefined}>
          <p className="text-xs text-wine/70">
            {euro(data.booked.revenueCents.value)} omzet op {euro(data.booked.spendCents)} ads
          </p>
          <Delta kpi={k.roas} good="up" format="x" label={cmp} />
        </Stat>
        <Stat
          label="Advertentiekosten per plek"
          value={euro(data.booked.costPerSeatCents, 2)}
          tone={data.booked.costPerSeatCents !== null && data.booked.costPerSeatCents > data.unit.avgPriceCents ? "bad" : undefined}
        >
          <CostBar cost={data.booked.costPerSeatCents} price={data.unit.avgPriceCents} />
          {data.unit.contributionCents !== null ? <p className="text-xs text-wine/55">Over per plek {euro(data.unit.contributionCents, 2)}</p> : null}
        </Stat>
        <Stat label="Waarde per gast" value={euro(data.unit.ltvCents, 2)}>
          <p className="text-xs text-wine/70">
            Kosten per nieuwe gast {euro(data.unit.cacCents, 2)} · {data.unit.ticketsPerGuest.toFixed(2)} plekken per gast
          </p>
        </Stat>
        <Stat label="Wachtlijst" value={k.waitlistTotal.toLocaleString("nl-NL")}>
          <p className="text-xs text-wine/70">+{k.waitlistNew.value ?? 0} {when}</p>
          <Delta kpi={k.waitlistNew} good="up" format="count" label={cmp} />
          <Link href={waitlistHref} className="no-print text-xs text-burgundy hover:underline">
            Details →
          </Link>
        </Stat>
      </div>

      <BookedAdsChart
        days={data.series.points}
        initial={data.series.bucket}
        stale={data.adSpendStale && data.adSpendThrough ? `Advertentiekosten t/m ${dayShort(data.adSpendThrough)}` : null}
      />

      <Panel
        title="Per kanaal"
        className="p-0 [&>div:first-child]:px-4 [&>div:first-child]:pt-4"
        csv={{ filename: "per-kanaal", rows: [["Kanaal", "Campagne of mail", "Boekingen", "Plekken", "Omzet (€)", "Uitgegeven (€)"], ...data.channels.map((c) => [c.group, c.name, c.bookings, c.seats, c.revenueCents / 100, c.spendCents === null ? null : c.spendCents / 100])] }}
      >
        <ChannelTable rows={data.channels} avgPriceCents={data.unit.avgPriceCents} />
      </Panel>
    </div>
  );
}

function FillBar({ sold, capacity, urgent }: { sold: number; capacity: number; urgent?: boolean }) {
  const fill = capacity > 0 ? sold / capacity : 0;
  return (
    <span className="flex items-center gap-3">
      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-wine/10">
        <span className={`block h-full rounded-full ${urgent ? "bg-red-700" : "bg-burgundy"}`} style={{ width: `${Math.min(100, fill * 100)}%` }} />
      </span>
      <span className={`tabular-nums ${urgent ? "font-semibold text-red-700" : "text-wine"}`}>
        {sold}/{capacity}
      </span>
    </span>
  );
}

function SundaysTab({ data, cmp, eventHref }: { data: BoardData; cmp: string; eventHref: (id: string) => string }) {
  const k = data.kpis;
  return (
    <div className="space-y-10">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Vulgraad" value={pct(k.fillRate.value)}>
          <Delta kpi={k.fillRate} good="up" format="pct" label={cmp} />
        </Stat>
        <Stat label="Niet gekomen" value={pct(k.noShowRate.value)}>
          <Delta kpi={k.noShowRate} good="down" format="pct" label={cmp} />
        </Stat>
        <Stat label="Vragen ingevuld" value={pct(k.answeredRate.value)}>
          <Delta kpi={k.answeredRate} good="up" format="pct" label={cmp} />
        </Stat>
      </div>

      <Section title="Komende zondagen" aside={<PaceLegend />}>
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className={headRow}>
                <th className={th}>Zondag</th>
                <th className={th}>Stad</th>
                <th className={`${th} w-1/3`}>Verkocht</th>
                <th className={`${th} text-right`}>Open</th>
                <th className={`${th} text-right`}>Dagen</th>
                <th className={`${th} text-right`}>Nodig per dag</th>
                <th className={`${th} text-right`}>Tempo</th>
              </tr>
            </thead>
            <tbody>
              {data.upcoming.length === 0 ? (
                <EmptyRow cols={7} />
              ) : (
                data.upcoming.map((u, i) => {
                  const { open, needed, pace, risk } = sundayPace(u);
                  const month = u.date.slice(0, 7);
                  const newMonth = i === 0 || data.upcoming[i - 1]!.date.slice(0, 7) !== month;
                  return (
                    <Fragment key={u.id}>
                      {newMonth ? (
                        <tr className="bg-wine/[0.03]">
                          <td colSpan={7} className="px-4 py-1.5 text-xs font-medium capitalize text-wine/55">
                            {monthName(month)}
                          </td>
                        </tr>
                      ) : null}
                      <tr className="border-t border-border-subtle">
                        <td className="px-4 py-2.5">
                          <Link href={eventHref(u.id)} className="text-burgundy hover:underline">
                            {dateShort(u.date)}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-wine">{u.city}</td>
                        <td className="px-4 py-2.5">
                          <FillBar sold={u.sold} capacity={u.capacity} urgent={risk === "behind"} />
                        </td>
                        <td className={td}>{open}</td>
                        <td className={td}>{u.daysLeft}</td>
                        <td className={td}>{open === 0 ? "vol" : decimal(needed)}</td>
                        <td className={td}>
                          <span className="inline-flex items-center justify-end gap-1.5" title={`${u.recent} plekken in de laatste 14 dagen`}>
                            <span className={`h-2 w-2 rounded-full ${PACE[risk].dot}`} />
                            <span className={PACE[risk].text}>{open === 0 ? PACE[risk].label : `${decimal(pace)}/dag`}</span>
                          </span>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={`Geweest · ${rangeTitle(data.range)}`}>
        <Panel
          title={`${data.held.length} zondagen`}
          aside={
            data.held.length ? (
              <>
                <span className="font-semibold text-wine">{euro(data.held.reduce((n, h) => n + h.revenueCents, 0))}</span> omzet
              </>
            ) : null
          }
          className="p-0 [&>div:first-child]:px-4 [&>div:first-child]:pt-4"
          csv={{
            filename: "zondagen-geweest",
            rows: [
              ["Datum", "Stad", "Bar", "Verkocht", "Capaciteit", "Omzet (€)", "NPS", "Bar (sterren)", "Besteed gem. (€)", "Niet gekomen"],
              ...data.held.map((h) => [h.date.slice(0, 10), h.city, h.venue, h.sold, h.capacity, h.revenueCents / 100, heldNps(h), h.stars === null ? null : Math.round(h.stars * 10) / 10, h.spendAvg === null ? null : Math.round(h.spendAvg), h.noShows]),
            ],
          }}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className={headRow}>
                  <th className={th}>Zondag</th>
                  <th className={th}>Stad</th>
                  <th className={th}>Bar</th>
                  <th className={`${th} w-[22%]`}>Vol</th>
                  <th className={`${th} text-right`}>Omzet</th>
                  <th className={`${th} text-right`}>NPS</th>
                  <th className={`${th} text-right`}>Bar</th>
                  <th className={`${th} text-right`}>Besteed</th>
                  <th className={`${th} text-right`}>Niet gekomen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {data.held.length === 0 ? (
                  <EmptyRow cols={9} />
                ) : (
                  data.held.map((h) => {
                    const nps = heldNps(h);
                    return (
                      <tr key={h.id}>
                        <td className="px-4 py-2.5">
                          <Link href={eventHref(h.id)} className="text-burgundy hover:underline">
                            {dateShort(h.date)}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-wine">{h.city}</td>
                        <td className="max-w-[12rem] truncate px-4 py-2.5 text-wine/75" title={h.venue ?? undefined}>
                          {h.venue ?? "–"}
                        </td>
                        <td className="px-4 py-2.5">
                          <FillBar sold={h.sold} capacity={h.capacity} />
                        </td>
                        <td className={td}>{euro(h.revenueCents)}</td>
                        <td className={`${td} ${toneClass(npsTone(nps))}`} title={h.answered ? `${h.answered} antwoorden` : undefined}>
                          {nps === null ? "–" : nps > 0 ? `+${nps}` : nps}
                        </td>
                        <td className={`${td} ${toneClass(starsTone(h.stars))}`}>{h.stars === null ? "–" : `${decimal(h.stars)} ★`}</td>
                        <td className={`${td} text-wine/80`}>{h.spendAvg === null ? "–" : `~${euro(Math.round(h.spendAvg) * 100)}`}</td>
                        <td className={`${td} ${h.noShows > 0 ? "font-semibold text-amber-800" : "text-wine/40"}`}>{h.noShows}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      </Section>
    </div>
  );
}

const PACE = PACE_STYLE;

function PaceLegend() {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-wine/55">
      {(["ok", "tight", "behind"] as const).map((r) => (
        <span key={r} className="flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${PACE[r].dot}`} />
          {PACE[r].label}
        </span>
      ))}
      <span className="text-wine/40">tempo = plekken per dag, laatste 14 dagen</span>
    </span>
  );
}

const decimal = (n: number) => n.toFixed(1).replace(".", ",");
const heldNps = (h: BoardData["held"][number]) => (h.answered > 0 ? Math.round(((h.promoters - h.detractors) / h.answered) * 100) : null);
type Tone = "good" | "bad" | null;
const npsTone = (n: number | null): Tone => (n === null ? null : n >= 30 ? "good" : n < 0 ? "bad" : null);
const starsTone = (n: number | null): Tone => (n === null ? null : n >= 4.5 ? "good" : n < 4 ? "bad" : null);
const toneClass = (t: Tone) => (t === "good" ? "font-semibold text-emerald-700" : t === "bad" ? "font-semibold text-red-700" : "");

export type BoardHrefs = {
  tab: (tab: Tab) => string;
  range: (r: Range) => string;
  bucket: (b: Bucket) => string;
  city: (city: string | null) => string;
};

const pill = (on: boolean) =>
  `rounded-full px-3 py-1.5 text-sm ${on ? "bg-burgundy text-cream" : "border border-border-subtle bg-cream text-wine hover:border-burgundy/30"}`;

export function BoardView({
  tab,
  range,
  bucket,
  now,
  data,
  feedback,
  stad,
  hrefs,
  eventHref,
  waitlistHref,
  growth = null,
  venueMap = null,
  prospectMap = null,
  intake = null,
  intakeUnit = "day",
  intakeHref,
}: {
  tab: Tab;
  range: Range;
  bucket: Bucket;
  /** The current month (YYYY-MM). */
  now: string;
  data: BoardData | null;
  feedback: FeedbackOverview | null;
  stad: string | null;
  hrefs: BoardHrefs;
  eventHref: (id: string) => string;
  waitlistHref: string;
  /** All-time growth, for the Gasten tab. */
  growth?: Growth | null;
  /** Every bar with a past Sunday, for the Kaart tab. */
  venueMap?: VenueMapRow[] | null;
  /** Outreach bars that could host a Sunday, for the Kaart tab. */
  prospectMap?: ProspectMapRow[] | null;
  /** Bookings and waitlist sign-ups per day, week or month, for the Overzicht tab. */
  intake?: IntakeRow[] | null;
  intakeUnit?: IntakeUnit;
  intakeHref?: (u: IntakeUnit) => string;
}) {
  const presets: { label: string; r: Range }[] = [
    { label: "Deze maand", r: { from: now, to: now } },
    { label: "Vorige maand", r: { from: shiftMonth(now, -1), to: shiftMonth(now, -1) } },
    { label: "3 mnd", r: { from: shiftMonth(now, -2), to: now } },
    { label: "6 mnd", r: { from: shiftMonth(now, -5), to: now } },
    { label: "Dit jaar", r: { from: `${now.slice(0, 4)}-01`, to: now } },
    { label: "Alles", r: { from: FIRST_MONTH, to: now } },
  ];
  const span = monthsIn(range);
  const cmp = span === 1 ? "vs vorige maand" : `vs ${span} mnd ervoor`;
  const when = span === 1 ? monthName(range.from, false) : "in periode";
  const charts = tab === "verkoop" || tab === "gasten";

  return (
    <div className="space-y-8 print:space-y-6">
      <style>{`@media print {
        aside, header.fixed, .no-print { display: none !important; }
        .lg\\:pl-60 { padding-left: 0 !important; }
        main { padding-top: 0 !important; max-width: none !important; }
        body { background: #fff !important; }
      }`}</style>

      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-wine/45">Cijfers</p>
            <h1 className="mt-1 font-serif text-4xl first-letter:uppercase text-burgundy">{tab === "kaart" ? "Onze zaken" : rangeTitle(range)}</h1>
          </div>
          <div className="no-print">
            <SnapshotButton />
          </div>
        </div>

        {tab !== "kaart" ? (
        <div className="no-print flex flex-wrap items-center gap-2">
          {presets.map((p) => (
            <Link key={p.label} href={hrefs.range(p.r)} className={pill(p.r.from === range.from && p.r.to === range.to)}>
              {p.label}
            </Link>
          ))}
          <form method="get" className="flex flex-wrap items-center gap-1.5 text-sm">
            <input type="hidden" name="tab" value={tab} />
            {bucket !== "month" ? <input type="hidden" name="per" value={bucket} /> : null}
            {stad ? <input type="hidden" name="stad" value={stad} /> : null}
            <input
              type="month"
              name="van"
              defaultValue={range.from}
              min={FIRST_MONTH}
              className="rounded-full border border-border-subtle bg-cream px-3 py-1 text-wine"
              aria-label="Van"
            />
            <span className="text-wine/50">t/m</span>
            <input
              type="month"
              name="tot"
              defaultValue={range.to}
              min={FIRST_MONTH}
              className="rounded-full border border-border-subtle bg-cream px-3 py-1 text-wine"
              aria-label="Tot en met"
            />
            <button type="submit" className="rounded-full border border-burgundy/30 bg-cream px-3 py-1.5 text-burgundy hover:bg-beige">
              Toon
            </button>
          </form>
          {charts ? (
            <div className="ml-auto flex overflow-hidden rounded-full border border-border-subtle bg-cream text-sm">
              {BUCKETS.map((b) => (
                <Link key={b} href={hrefs.bucket(b)} className={`px-3 py-1.5 ${b === bucket ? "bg-burgundy text-cream" : "text-wine hover:bg-beige"}`}>
                  {BUCKET_LABEL[b]}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
        ) : null}

        <nav className="no-print flex gap-1 overflow-x-auto border-b border-border-subtle">
          {TABS.map((t) => (
            <Link
              key={t.id}
              href={hrefs.tab(t.id)}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm ${
                t.id === tab ? "border-burgundy font-semibold text-burgundy" : "border-transparent text-wine/65 hover:text-wine"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </header>

      {tab === "feedback" ? (
        feedback ? (
          <FeedbackTab data={feedback} stad={stad} cityHref={hrefs.city} />
        ) : (
          <p className="text-sm text-wine/60">–</p>
        )
      ) : tab === "kaart" ? (
        venueMap ? <VenueGrowthMap venues={venueMap} prospects={prospectMap ?? []} now={now} /> : <p className="text-sm text-wine/60">–</p>
      ) : !data ? (
        <p className="text-sm text-wine/60">–</p>
      ) : tab === "verkoop" ? (
        <SalesTab data={data} />
      ) : tab === "gasten" ? (
        <GuestsTab data={data} when={when} growth={growth} />
      ) : tab === "marketing" ? (
        <MarketingTab data={data} cmp={cmp} when={when} waitlistHref={waitlistHref} />
      ) : tab === "zondagen" ? (
        <SundaysTab data={data} cmp={cmp} eventHref={eventHref} />
      ) : (
        <OverviewTab data={data} cmp={cmp} when={when} intake={intake && intakeHref ? <IntakePanel rows={intake} unit={intakeUnit} unitHref={intakeHref} /> : null} />
      )}
    </div>
  );
}
