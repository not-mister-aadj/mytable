"use client";

import { useMemo, useState } from "react";
import {
  CONCEPT_FILTER_OPTIONS,
  ConceptBadge,
  matchesConceptFilter,
  type ConceptFilter,
} from "@/components/admin/ConceptBadge";
import { useRouter } from "next/navigation";
import { WaitlistHeader } from "@/components/admin/WaitlistHeader";
import { GuestAvatar } from "@/components/admin/GuestAvatar";
import { removePriorityListSignupAction } from "@/app/admin/(dashboard)/priority-list/actions";
import type { PriorityListSignupRow } from "@/lib/priority-list-data";
import { priorityListRowsToExcelCsv } from "@/lib/priority-list-csv";
import {
  FORMAT_LABELS,
  GENDER_LABELS,
  AGE_LABELS,
  WHY_LABELS,
  COMPANY_LABELS,
  TABLE_TYPE_LABELS,
  VIBE_LABELS,
  TICKET_PRICE_LABELS,
  ALL_INCLUSIVE_PRICE_LABELS,
  EXPERIENCE_LABELS,
  labelList,
} from "@/lib/priority-list-labels";

function formatDate(iso: string) {
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function isThisWeek(iso: string) {
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return new Date(iso).getTime() >= weekAgo;
}

function TrashIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

const TILE = "flex min-w-0 flex-col gap-1 rounded-xl border border-border-subtle bg-beige/60 p-4";

const FORMAT_SHORT: Record<string, string> = {
  sunday_table: "Sunday Social",
  wine_tasting: "Proeverij",
  wine_walk: "Wijnwalk",
  chefs_special: "Chef's",
  food_walk: "Food walk",
  aperitivo: "Aperitivo",
};
const FORMAT_TONE: Record<string, string> = {
  sunday_table: "bg-burgundy/[0.08] text-burgundy",
  wine_tasting: "bg-amber-50 text-amber-800",
  wine_walk: "bg-emerald-50 text-emerald-800",
  chefs_special: "bg-sky-50 text-sky-800",
};

function shortDate(iso: string) {
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(iso));
}

function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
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

function WeekSpark({ weeks }: { weeks: number[] }) {
  const max = Math.max(1, ...weeks);
  return (
    <span className="mb-1.5 flex h-7 w-24 items-end gap-[2px]" aria-hidden>
      {weeks.map((n, i) => (
        <span
          key={i}
          title={`${n}`}
          className={`flex-1 rounded-t-[2px] ${i === weeks.length - 1 ? "bg-burgundy" : "bg-burgundy/30"}`}
          style={{ height: `${(n / max) * 100}%`, minHeight: n > 0 ? 2 : 1 }}
        />
      ))}
    </span>
  );
}

function DetailField({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-wine/45">
        {label}
      </p>
      <p className="mt-0.5 text-sm text-wine/85">{value}</p>
    </div>
  );
}

function confirmRemove(row: PriorityListSignupRow): boolean {
  const label = row.name?.trim() || row.email;
  const cities =
    row.cities.length > 0 ? `\n\nSteden: ${row.cities.join(", ")}` : "";

  return confirm(
    `Weet je zeker dat je ${label} van de wachtlijst wilt halen?${cities}\n\nDit kan niet ongedaan worden gemaakt.`,
  );
}

function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** One preference-array field (gender, why, company, ...) filterable by a
 * single chosen value — "contains" match, since the underlying answers are
 * multi-select. "ticketPrice"/"allInclusivePrice" live nested under
 * `preferences.priceRanges`, not as top-level arrays — see
 * `getPrefFieldValues` below. */
type PrefFilterKey =
  | "gender"
  | "ageRange"
  | "why"
  | "company"
  | "tableType"
  | "vibe"
  | "ticketPrice"
  | "allInclusivePrice"
  | "experience";

const PREF_FILTERS: Array<{
  key: PrefFilterKey;
  label: string;
  options: Record<string, string>;
}> = [
  { key: "gender", label: "Gender", options: GENDER_LABELS },
  { key: "ageRange", label: "Leeftijd", options: AGE_LABELS },
  { key: "why", label: "Waarom", options: WHY_LABELS },
  { key: "company", label: "Met wie", options: COMPANY_LABELS },
  { key: "tableType", label: "Tafelkeuze", options: TABLE_TYPE_LABELS },
  { key: "vibe", label: "Sfeer", options: VIBE_LABELS },
  { key: "ticketPrice", label: "Ticketprijs", options: TICKET_PRICE_LABELS },
  {
    key: "allInclusivePrice",
    label: "Alles-in prijs",
    options: ALL_INCLUSIVE_PRICE_LABELS,
  },
  { key: "experience", label: "Ervaring", options: EXPERIENCE_LABELS },
];

const EMPTY_PREF_FILTERS: Record<PrefFilterKey, string> = {
  gender: "all",
  ageRange: "all",
  why: "all",
  company: "all",
  tableType: "all",
  vibe: "all",
  ticketPrice: "all",
  allInclusivePrice: "all",
  experience: "all",
};

/** gender/why/company/... are top-level preference arrays; ticketPrice and
 * allInclusivePrice are nested under priceRanges — this is the one place
 * that difference needs to be bridged for filtering. */
function getPrefFieldValues(
  prefs: PriorityListSignupRow["preferences"],
  key: PrefFilterKey,
): string[] {
  if (!prefs) return [];
  if (key === "ticketPrice") return prefs.priceRanges?.ticket ?? [];
  if (key === "allInclusivePrice") return prefs.priceRanges?.allInclusive ?? [];
  return (prefs[key] as string[] | undefined) ?? [];
}

export function PriorityListView({
  signups: initialSignups,
}: {
  signups: PriorityListSignupRow[];
}) {
  const router = useRouter();
  const [signups, setSignups] = useState(initialSignups);
  const [cityFilter, setCityFilter] = useState("all");
  const [conceptFilter, setConceptFilter] = useState<ConceptFilter>("all");
  const [formatFilter, setFormatFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [prefFilters, setPrefFilters] =
    useState<Record<PrefFilterKey, string>>(EMPTY_PREF_FILTERS);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [expandedEmail, setExpandedEmail] = useState<string | null>(null);

  // New rows from the server (after a refresh) replace the local list.
  const [prevInitial, setPrevInitial] = useState(initialSignups);
  if (prevInitial !== initialSignups) {
    setPrevInitial(initialSignups);
    setSignups(initialSignups);
  }
  const [now] = useState(() => Date.now());

  const cities = useMemo(
    () => [...new Set(signups.flatMap((signup) => signup.cities))].sort(),
    [signups],
  );

  const formats = useMemo(
    () =>
      [
        ...new Set(
          signups.flatMap((signup) => signup.preferences?.interests ?? []),
        ),
      ].sort(),
    [signups],
  );

  const activePrefFilterCount = useMemo(
    () => Object.values(prefFilters).filter((v) => v !== "all").length,
    [prefFilters],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return signups.filter((row) => {
      if (cityFilter !== "all" && !row.cities.includes(cityFilter)) return false;
      if (!matchesConceptFilter(conceptFilter, row.concept, row.hasAccount)) return false;
      if (
        formatFilter !== "all" &&
        !(row.preferences?.interests ?? []).includes(formatFilter as never)
      )
        return false;
      for (const { key } of PREF_FILTERS) {
        const value = prefFilters[key];
        if (value === "all") continue;
        const fieldValues = getPrefFieldValues(row.preferences, key);
        if (!fieldValues.includes(value)) return false;
      }
      if (!q) return true;
      return (
        row.email.toLowerCase().includes(q) ||
        (row.name?.toLowerCase().includes(q) ?? false) ||
        row.cities.some((city) => city.toLowerCase().includes(q))
      );
    });
  }, [signups, cityFilter, conceptFilter, formatFilter, prefFilters, search]);

  const thisWeekCount = useMemo(
    () => filtered.filter((row) => isThisWeek(row.createdAt)).length,
    [filtered],
  );

  // Sign-ups per 7 days back from now, the last 12, oldest first.
  const weeks = useMemo(() => {
    const counts = Array.from({ length: 12 }, () => 0);
    for (const row of filtered) {
      const ago = Math.floor((now - new Date(row.createdAt).getTime()) / (7 * 86_400_000));
      if (ago >= 0 && ago < 12) counts[11 - ago]++;
    }
    return counts;
  }, [filtered, now]);

  const withAccount = useMemo(() => filtered.filter((r) => r.concept === "account" || r.hasAccount).length, [filtered]);

  const cityCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of signups) for (const c of row.cities) m.set(c, (m.get(c) ?? 0) + 1);
    return m;
  }, [signups]);

  const topCities = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of filtered) for (const c of row.cities) m.set(c, (m.get(c) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [filtered]);

  const hasAnyFilter =
    cityFilter !== "all" ||
    conceptFilter !== "all" ||
    formatFilter !== "all" ||
    activePrefFilterCount > 0 ||
    search.trim().length > 0;

  function resetFilters() {
    setCityFilter("all");
    setConceptFilter("all");
    setFormatFilter("all");
    setPrefFilters(EMPTY_PREF_FILTERS);
    setSearch("");
  }

  function handleExport() {
    const csv = priorityListRowsToExcelCsv(filtered);
    const date = new Date().toISOString().slice(0, 10);
    const suffix = hasAnyFilter ? "-gefilterd" : "";
    downloadCsv(csv, `mytable-wachtlijst${suffix}-${date}.xls`);
  }

  async function handleRemove(row: PriorityListSignupRow) {
    if (!confirmRemove(row)) return;

    setRemovingEmail(row.email);
    const result = await removePriorityListSignupAction(row.email);
    setRemovingEmail(null);

    if (result.error) {
      alert(result.error);
      return;
    }

    setSignups((current) =>
      current.filter((signup) => signup.email !== row.email),
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <WaitlistHeader
        active="lijst"
        actions={
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center justify-center rounded-full bg-burgundy px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-burgundy/90"
          >
            Exporteer Excel{hasAnyFilter ? ` (${filtered.length})` : ""}
          </button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">{hasAnyFilter ? "In filter" : "Aanmeldingen"}</p>
          <div className="flex items-end justify-between gap-2">
            <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{filtered.length}</p>
            <WeekSpark weeks={weeks} />
          </div>
          <p className="text-xs text-wine/60">per week, laatste 12 weken</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Deze week</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{thisWeekCount}</p>
          <p className="text-xs text-wine/60">vorige week {weeks[weeks.length - 2] ?? 0}</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Met account</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
            {filtered.length ? Math.round((withAccount / filtered.length) * 100) : 0}%
          </p>
          <p className="text-xs text-wine/60">
            {withAccount} van {filtered.length}
          </p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Per stad</p>
          <ul className="mt-1 space-y-1">
            {topCities.map(([city, n]) => (
              <li key={city} className="grid grid-cols-[5.5rem_1fr_2rem] items-center gap-2 text-xs">
                <span className="truncate text-wine/80">{city}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-wine/10">
                  <span className="block h-full rounded-full bg-burgundy/70" style={{ width: `${(n / (topCities[0]?.[1] ?? 1)) * 100}%` }} />
                </span>
                <span className="text-right tabular-nums text-wine/60">{n}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Zoek op naam, e-mail of stad"
            className="w-full max-w-xs rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm text-wine outline-none transition focus:border-burgundy/40 focus:ring-2 focus:ring-burgundy/10"
          />
          {CONCEPT_FILTER_OPTIONS.map((o) => (
            <FilterChip key={o.value} on={conceptFilter === o.value} onClick={() => setConceptFilter(o.value)}>
              {o.value === "all" ? "Iedereen" : o.label}
            </FilterChip>
          ))}
          <select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value)}
            className="rounded-full border border-border-subtle bg-cream px-3.5 py-1.5 text-sm text-wine outline-none focus:border-burgundy/40"
            aria-label="Filter op format"
          >
            <option value="all">Alle formats</option>
            {formats.map((format) => (
              <option key={format} value={format}>
                {FORMAT_LABELS[format] ?? format}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition ${
              activePrefFilterCount > 0 ? "border-burgundy/40 bg-burgundy/[0.06] text-burgundy" : "border-border-subtle bg-cream text-wine hover:border-burgundy/40"
            }`}
          >
            Meer filters
            {activePrefFilterCount > 0 ? ` (${activePrefFilterCount})` : ""}
            <ChevronIcon open={showMoreFilters} />
          </button>
          {hasAnyFilter ? (
            <button type="button" onClick={resetFilters} className="text-sm text-wine/50 underline-offset-2 hover:text-burgundy hover:underline">
              Wissen
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterChip on={cityFilter === "all"} onClick={() => setCityFilter("all")}>
            Alle steden
          </FilterChip>
          {cities.map((city) => (
            <FilterChip key={city} on={cityFilter === city} onClick={() => setCityFilter(city)}>
              {city}
              <span className="ml-1 text-[11px] opacity-60">{cityCounts.get(city) ?? 0}</span>
            </FilterChip>
          ))}
        </div>

        {showMoreFilters ? (
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-border-subtle bg-beige/60 p-4 sm:grid-cols-4">
            {PREF_FILTERS.map(({ key, label, options }) => (
              <label key={key} className="block text-sm">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-wine/50">{label}</span>
                <select
                  value={prefFilters[key]}
                  onChange={(e) => setPrefFilters((current) => ({ ...current, [key]: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-border-subtle bg-cream px-3 py-2 text-sm text-wine outline-none focus:border-burgundy/40"
                  aria-label={`Filter op ${label.toLowerCase()}`}
                >
                  <option value="all">Alle</option>
                  {Object.entries(options).map(([id, optionLabel]) => (
                    <option key={id} value={id}>
                      {optionLabel}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-subtle bg-beige/40 px-6 py-16 text-center">
          <p className="font-serif text-xl text-burgundy">
            {hasAnyFilter ? "Geen aanmeldingen in dit filter" : "Nog geen aanmeldingen"}
          </p>
          <p className="mt-2 text-sm text-wine/60">
            {hasAnyFilter
              ? "Probeer een filter aan te passen of te wissen."
              : "Zodra iemand zich op de wachtlijst zet, verschijnt het hier."}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-beige/60">
          <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_6rem_2.5rem] gap-3 border-b border-border-subtle px-4 py-2 text-xs font-medium uppercase tracking-[0.06em] text-wine/50 md:grid">
            <span>Naam</span>
            <span>Steden</span>
            <span>Formats</span>
            <span className="text-right">Aangemeld</span>
            <span />
          </div>
          <ul className="divide-y divide-border-subtle">
            {filtered.map((row) => {
              const isRemoving = removingEmail === row.email;
              const isExpanded = expandedEmail === row.email;
              const prefs = row.preferences;
              const hasDetails =
                prefs &&
                ((prefs.gender?.length ?? 0) > 0 ||
                  (prefs.ageRange?.length ?? 0) > 0 ||
                  (prefs.why?.length ?? 0) > 0 ||
                  (prefs.company?.length ?? 0) > 0 ||
                  (prefs.tableType?.length ?? 0) > 0 ||
                  (prefs.vibe?.length ?? 0) > 0 ||
                  (prefs.priceRanges?.ticket?.length ?? 0) > 0 ||
                  (prefs.priceRanges?.allInclusive?.length ?? 0) > 0 ||
                  (prefs.experience?.length ?? 0) > 0 ||
                  Boolean(prefs.whyOther));
              const label = row.name?.trim() || row.email;
              return (
                <li key={row.email}>
                  <div
                    className={`grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-3 px-4 py-2.5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_6rem_2.5rem] ${
                      hasDetails ? "cursor-pointer hover:bg-cream/60" : ""
                    } ${isExpanded ? "bg-cream/60" : ""}`}
                    onClick={() => hasDetails && setExpandedEmail((current) => (current === row.email ? null : row.email))}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <GuestAvatar name={label} photoUrl={null} size={32} />
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium text-wine">{row.name?.trim() || <span className="text-wine/45">zonder naam</span>}</span>
                          <ConceptBadge concept={row.concept} hasAccount={row.hasAccount} />
                        </span>
                        <span className="block truncate text-xs text-wine/50">{row.email}</span>
                      </span>
                    </span>
                    <span className="hidden min-w-0 flex-wrap gap-1 md:flex">
                      {row.cities.map((c) => (
                        <span key={c} className="rounded-full bg-cream px-2 py-0.5 text-[11px] text-wine/75 ring-1 ring-wine/[0.08]">
                          {c}
                        </span>
                      ))}
                    </span>
                    <span className="hidden min-w-0 flex-wrap gap-1 md:flex">
                      {(prefs?.interests ?? []).map((id) => (
                        <span key={id} title={FORMAT_LABELS[id] ?? id} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${FORMAT_TONE[id] ?? "bg-wine/[0.06] text-wine/70"}`}>
                          {FORMAT_SHORT[id] ?? FORMAT_LABELS[id] ?? id}
                        </span>
                      ))}
                    </span>
                    <span className="hidden text-right text-xs tabular-nums text-wine/55 md:block" title={formatDate(row.createdAt)}>
                      {shortDate(row.createdAt)}
                    </span>
                    <span className="flex justify-end">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRemove(row);
                        }}
                        disabled={isRemoving}
                        aria-label={`${label} van de lijst halen`}
                        title="Van de lijst halen"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-wine/35 transition-colors hover:bg-red-50 hover:text-red-900 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <TrashIcon />
                      </button>
                    </span>
                  </div>
                  {isExpanded && hasDetails ? (
                    <div className="grid grid-cols-2 gap-x-6 gap-y-4 bg-cream/40 px-4 pb-4 pl-[3.75rem] pt-1 sm:grid-cols-4">
                      <DetailField label="Gender" value={labelList(prefs!.gender ?? [], GENDER_LABELS).join(", ")} />
                      <DetailField label="Leeftijd" value={labelList(prefs!.ageRange ?? [], AGE_LABELS).join(", ")} />
                      <DetailField label="Tafelkeuze" value={labelList(prefs!.tableType ?? [], TABLE_TYPE_LABELS).join(", ")} />
                      <DetailField label="Sfeer" value={labelList(prefs!.vibe ?? [], VIBE_LABELS).join(", ")} />
                      <DetailField label="Ticketprijs" value={labelList(prefs!.priceRanges?.ticket ?? [], TICKET_PRICE_LABELS).join(", ")} />
                      <DetailField label="Alles-in prijs" value={labelList(prefs!.priceRanges?.allInclusive ?? [], ALL_INCLUSIVE_PRICE_LABELS).join(", ")} />
                      <DetailField label="Ervaring" value={labelList(prefs!.experience ?? [], EXPERIENCE_LABELS).join(", ")} />
                      <DetailField label="Met wie" value={labelList(prefs!.company ?? [], COMPANY_LABELS).join(", ")} />
                      <DetailField label="Waarom" value={labelList(prefs!.why ?? [], WHY_LABELS).join(", ")} />
                      {prefs!.whyOther ? (
                        <div className="col-span-2 sm:col-span-4">
                          <DetailField label="Anders, namelijk" value={prefs!.whyOther} />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
