"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Event } from "@/db/schema";
import type { UpcomingSunday } from "@/lib/admin/today-data";
import { adminPath } from "@/lib/admin-url";
import { sundayPace } from "@/lib/admin/pace";
import { EventRow } from "./EventRow";
import { JOUW_TAFEL_TYPE, SUNDAY_SOCIAL_TYPE } from "@/lib/event-concepts";

type TimeFilter = "upcoming" | "past" | "draft" | "all";
const TIMES: { id: TimeFilter; label: string }[] = [
  { id: "upcoming", label: "Komend" },
  { id: "past", label: "Geweest" },
  { id: "draft", label: "Concept" },
  { id: "all", label: "Alles" },
];

const SUNDAY_TYPES: string[] = [SUNDAY_SOCIAL_TYPE, JOUW_TAFEL_TYPE];
const TILE = "flex min-w-0 flex-col gap-1 rounded-xl border border-border-subtle bg-beige/60 p-4";
const MONTH = new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-sm transition ${on ? "bg-burgundy text-cream" : "border border-border-subtle bg-cream text-wine hover:border-burgundy/30"}`}
    >
      {children}
    </button>
  );
}

export function EventsList({
  events,
  venues,
  stats,
}: {
  events: Event[];
  venues: Record<string, string[]>;
  stats: Record<string, UpcomingSunday>;
}) {
  const [search, setSearch] = useState("");
  const [city, setCity] = useState("all");
  const [time, setTime] = useState<TimeFilter>("upcoming");
  const [others, setOthers] = useState(false);
  const [filterNow] = useState(() => Date.now());

  const isPast = (e: Event) => new Date(e.startsAt).getTime() < filterNow - 6 * 3_600_000;
  const pool = useMemo(() => events.filter((e) => others || SUNDAY_TYPES.includes(e.experienceType)), [events, others]);

  const cityCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of pool) if (new Date(e.startsAt).getTime() >= filterNow) m.set(e.city, (m.get(e.city) ?? 0) + 1);
    return m;
  }, [pool, filterNow]);
  const cities = useMemo(() => [...new Set(pool.map((e) => e.city))].sort(), [pool]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = pool.filter((e) => {
      const past = new Date(e.startsAt).getTime() < filterNow - 6 * 3_600_000;
      if (city !== "all" && e.city !== city) return false;
      if (time === "upcoming" && (past || e.workflowStatus === "draft")) return false;
      if (time === "past" && !past) return false;
      if (time === "draft" && e.workflowStatus !== "draft") return false;
      if (q && ![e.nameNl, e.nameEn, e.city, e.slug, ...(venues[e.id] ?? [])].some((v) => v.toLowerCase().includes(q))) return false;
      return true;
    });
    return time === "past" ? rows.reverse() : rows;
  }, [pool, search, city, time, filterNow, venues]);

  const months = useMemo(() => {
    const groups: { key: string; label: string; rows: Event[] }[] = [];
    for (const e of filtered) {
      const label = MONTH.format(new Date(e.startsAt));
      const last = groups[groups.length - 1];
      if (last?.label === label) last.rows.push(e);
      else groups.push({ key: label, label, rows: [e] });
    }
    return groups;
  }, [filtered]);

  // Tiles: the coming published Sundays, in the chosen city.
  const coming = Object.values(stats).filter((s) => city === "all" || s.city === city);
  const sold = coming.reduce((n, s) => n + s.seatsSold, 0);
  const capacity = coming.reduce((n, s) => n + s.capacity, 0);
  const behind = coming.filter((s) => sundayPace({ capacity: s.capacity, sold: s.seatsSold, recent: s.recentSeats, daysLeft: s.daysUntil }).risk === "behind").length;
  const noBar = coming.filter((s) => s.venueNames.length === 0).length;
  const thisFortnight = coming.filter((s) => s.daysUntil <= 14).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-wine/45">Zondagen</p>
          <h1 className="font-serif text-3xl text-burgundy">Alle zondagen</h1>
        </div>
        <Link href={adminPath("/events/new")} className="inline-flex justify-center rounded-full bg-burgundy px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-burgundy/90">
          + Nieuwe zondag
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Komend</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{coming.length}</p>
          <p className="text-xs text-wine/60">{thisFortnight} binnen 14 dagen</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Verkocht</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
            {sold}
            <span className="text-lg text-wine/40">/{capacity}</span>
          </p>
          <span className="mt-1 h-1.5 overflow-hidden rounded-full bg-wine/10">
            <span className="block h-full rounded-full bg-burgundy/70" style={{ width: `${capacity ? Math.round((sold / capacity) * 100) : 0}%` }} />
          </span>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Achter op tempo</p>
          <p className={`font-serif text-3xl leading-tight tabular-nums ${behind ? "text-red-700" : "text-burgundy"}`}>{behind}</p>
          <p className="text-xs text-wine/60">verkoopt trager dan nodig</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Zonder bar</p>
          <p className={`font-serif text-3xl leading-tight tabular-nums ${noBar ? "text-amber-700" : "text-burgundy"}`}>{noBar}</p>
          <p className="text-xs text-wine/60">komende zondagen</p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {TIMES.map((t) => (
            <Chip key={t.id} on={time === t.id} onClick={() => setTime(t.id)}>
              {t.label}
            </Chip>
          ))}
          <input
            type="search"
            placeholder="Zoek op stad of bar"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full max-w-xs rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm text-wine outline-none focus:border-burgundy/40"
          />
          <label className="ml-auto flex items-center gap-2 text-sm text-wine/60">
            <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} className="accent-burgundy" />
            Andere formats
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Chip on={city === "all"} onClick={() => setCity("all")}>
            Alle steden
          </Chip>
          {cities.map((c) => (
            <Chip key={c} on={city === c} onClick={() => setCity(c)}>
              {c}
              {cityCounts.get(c) ? <span className="ml-1 text-[11px] opacity-60">{cityCounts.get(c)}</span> : null}
            </Chip>
          ))}
        </div>
      </div>

      {months.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-subtle bg-beige/50 px-6 py-12 text-center text-wine/60">–</p>
      ) : (
        <div className="space-y-5">
          {months.map((m) => {
            const mSold = m.rows.reduce((n, e) => n + (stats[e.id]?.seatsSold ?? e.spotsSold), 0);
            const mCap = m.rows.reduce((n, e) => n + (stats[e.id]?.capacity ?? e.capacity), 0);
            return (
              <section key={m.key}>
                <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                  <h2 className="font-serif text-xl capitalize text-burgundy">{m.label}</h2>
                  <p className="text-xs tabular-nums text-wine/55">
                    {m.rows.length} {m.rows.length === 1 ? "zondag" : "zondagen"} · {mSold}/{mCap} plekken
                  </p>
                </div>
                <div className="divide-y divide-border-subtle overflow-visible rounded-xl border border-border-subtle bg-beige/60">
                  {m.rows.map((e) => (
                    <EventRow key={e.id} event={e} venueNames={venues[e.id] ?? []} stat={stats[e.id] ?? null} past={isPast(e)} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
