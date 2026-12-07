"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminCustomerListRow,
  AdminCustomersPageData,
} from "@/lib/admin-customers-data";
import { GuestAvatar } from "@/components/admin/GuestAvatar";
import { ScoreBadge } from "@/components/admin/ScoreBadge";
import { adminPath } from "@/lib/admin-url";
import { formatMoney } from "@/lib/booking-display";
import {
  customerStatusPillClass,
} from "@/lib/customers/status";
import type { CustomerStatusKey } from "@/lib/customers/types";
import { WAITLIST_LANGUAGE_LABELS } from "@/lib/customers/list-answers";
import { customerRowsToCsv } from "@/lib/customers/list-csv";
import {
  AGE_LABELS,
  GENDER_LABELS,
  TICKET_PRICE_LABELS,
} from "@/lib/priority-list-labels";

// Charts and the mail panel only load when they are opened.
const CustomersCharts = dynamic(
  () => import("@/components/admin/customers-list/CustomersCharts").then((m) => m.CustomersCharts),
  { loading: () => <div className="h-64 animate-pulse rounded-2xl bg-beige" /> },
);
const CustomerCampaignPanel = dynamic(() =>
  import("@/components/admin/customers-list/CustomerCampaignPanel").then((m) => m.CustomerCampaignPanel),
);

/** Rows shown at first and added per step while scrolling. */
const PAGE_SIZE = 50;

/** Who: one choice at a time, with its count. */
type Segment = "all" | "guests" | "repeat" | "members" | "waitlist" | "failed" | "missed" | "reported";

const SEGMENTS: { key: Segment; label: string; test: (row: AdminCustomerListRow) => boolean }[] = [
  { key: "all", label: "Iedereen", test: () => true },
  { key: "guests", label: "Gasten", test: (r) => r.isBuyer },
  { key: "repeat", label: "Terugkerend", test: (r) => r.paidBookingsCount >= 2 },
  { key: "members", label: "Club members", test: (r) => r.member !== null },
  { key: "waitlist", label: "Alleen wachtlijst", test: (r) => !r.isBuyer },
  { key: "failed", label: "Betaling mislukt", test: (r) => r.failedPaymentsCount > 0 && !r.isBuyer },
  { key: "missed", label: "Gemist of laat afgezegd", test: (r) => r.noShows > 0 || r.lateCancels > 0 },
  { key: "reported", label: "Met melding", test: (r) => (r.score?.reports ?? 0) > 0 },
];

/** City filter value for everyone outside the cities with a Sunday coming up. */
const OTHER_CITIES = "__other";

type SortKey = "name" | "age" | "gender" | "city" | "memberSince" | "bookings" | "spent" | "score" | "lastBookingAt" | "status";

type SortDir = "asc" | "desc";

const AGE_MID: Record<string, number> = { "18_24": 21, "25_34": 30, "35_44": 40, "45_plus": 50 };

/** Filter value for "question not answered" on the waitlist answer filters. */
const NOT_ANSWERED = "__none";

const COLUMNS: { key: SortKey; label: string; defaultDir: SortDir; align?: "right" }[] = [
  { key: "name", label: "Gast", defaultDir: "asc" },
  { key: "age", label: "Leeftijd", defaultDir: "asc" },
  { key: "gender", label: "Geslacht", defaultDir: "asc" },
  { key: "city", label: "Stad", defaultDir: "asc" },
  { key: "memberSince", label: "Aangemeld", defaultDir: "desc" },
  { key: "spent", label: "Besteed", defaultDir: "desc", align: "right" },
  { key: "score", label: "Score", defaultDir: "desc", align: "right" },
  { key: "status", label: "Status", defaultDir: "asc" },
];

function sortValue(row: AdminCustomerListRow, key: SortKey): string | number | null {
  switch (key) {
    case "name":
      return row.displayName.toLowerCase();
    case "age":
      // An exact age first, else the middle of the range they picked.
      return row.age ?? (row.ageRange ? AGE_MID[row.ageRange] ?? null : null);
    case "gender":
      return row.gender ? (GENDER_LABELS[row.gender] ?? row.gender).toLowerCase() : null;
    case "city":
      return row.city?.toLowerCase() ?? null;
    case "memberSince":
      return new Date(row.memberSince).getTime();
    case "bookings":
      return row.paidBookingsCount;
    case "spent":
      return row.totalSpentCents;
    case "score":
      return row.score?.score ?? null;
    case "lastBookingAt":
      return row.lastBookingAt ? new Date(row.lastBookingAt).getTime() : null;
    case "status":
      return row.paidBookingsCount > 0 ? row.paidBookingsCount : row.statusLabel.toLowerCase();
  }
}

function compareRows(
  a: AdminCustomerListRow,
  b: AdminCustomerListRow,
  key: SortKey,
  dir: SortDir,
): number {
  const va = sortValue(a, key);
  const vb = sortValue(b, key);
  // Empty values always go to the bottom, whatever the direction.
  if (va === null && vb === null) return 0;
  if (va === null) return 1;
  if (vb === null) return -1;
  const base =
    typeof va === "number" && typeof vb === "number"
      ? va - vb
      : String(va).localeCompare(String(vb), "nl");
  return dir === "asc" ? base : -base;
}

/** "1 dec", with the year only when it isn't this year. */
function formatDate(iso: string | null) {
  if (!iso) return "–";
  const date = new Date(iso);
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  })
    .format(date)
    .replace(".", "");
}

function formatInputDate(value: string) {
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

function answerLabel(value: string, labels: Record<string, string>) {
  if (value === NOT_ANSWERED) return "Niet ingevuld";
  return labels[value] ?? value;
}

function matchesAnswer(filter: string, value: string | null) {
  if (filter === "all") return true;
  if (filter === NOT_ANSWERED) return value === null;
  return value === filter;
}

function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const selectClass =
  "rounded-full border border-border-subtle bg-cream px-3.5 py-2 text-sm text-wine outline-none focus:border-burgundy/40";

function AnswerSelect({
  value,
  onChange,
  allLabel,
  labels,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  labels: Record<string, string>;
  ariaLabel: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={selectClass}
      aria-label={ariaLabel}
    >
      <option value="all">{allLabel}</option>
      {Object.entries(labels).map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
      <option value={NOT_ANSWERED}>Niet ingevuld</option>
    </select>
  );
}


const quietButton =
  "inline-flex items-center gap-2 rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm font-medium text-wine transition hover:border-burgundy/40 hover:text-burgundy disabled:opacity-50";

export function CustomersView({ data }: { data: AdminCustomersPageData }) {
  const [search, setSearch] = useState("");
  const [segment, setSegment] = useState<Segment>("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [ageFilter, setAgeFilter] = useState("all");
  const [genderFilter, setGenderFilter] = useState("all");
  const [languageFilter, setLanguageFilter] = useState("all");
  const [budgetFilter, setBudgetFilter] = useState("all");
  const [moreOpen, setMoreOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("memberSince");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [chartsOpen, setChartsOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  // Stays mounted after the first open, so a running send keeps its progress.
  const [mailUsed, setMailUsed] = useState(false);

  const active = useMemo(() => new Set(data.activeCities), [data.activeCities]);
  const otherCities = data.cities.filter((c) => !active.has(c));

  // Every filter except the segment, so each segment can show its count.
  const base = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTime = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const toTime = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
    return data.customers.filter((row) => {
      if (cityFilter === OTHER_CITIES) {
        if (row.city !== null && active.has(row.city)) return false;
      } else if (cityFilter !== "all" && row.city !== cityFilter) return false;
      const memberSince = new Date(row.memberSince).getTime();
      if (fromTime !== null && memberSince < fromTime) return false;
      if (toTime !== null && memberSince > toTime) return false;
      if (!matchesAnswer(ageFilter, row.ageRange)) return false;
      if (!matchesAnswer(genderFilter, row.gender)) return false;
      if (!matchesAnswer(languageFilter, row.waitlistLanguage)) return false;
      if (!matchesAnswer(budgetFilter, row.ticketBudget)) return false;
      if (!q) return true;
      return (
        row.email.toLowerCase().includes(q) ||
        row.displayName.toLowerCase().includes(q) ||
        (row.city?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [data.customers, active, search, cityFilter, fromDate, toDate, ageFilter, genderFilter, languageFilter, budgetFilter]);

  const counts = useMemo(() => new Map(SEGMENTS.map((g) => [g.key, base.filter(g.test).length])), [base]);
  const filtered = useMemo(() => base.filter(SEGMENTS.find((g) => g.key === segment)!.test), [base, segment]);

  const sorted = useMemo(
    () => [...filtered].sort((a, b) => compareRows(a, b, sortKey, sortDir)),
    [filtered, sortKey, sortDir],
  );

  // Back to the first page whenever the filtered or sorted list changes.
  const [page, setPage] = useState({ list: sorted, count: PAGE_SIZE });
  const visibleCount = page.list === sorted ? page.count : PAGE_SIZE;
  const visible = sorted.slice(0, visibleCount);
  const hasMore = visibleCount < sorted.length;
  const showMore = () => setPage({ list: sorted, count: visibleCount + PAGE_SIZE });

  const sentinelRef = useRef<HTMLDivElement>(null);
  const showMoreRef = useRef(showMore);
  useEffect(() => {
    showMoreRef.current = showMore;
  });
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) showMoreRef.current();
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, visibleCount]);

  function handleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(COLUMNS.find((c) => c.key === key)?.defaultDir ?? "asc");
  }

  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (search.trim()) chips.push({ key: "search", label: `Zoek: ${search.trim()}`, clear: () => setSearch("") });
  if (cityFilter !== "all")
    chips.push({ key: "city", label: cityFilter === OTHER_CITIES ? "Andere steden" : cityFilter, clear: () => setCityFilter("all") });
  if (fromDate) chips.push({ key: "from", label: `Aangemeld vanaf ${formatInputDate(fromDate)}`, clear: () => setFromDate("") });
  if (toDate) chips.push({ key: "to", label: `Aangemeld t/m ${formatInputDate(toDate)}`, clear: () => setToDate("") });
  if (ageFilter !== "all") chips.push({ key: "age", label: `Leeftijd: ${answerLabel(ageFilter, AGE_LABELS)}`, clear: () => setAgeFilter("all") });
  if (genderFilter !== "all")
    chips.push({ key: "gender", label: `Geslacht: ${answerLabel(genderFilter, GENDER_LABELS)}`, clear: () => setGenderFilter("all") });
  if (languageFilter !== "all")
    chips.push({ key: "language", label: `Taal: ${answerLabel(languageFilter, WAITLIST_LANGUAGE_LABELS)}`, clear: () => setLanguageFilter("all") });
  if (budgetFilter !== "all")
    chips.push({ key: "budget", label: `Budget: ${answerLabel(budgetFilter, TICKET_PRICE_LABELS)}`, clear: () => setBudgetFilter("all") });
  const moreCount =
    [fromDate, toDate].filter(Boolean).length + [ageFilter, genderFilter, languageFilter, budgetFilter].filter((v) => v !== "all").length;

  function clearAll() {
    setSearch("");
    setCityFilter("all");
    setFromDate("");
    setToDate("");
    setAgeFilter("all");
    setGenderFilter("all");
    setLanguageFilter("all");
    setBudgetFilter("all");
  }

  function handleExport() {
    const date = new Date().toISOString().slice(0, 10);
    downloadCsv(customerRowsToCsv(sorted), `mytable-klanten-${date}.csv`);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-wine/45">Gasten</p>
          <h1 className="mt-1 font-serif text-4xl text-burgundy">
            Klanten <span className="text-2xl tabular-nums text-wine/40">{data.customers.length}</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setChartsOpen((open) => !open)} aria-expanded={chartsOpen} className={quietButton}>
            <span aria-hidden>{chartsOpen ? "▾" : "▸"}</span>
            Grafieken
          </button>
          <button type="button" onClick={handleExport} disabled={sorted.length === 0} className={quietButton}>
            CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setMailUsed(true);
              setMailOpen(true);
            }}
            disabled={sorted.length === 0}
            className="rounded-full bg-burgundy px-4 py-2 text-sm font-medium text-cream transition hover:bg-burgundy/90 disabled:opacity-50"
          >
            Mail deze {sorted.length}
          </button>
        </div>
      </header>

      {chartsOpen ? <CustomersCharts rows={filtered} /> : null}

      <nav className="-mx-1 flex gap-1 overflow-x-auto border-b border-border-subtle px-1 [scrollbar-width:none]" aria-label="Wie">
        {SEGMENTS.map((g) => {
          const on = g.key === segment;
          const n = counts.get(g.key) ?? 0;
          if (n === 0 && !on && g.key !== "all") return null;
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => setSegment(g.key)}
              className={`-mb-px whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm transition ${
                on ? "border-burgundy font-semibold text-burgundy" : "border-transparent text-wine/65 hover:text-wine"
              }`}
            >
              {g.label} <span className={`tabular-nums ${on ? "text-burgundy/60" : "text-wine/40"}`}>{n}</span>
            </button>
          );
        })}
      </nav>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Zoek op naam, e-mail of stad"
            className="w-full rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm text-wine outline-none transition focus:border-burgundy/40 focus:ring-2 focus:ring-burgundy/10 sm:w-72"
          />
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)} className={selectClass} aria-label="Stad">
            <option value="all">Alle steden</option>
            {data.activeCities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
            {otherCities.length > 0 ? (
              <optgroup label="Andere">
                <option value={OTHER_CITIES}>Alle andere steden</option>
                {otherCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <button type="button" onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} className={quietButton}>
            Meer filters
            {moreCount > 0 ? <span className="rounded-full bg-burgundy px-1.5 text-xs text-cream">{moreCount}</span> : null}
          </button>
          <p className="ml-auto text-sm tabular-nums text-wine/55">
            {sorted.length} van {data.customers.length}
          </p>
        </div>

        {moreOpen ? (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border-subtle/80 bg-cream/60 p-3">
            <label className="flex flex-wrap items-center gap-2 text-sm text-wine/65">
              Aangemeld
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={selectClass} aria-label="Aangemeld vanaf" />
              t/m
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={selectClass} aria-label="Aangemeld tot en met" />
            </label>
            <AnswerSelect value={ageFilter} onChange={setAgeFilter} allLabel="Elke leeftijd" labels={AGE_LABELS} ariaLabel="Leeftijd" />
            <AnswerSelect value={genderFilter} onChange={setGenderFilter} allLabel="Elk geslacht" labels={GENDER_LABELS} ariaLabel="Geslacht" />
            <AnswerSelect value={languageFilter} onChange={setLanguageFilter} allLabel="Elke taal" labels={WAITLIST_LANGUAGE_LABELS} ariaLabel="Taal" />
            <AnswerSelect value={budgetFilter} onChange={setBudgetFilter} allLabel="Elk budget" labels={TICKET_PRICE_LABELS} ariaLabel="Ticketbudget" />
          </div>
        ) : null}

        {chips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                className="inline-flex items-center gap-1.5 rounded-full bg-burgundy/10 px-3 py-1 text-xs font-medium text-burgundy transition hover:bg-burgundy/15"
                aria-label={`Filter ${chip.label} verwijderen`}
              >
                {chip.label}
                <span aria-hidden>×</span>
              </button>
            ))}
            <button type="button" onClick={clearAll} className="text-xs font-medium text-wine/60 underline underline-offset-2 hover:text-burgundy">
              Wis alles
            </button>
          </div>
        ) : null}
      </div>

      {mailUsed ? <CustomerCampaignPanel open={mailOpen} rows={sorted} onClose={() => setMailOpen(false)} /> : null}

      <div className="overflow-hidden rounded-2xl border border-border-subtle/80 bg-beige/50">
        {sorted.length === 0 ? (
          <p className="px-6 py-16 text-center font-serif text-xl text-burgundy">Geen klanten gevonden</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-border-subtle/80 bg-cream/60 text-xs font-medium uppercase tracking-[0.06em] text-wine/50">
                  {COLUMNS.map((column) => {
                    const on = column.key === sortKey;
                    return (
                      <th
                        key={column.key}
                        className={`whitespace-nowrap px-3 py-3 ${column.align === "right" ? "text-right" : ""}`}
                        aria-sort={on ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                      >
                        <button
                          type="button"
                          onClick={() => handleSort(column.key)}
                          className={`inline-flex items-center gap-1 uppercase tracking-[0.06em] transition hover:text-burgundy ${on ? "text-burgundy" : ""}`}
                        >
                          {column.label}
                          {on ? <span aria-hidden>{sortDir === "asc" ? "↑" : "↓"}</span> : null}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id} className="border-b border-border-subtle/50 transition hover:bg-cream/70">
                    <td className="max-w-[16rem] px-3 py-3">
                      <Link href={adminPath(`/customers/${row.id}`)} className="group flex min-w-0 items-center gap-3">
                        <GuestAvatar name={row.displayName} photoUrl={row.photoUrl} size={36} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium text-wine group-hover:text-burgundy">{row.displayName}</span>
                            {row.member ? (
                              <span className="shrink-0 rounded-full bg-burgundy/[0.08] px-2 py-0.5 text-[11px] font-medium text-burgundy">
                                {row.member === "free" ? "gratis lid" : "lid"}
                              </span>
                            ) : null}
                          </span>
                          <span className="block truncate text-xs text-wine/55">{row.email}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-wine/70">
                      {row.age !== null ? row.age : row.ageRange ? <span className="text-wine/50">{AGE_LABELS[row.ageRange] ?? row.ageRange}</span> : "–"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-wine/70">{row.gender ? (GENDER_LABELS[row.gender] ?? row.gender) : "–"}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-wine/70">{row.city ?? "–"}</td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-wine/70">{formatDate(row.memberSince)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                      {row.totalSpentCents > 0 || row.paidBookingsCount > 0 ? (
                        <>
                          <span className="font-medium text-wine">{formatMoney(row.totalSpentCents, "EUR", "nl").replace(/,00$/, "")}</span>
                          <span className="block text-xs text-wine/50">
                            {row.paidBookingsCount}×{row.totalSeatsBooked !== row.paidBookingsCount ? ` · ${row.totalSeatsBooked} pl` : ""}
                            {row.lastBookingAt ? ` · ${formatDate(row.lastBookingAt)}` : ""}
                          </span>
                        </>
                      ) : (
                        <span className="text-wine/35">–</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <ScoreBadge score={row.score} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${customerStatusPillClass(row.status as CustomerStatusKey)}`}
                        >
                          {row.statusLabel}
                        </span>
                        {row.noShows > 0 ? (
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800">{row.noShows}× niet gekomen</span>
                        ) : null}
                        {row.lateCancels > 0 ? (
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800">{row.lateCancels}× laat afgezegd</span>
                        ) : null}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div ref={sentinelRef} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 text-sm text-wine/60">
              <span className="tabular-nums">
                {visible.length} van {sorted.length}
              </span>
              {hasMore ? (
                <button type="button" onClick={showMore} className={quietButton}>
                  Toon meer
                </button>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
