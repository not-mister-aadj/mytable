"use client";

import { useState } from "react";
import type { DayPoint } from "@/lib/admin/board-data";
import { CsvButton } from "./CsvButton";

type Step = "day" | "week" | "month";
const STEPS: { id: Step; label: string }[] = [
  { id: "day", label: "Dag" },
  { id: "week", label: "Week" },
  { id: "month", label: "Maand" },
];
const TITLE: Record<Step, string> = { day: "per dag", week: "per week", month: "per maand" };
/** How far back each step reaches at least, so a short range isn't a few lonely bars. */
const MIN_BARS: Record<Step, number> = { day: 30, week: 12, month: 12 };
/** More than this and the bars get too thin to read: the latest ones. */
const MAX_BARS: Record<Step, number> = { day: 62, week: 53, month: 24 };
/** At most this many bars carry a value; the rest only on hover. */
const MAX_LABELS = 16;

type Bar = { key: string; inRange: boolean; seats: number; revenueCents: number; spendCents: number | null };

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const mondayOf = (iso: string) => {
  const dow = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return addDays(iso, -((dow + 6) % 7));
};
const keyOf = (day: string, step: Step) => (step === "day" ? day : step === "week" ? mondayOf(day) : `${day.slice(0, 7)}-01`);

function group(days: DayPoint[], step: Step): Bar[] {
  const bars: Bar[] = [];
  for (const d of days) {
    const key = keyOf(d.day, step);
    let bar = bars[bars.length - 1];
    if (!bar || bar.key !== key) {
      // Ads count as known when the first day of the bar is.
      bar = { key, inRange: false, seats: 0, revenueCents: 0, spendCents: d.spendCents === null ? null : 0 };
      bars.push(bar);
    }
    bar.inRange ||= d.inRange;
    bar.seats += d.seats;
    bar.revenueCents += d.revenueCents;
    if (bar.spendCents !== null) bar.spendCents += d.spendCents ?? 0;
  }
  // Every bar in the range, and the ones before it until there are enough.
  const firstIn = bars.findIndex((b) => b.inRange);
  const from = Math.max(0, Math.min(firstIn < 0 ? bars.length : firstIn, bars.length - MIN_BARS[step]));
  const lastIn = bars.findLastIndex((b) => b.inRange);
  // A partial first bucket (the data starts mid-week or mid-month) would undercount.
  const startsMid = days.length > 0 && keyOf(days[0].day, step) !== days[0].day && from === 0;
  const shown = bars.slice(startsMid ? 1 : from, lastIn < 0 ? bars.length : lastIn + 1).slice(-MAX_BARS[step]);
  // Nothing yet at the start (before the first booking or ad): left out.
  const firstData = shown.findIndex((b) => b.seats > 0 || (b.spendCents ?? 0) > 0);
  return firstData > 0 ? shown.slice(firstData) : shown;
}

const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("nl-NL", { ...opts, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`)).replace(".", "");
const axisLabel = (key: string, step: Step) =>
  step === "month" ? fmt(key, { month: "short", ...(key.slice(5, 7) === "01" ? { year: "2-digit" } : {}) }) : fmt(key, { day: "numeric", month: "short" });
const fullLabel = (key: string, step: Step) =>
  step === "month" ? fmt(key, { month: "long", year: "numeric" }) : step === "week" ? `Week van ${fmt(key, { day: "numeric", month: "short" })}` : fmt(key, { weekday: "short", day: "numeric", month: "short" });
const euro = (cents: number) => `€${Math.round(cents / 100).toLocaleString("nl-NL")}`;

export function BookedAdsChart({ days, initial, stale }: { days: DayPoint[]; initial: "day" | "week"; stale: React.ReactNode }) {
  const [step, setStep] = useState<Step>(initial);
  const bars = group(days, step);
  // One euro scale for both: the seats bar is what they paid, so a taller dark bar means more came in than the ads cost.
  const maxCents = Math.max(1, ...bars.map((b) => Math.max(b.revenueCents, b.spendCents ?? 0)));
  const axisEvery = Math.max(1, Math.ceil(bars.length / 8));
  const thin = bars.length > 40;
  const every = Math.max(1, Math.ceil(bars.length / (thin ? 12 : MAX_LABELS)));
  const front = thin ? "mx-[12%]" : "mx-[18%] shadow-[0_0_0_1.5px_rgba(255,255,255,0.9)]";
  const peakSeats = bars.reduce((m, b, i) => (b.seats > (bars[m]?.seats ?? -1) ? i : m), 0);
  // Count from the end, so the latest bar always has its value.
  const labelled = (i: number) => (bars.length - 1 - i) % every === 0 || i === peakSeats;
  const period = days.filter((d) => d.inRange);
  const seatsTotal = period.reduce((n, d) => n + d.seats, 0);
  const spendTotal = period.reduce((n, d) => n + (d.spendCents ?? 0), 0);

  return (
    <div className="min-w-0 break-inside-avoid rounded-xl border border-border-subtle bg-beige/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-wine">Geboekt en advertenties, {TITLE[step]}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-wine/60">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-burgundy" />
              Plekken <span className="font-semibold tabular-nums text-wine">{seatsTotal}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
              Advertenties <span className="font-semibold tabular-nums text-wine">{euro(spendTotal)}</span>
            </span>
            {stale ? <span className="font-semibold text-red-700">{stale}</span> : null}
          </p>
        </div>
        <span className="flex items-center gap-3">
          <span className="no-print inline-flex rounded-full border border-border-subtle bg-white p-0.5 text-xs">
            {STEPS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`rounded-full px-3 py-1 transition ${step === s.id ? "bg-burgundy text-cream" : "text-wine/70 hover:text-wine"}`}
              >
                {s.label}
              </button>
            ))}
          </span>
          <CsvButton
            filename={`geboekt-advertenties-per-${step === "day" ? "dag" : step === "week" ? "week" : "maand"}`}
            rows={[[step === "day" ? "Dag" : step === "week" ? "Week van" : "Maand", "Plekken", "Omzet plekken (€)", "Advertenties (€)"], ...bars.map((b) => [b.key, b.seats, b.revenueCents / 100, b.spendCents === null ? null : b.spendCents / 100])]}
          />
        </span>
      </div>

      {bars.length === 0 ? (
        <p className="mt-3 text-sm text-wine/60">–</p>
      ) : (
        <>
          <div className={`mt-4 flex h-52 items-end ${thin ? "gap-px" : "gap-1"}`}>
            {bars.map((b, i) => {
              const seatsH = (b.revenueCents / maxCents) * 100;
              const spendH = ((b.spendCents ?? 0) / maxCents) * 100;
              const tall = Math.max(seatsH, spendH);
              const seatsBehind = seatsH >= spendH;
              const seatsBar = b.seats > 0 && (
                <div
                  key="s"
                  className={`absolute inset-x-0 bottom-0 rounded-t-[3px] bg-burgundy ${seatsBehind ? "" : front}`}
                  style={{ height: `${tall > 0 ? (seatsH / tall) * 100 : 0}%`, minHeight: b.seats > 0 ? 2 : 0 }}
                />
              );
              const spendBar = (b.spendCents ?? 0) > 0 && (
                <div
                  key="a"
                  className={`absolute inset-x-0 bottom-0 rounded-t-[3px] bg-amber-500 ${seatsBehind ? front : ""}`}
                  style={{ height: `${tall > 0 ? (spendH / tall) * 100 : 0}%`, minHeight: (b.spendCents ?? 0) > 0 ? 2 : 0 }}
                />
              );
              return (
                <div
                  key={b.key}
                  className={`group flex h-full min-w-0 flex-1 flex-col justify-end ${b.inRange ? "" : "opacity-35"} ${b.spendCents === null ? "rounded-t-[3px] bg-wine/[0.04]" : ""}`}
                  title={`${fullLabel(b.key, step)}: ${b.seats} plekken (${euro(b.revenueCents)}) · ${b.spendCents === null ? "advertenties niet ingelezen" : `${euro(b.spendCents)} advertenties`}`}
                >
                  <div className={`relative z-10 mb-1 flex justify-center whitespace-nowrap text-[10px] leading-tight tabular-nums ${labelled(i) ? "" : "invisible group-hover:visible"}`}>
                    <div className="rounded bg-beige/90 px-0.5 text-center">
                      <div className="font-semibold text-burgundy">{b.seats}</div>
                      <div className="text-amber-700">{b.spendCents === null ? "–" : euro(b.spendCents)}</div>
                    </div>
                  </div>
                  <div className="relative" style={{ height: `${tall * 0.78}%` }}>
                    {seatsBehind ? [seatsBar, spendBar] : [spendBar, seatsBar]}
                  </div>
                </div>
              );
            })}
          </div>
          <div className={`mt-1.5 flex ${thin ? "gap-px" : "gap-1"} border-t border-border-subtle pt-1.5 text-[11px] text-wine/50`}>
            {bars.map((b, i) => (
              <span key={b.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">
                {i % axisEvery === 0 ? axisLabel(b.key, step) : ""}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
