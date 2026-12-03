"use client";

import { useMemo, useState } from "react";
import { CHURN_AHEAD, CHURN_DAYS, type Growth } from "@/lib/admin/growth-types";
import { CsvButton } from "./CsvButton";

type Span = "90" | "all";
const SPANS: { id: Span; label: string }[] = [
  { id: "90", label: "3 mnd" },
  { id: "all", label: "Alles" },
];
/** Days drawn ahead at the pace of the last four weeks (churn: as already certain). */
const AHEAD = CHURN_AHEAD;
const PACE_DAYS = 28;
/** A day with this many new accounts at once is a conversion, not growth. */
const BULK = 100;

const LINES = [
  { key: "accounts", label: "Accounts", stroke: "#6b1d2a", dot: "bg-burgundy" },
  { key: "paid", label: "Betalend", stroke: "#059669", dot: "bg-emerald-600" },
  { key: "back", label: "Kwam terug", stroke: "#d97706", dot: "bg-amber-600" },
  { key: "churned", label: "Afgehaakt", stroke: "#9f9a98", dot: "bg-stone-400" },
] as const;
type LineKey = (typeof LINES)[number]["key"];
type Row = { day: string; future: boolean } & Record<LineKey, number> & { newAccounts: number; newPaid: number; newBack: number; newChurned: number };

const W = 1000;
const H = 260;
const PAD = { top: 16, right: 12, bottom: 4, left: 0 };

const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("nl-NL", { ...opts, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`)).replace(".", "");
const pct = (n: number) => `${Math.round(n * 100)}%`;

function cumulative(days: Growth["days"]): Row[] {
  const rows: Row[] = [];
  for (const d of days) {
    const prev = rows[rows.length - 1];
    rows.push({
      day: d.day,
      future: false,
      accounts: (prev?.accounts ?? 0) + d.accounts,
      paid: (prev?.paid ?? 0) + d.firstPaid,
      back: (prev?.back ?? 0) + d.secondPaid,
      churned: (prev?.churned ?? 0) + d.churned,
      newAccounts: d.accounts,
      newPaid: d.firstPaid,
      newBack: d.secondPaid,
      newChurned: d.churned,
    });
  }
  return rows;
}

function niceStep(max: number) {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

export function GrowthChart({ growth }: { growth: Growth }) {
  const { days, churnAhead } = growth;
  const [span, setSpan] = useState<Span>("90");
  const [hover, setHover] = useState<number | null>(null);

  const all = useMemo(() => cumulative(days), [days]);

  const last = all[all.length - 1];
  const today = last?.day ?? "";

  // Pace: new per day over the last four weeks, leaving out a bulk conversion day.
  const pace = useMemo(() => {
    const recent = all.slice(-PACE_DAYS);
    const per = (f: (r: Row) => number) => recent.reduce((n, r) => n + f(r), 0) / Math.max(1, recent.length);
    return {
      accounts: per((r) => (r.newAccounts >= BULK ? 0 : r.newAccounts)),
      paid: per((r) => r.newPaid),
      back: per((r) => r.newBack),
    };
  }, [all]);

  const shown = useMemo(() => {
    if (!last) return [];
    const past = span === "90" ? all.filter((r) => r.day > addDays(today, -90)) : all;
    const ahead: Row[] = Array.from({ length: AHEAD }, (_, i) => {
      const churned = last.churned + churnAhead.slice(0, i + 1).reduce((n, v) => n + v, 0);
      return {
        day: addDays(today, i + 1),
        future: true,
        accounts: Math.round(last.accounts + pace.accounts * (i + 1)),
        paid: Math.round(last.paid + pace.paid * (i + 1)),
        back: Math.round(last.back + pace.back * (i + 1)),
        churned,
        newAccounts: 0,
        newPaid: 0,
        newBack: 0,
        newChurned: churnAhead[i] ?? 0,
      };
    });
    return [...past, ...ahead];
  }, [all, span, last, today, pace, churnAhead]);

  if (!last) return null;

  const end = shown[shown.length - 1]!;
  const max = Math.max(1, end.accounts, end.paid);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const x = (i: number) => PAD.left + (i / Math.max(1, shown.length - 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - v / top) * (H - PAD.top - PAD.bottom);
  const nowIdx = shown.findIndex((r) => r.future) - 1;
  const path = (key: LineKey, from: number, to: number) =>
    shown
      .slice(from, to + 1)
      .map((r, j) => `${j === 0 ? "M" : "L"}${x(from + j).toFixed(1)},${y(r[key]).toFixed(1)}`)
      .join(" ");
  const area = `${path("accounts", 0, nowIdx)} L${x(nowIdx).toFixed(1)},${y(0)} L${x(0)},${y(0)} Z`;
  const bulkDays = shown.map((r, i) => ({ r, i })).filter(({ r }) => r.newAccounts >= BULK);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const months = shown
    .map((r, i) => ({ r, i }))
    .filter(({ r }, i) => r.day.endsWith("-01") || (i === 0 && Number(r.day.slice(8)) < 10))
    .filter(({ i }) => Math.abs(i - nowIdx) > shown.length * 0.06);

  // The numbers on top: this month against last month, conversion now against 30 days ago.
  const month = today.slice(0, 7);
  const prevMonth = addDays(`${month}-01`, -1).slice(0, 7);
  const inMonth = (m: string, f: (r: Row) => number) => all.filter((r) => r.day.startsWith(m)).reduce((n, r) => n + f(r), 0);
  const ago = all[Math.max(0, all.length - 31)]!;
  const conv = last.accounts ? last.paid / last.accounts : 0;
  const convAgo = ago.accounts ? ago.paid / ago.accounts : 0;
  const convDelta = Math.round((conv - convAgo) * 100);
  const h = hover !== null ? shown[hover] : null;
  const soon = churnAhead.reduce((n, v) => n + v, 0);
  // End labels: from the bottom up, at least 6% apart so close lines don't overlap.
  const endLabels = LINES.map((l) => ({ l, v: end[l.key], top: (y(end[l.key]) / H) * 100 }))
    .sort((a, b) => b.top - a.top)
    .reduce<{ l: (typeof LINES)[number]; v: number; top: number }[]>((out, e) => {
      const prev = out[out.length - 1];
      out.push(prev && prev.top - e.top < 6 ? { ...e, top: prev.top - 6 } : e);
      return out;
    }, []);

  return (
    <div className="min-w-0 rounded-xl border border-border-subtle bg-beige/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-wine">Groei</p>
          <p className="mt-0.5 text-xs text-wine/60" title={`Afgehaakt: betaalde ooit, daarna ${CHURN_DAYS} dagen niets`}>
            totaal sinds de start, stippel op het tempo van de laatste 4 weken
          </p>
        </div>
        <span className="flex items-center gap-3">
          <span className="no-print inline-flex rounded-full border border-border-subtle bg-white p-0.5 text-xs">
            {SPANS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSpan(s.id)}
                className={`rounded-full px-3 py-1 transition ${span === s.id ? "bg-burgundy text-cream" : "text-wine/70 hover:text-wine"}`}
              >
                {s.label}
              </button>
            ))}
          </span>
          <CsvButton
            filename="groei-per-dag"
            rows={[
              ["Dag", "Accounts", "Betalend", "Kwam terug", "Afgehaakt", "Nieuwe accounts", "Eerste betaling", "Tweede betaling", "Afgehaakt die dag"],
              ...all.map((r) => [r.day, r.accounts, r.paid, r.back, r.churned, r.newAccounts, r.newPaid, r.newBack, r.newChurned]),
            ]}
          />
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
        <Head dot="bg-burgundy" label="Accounts" value={last.accounts} sub={`+${inMonth(month, (r) => r.newAccounts)} deze maand · vorige ${inMonth(prevMonth, (r) => r.newAccounts)}`} />
        <Head dot="bg-emerald-600" label="Betalend" value={last.paid} sub={`+${inMonth(month, (r) => r.newPaid)} deze maand · vorige ${inMonth(prevMonth, (r) => r.newPaid)}`} />
        <Head
          label="Betaalt"
          value={pct(conv)}
          sub={
            <span className={convDelta > 0 ? "text-emerald-700" : convDelta < 0 ? "text-red-700" : ""}>
              {convDelta === 0 ? "gelijk aan" : `${convDelta > 0 ? "+" : ""}${convDelta} pt sinds`} 30 dagen terug
            </span>
          }
        />
        <Head
          dot="bg-amber-600"
          label="Kwam terug"
          value={last.back}
          sub={`${last.paid ? pct(last.back / last.paid) : "0%"} van wie betaalde`}
        />
        <Head
          dot="bg-stone-400"
          label="Afgehaakt"
          value={last.churned}
          sub={
            <span className={soon > 0 ? "text-red-700" : ""}>
              {soon > 0 ? `${soon} volgen binnen ${AHEAD} dagen` : `actief ${last.paid - last.churned}`}
            </span>
          }
        />
      </div>

      <div className="relative mr-10 mt-5">
        <div className="relative h-64" onMouseLeave={() => setHover(null)}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full overflow-visible"
            onMouseMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const f = (e.clientX - box.left) / box.width;
              setHover(Math.max(0, Math.min(shown.length - 1, Math.round(f * (shown.length - 1)))));
            }}
          >
            <defs>
              <linearGradient id="growth-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#6b1d2a" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#6b1d2a" stopOpacity="0" />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <line key={t} x1={0} x2={W} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-wine/10" vectorEffect="non-scaling-stroke" />
            ))}
            <rect x={x(nowIdx)} y={0} width={W - x(nowIdx)} height={H} className="fill-wine/[0.03]" />
            {bulkDays.map(({ i }) => (
              <line key={i} x1={x(i)} x2={x(i)} y1={PAD.top} y2={H} stroke="#6b1d2a" strokeOpacity="0.35" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            ))}
            <path d={area} fill="url(#growth-fill)" />
            {LINES.map((l) => (
              <g key={l.key}>
                <path d={path(l.key, 0, nowIdx)} fill="none" stroke={l.stroke} strokeWidth={l.key === "back" || l.key === "churned" ? 1.75 : 2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                <path d={path(l.key, nowIdx, shown.length - 1)} fill="none" stroke={l.stroke} strokeWidth={1.75} strokeDasharray="2 4" strokeOpacity="0.7" vectorEffect="non-scaling-stroke" />
              </g>
            ))}
            {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="#2b0d12" strokeOpacity="0.25" vectorEffect="non-scaling-stroke" /> : null}
          </svg>

          {/* Labels in HTML so they don't stretch with the chart. */}
          {ticks.slice(1).map((t) => (
            <span key={t} className="pointer-events-none absolute left-0 -translate-y-full pb-0.5 text-[10px] tabular-nums text-wine/40" style={{ top: `${(y(t) / H) * 100}%` }}>
              {t}
            </span>
          ))}
          {bulkDays.map(({ r, i }) => (
            <span
              key={r.day}
              className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded bg-beige px-1 text-[10px] text-burgundy/70"
              style={{ left: `${(x(i) / W) * 100}%`, top: 0 }}
              title="Bestaande gasten en wachtlijst in één keer omgezet naar een account"
            >
              +{r.newAccounts} omgezet
            </span>
          ))}
          {endLabels.map(({ l, v, top: at }) => {
            return (
              <span
                key={l.key}
                className="pointer-events-none absolute right-0 translate-x-[calc(100%+6px)] -translate-y-1/2 whitespace-nowrap text-[11px] tabular-nums"
                style={{ top: `${at}%`, color: l.stroke }}
              >
                {l.key === "churned" ? "" : "~"}
                {v}
              </span>
            );
          })}
          {LINES.map((l) =>
            hover !== null && h ? (
              <span
                key={l.key}
                className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
                style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(h[l.key]) / H) * 100}%`, background: l.stroke }}
              />
            ) : null,
          )}
          {hover !== null && h ? (
            <div
              className={`pointer-events-none absolute top-6 z-10 w-48 rounded-lg border border-border-subtle bg-white/95 p-2.5 text-xs shadow-[0_8px_24px_rgba(43,13,18,0.12)] ${
                x(hover) > W * 0.6 ? "-translate-x-[calc(100%+12px)]" : "translate-x-3"
              }`}
              style={{ left: `${(x(hover) / W) * 100}%` }}
            >
              <p className="font-medium text-wine">
                {fmt(h.day, { weekday: "short", day: "numeric", month: "long" })}
                {h.future ? <span className="ml-1 font-normal text-wine/50">op dit tempo</span> : null}
              </p>
              <ul className="mt-1.5 space-y-1">
                {LINES.map((l) => {
                  const added = { accounts: h.newAccounts, paid: h.newPaid, back: h.newBack, churned: h.newChurned }[l.key];
                  return (
                    <li key={l.key} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-wine/70">
                        <span className={`h-2 w-2 rounded-full ${l.dot}`} />
                        {l.label}
                      </span>
                      <span className="tabular-nums text-wine">
                        {h.future && l.key !== "churned" ? "~" : ""}
                        {h[l.key]}
                        {added > 0 && (!h.future || l.key === "churned") ? (
                          <span className={`ml-1 ${l.key === "churned" ? "text-red-700" : "text-emerald-700"}`}>+{added}</span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {h.accounts > 0 ? <p className="mt-1.5 border-t border-border-subtle pt-1.5 text-wine/60">{pct(h.paid / h.accounts)} betaalt</p> : null}
            </div>
          ) : null}
        </div>
        <div className="relative mt-1.5 h-4 border-t border-border-subtle text-[11px] text-wine/50">
          {months.map(({ r, i }) => (
            <span key={r.day} className="absolute top-1 whitespace-nowrap" style={{ left: `${(x(i) / W) * 100}%` }}>
              {fmt(r.day, { month: "short", ...(r.day.slice(5, 7) === "01" ? { year: "2-digit" } : {}) })}
            </span>
          ))}
          <span className="absolute top-1 -translate-x-1/2 font-medium text-wine/70" style={{ left: `${(x(nowIdx) / W) * 100}%` }}>
            vandaag
          </span>
        </div>
      </div>
    </div>
  );
}

function Head({ dot, label, value, sub }: { dot?: string; label: string; value: number | string; sub: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xs font-medium text-wine/55">
        {dot ? <span className={`h-2 w-2 rounded-full ${dot}`} /> : null}
        {label}
      </p>
      <p className="font-serif text-2xl leading-tight tabular-nums text-burgundy">{value}</p>
      <p className="truncate text-xs text-wine/60">{sub}</p>
    </div>
  );
}
