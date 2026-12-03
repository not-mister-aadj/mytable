"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { adminPath } from "@/lib/admin-url";
import {
  OUTREACH_MANUAL_MAIL_DRAFT,
} from "@/lib/outreach/constants";
import type { OutreachProspectRow } from "@/lib/outreach/prospects-data";
import type { OutreachTemplateRow } from "@/lib/outreach/templates-data";
import {
  importProspectsCsvAction,
  sendCustomMailAction,
  sendTemplateToManyAction,
} from "@/app/admin/(dashboard)/outreach/actions";
import { OutreachStatusPill } from "@/components/admin/outreach/OutreachStatusPill";
import { CustomMailFields } from "@/components/admin/outreach/CustomMailFields";
import { OutreachFunnelPanel } from "@/components/admin/outreach/OutreachFunnelPanel";
import { buildOutreachFunnel } from "@/lib/outreach/funnel";
import {
  VENUE_TYPES,
  VENUE_TYPE_LABELS,
  venueType,
  type VenueType,
} from "@/lib/outreach/venue-type";

type Stage = "todo" | "mailed" | "replied" | "won" | "lost";
type FilterKey = "all" | Stage | "followup" | "call";

/** Days after the last mail without an answer before it needs a follow-up. */
const FOLLOW_UP_DAYS = 7;
const DAY_MS = 86_400_000;

const PIPELINE: { key: Stage; label: string }[] = [
  { key: "todo", label: "Te benaderen" },
  { key: "mailed", label: "Gemaild" },
  { key: "replied", label: "Gereageerd" },
  { key: "won", label: "Partner" },
];

function formatDate(iso: string | null): string {
  if (!iso) return "–";
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
  }).format(new Date(iso));
}

function stageOf(row: OutreachProspectRow): Stage {
  if (row.status === "partner") return "won";
  if (["replied", "interested", "meeting"].includes(row.status)) return "replied";
  if (["not_interested", "bounced", "unsubscribed"].includes(row.status)) return "lost";
  if (row.status === "contacted" || row.messageCount > 0) return "mailed";
  return "todo";
}

/** Days since the last mail when it is waiting too long for an answer, else null. */
function overdueDays(row: OutreachProspectRow, now: number): number | null {
  if (stageOf(row) !== "mailed" || row.replyCount > 0 || !row.lastSentAt) return null;
  const days = Math.floor((now - new Date(row.lastSentAt).getTime()) / DAY_MS);
  return days >= FOLLOW_UP_DAYS ? days : null;
}

function matchesFilter(row: OutreachProspectRow, filter: FilterKey, now: number): boolean {
  if (filter === "all") return true;
  if (filter === "followup") return overdueDays(row, now) !== null;
  if (filter === "call") return !row.email && stageOf(row) === "todo";
  return stageOf(row) === filter;
}

function MapPinIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

type SortKey = "name" | "recent" | "engagement";

const SORT_LABELS: Record<SortKey, string> = {
  name: "Naam A–Z",
  recent: "Laatst gemaild",
  engagement: "Meeste reactie",
};

function time(iso: string | null): number {
  return iso ? new Date(iso).getTime() : 0;
}

const SORTERS: Record<
  SortKey,
  (a: OutreachProspectRow, b: OutreachProspectRow) => number
> = {
  name: (a, b) => a.name.localeCompare(b.name, "nl"),
  recent: (a, b) => time(b.lastSentAt) - time(a.lastSentAt),
  // Antwoorden wegen zwaarder dan opens: dat is het signaal dat telt.
  engagement: (a, b) =>
    b.replyCount * 100 + b.openedCount - (a.replyCount * 100 + a.openedCount),
};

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

function StageTile({
  label,
  count,
  sub,
  on,
  tone,
  onClick,
}: {
  label: string;
  count: number;
  sub?: string;
  on: boolean;
  tone?: "bad" | "good" | "muted";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-w-0 flex-col gap-0.5 rounded-xl border p-3 text-left transition ${
        on ? "border-burgundy bg-burgundy/[0.05] ring-1 ring-burgundy/30" : "border-border-subtle bg-beige/60 hover:border-burgundy/30"
      }`}
    >
      <span className="text-xs font-medium text-wine/55">{label}</span>
      <span
        className={`font-serif text-2xl leading-tight tabular-nums ${
          tone === "bad" && count > 0 ? "text-red-700" : tone === "good" ? "text-emerald-700" : tone === "muted" ? "text-wine/50" : "text-burgundy"
        }`}
      >
        {count}
      </span>
      <span className="h-4 truncate text-[11px] text-wine/50">{sub ?? ""}</span>
    </button>
  );
}

export function OutreachView({
  prospects,
  templates,
  sendingDomainWarning,
}: {
  prospects: OutreachProspectRow[];
  templates: OutreachTemplateRow[];
  /** Set when outreach still goes out over the transactional domain. */
  sendingDomainWarning: string | null;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<"all" | VenueType>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const [sendMode, setSendMode] = useState<"template" | "custom">("template");
  const [bulkTemplateId, setBulkTemplateId] = useState(templates[0]?.id ?? "");
  const [customSubject, setCustomSubject] = useState("");
  const [customBody, setCustomBody] = useState(OUTREACH_MANUAL_MAIL_DRAFT);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showImport, setShowImport] = useState(false);
  const [csv, setCsv] = useState("");
  const [importCity, setImportCity] = useState("Rotterdam");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [now] = useState(() => Date.now());

  const cities = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of prospects) counts.set(row.city, (counts.get(row.city) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [prospects]);

  const typeCounts = useMemo(() => {
    const counts = new Map<VenueType, number>();
    for (const row of prospects) {
      const type = venueType(row.category);
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    return counts;
  }, [prospects]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = prospects.filter((row) => {
      if (!matchesFilter(row, filter, now)) return false;
      if (cityFilter !== "all" && row.city !== cityFilter) return false;
      if (typeFilter !== "all" && venueType(row.category) !== typeFilter) {
        return false;
      }
      if (!query) return true;
      return [row.name, row.email, row.category, row.address]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(query));
    });
    return [...rows].sort(SORTERS[sort]);
  }, [prospects, filter, cityFilter, typeFilter, search, sort, now]);

  /** Counts per pipeline step, in the chosen city and type. */
  const stages = useMemo(() => {
    const scope = prospects.filter(
      (row) => (cityFilter === "all" || row.city === cityFilter) && (typeFilter === "all" || venueType(row.category) === typeFilter),
    );
    const count = (f: FilterKey) => scope.filter((row) => matchesFilter(row, f, now)).length;
    return {
      todo: count("todo"),
      mailed: count("mailed"),
      replied: count("replied"),
      won: count("won"),
      lost: count("lost"),
      followup: count("followup"),
      call: count("call"),
    };
  }, [prospects, cityFilter, typeFilter, now]);
  const reached = stages.mailed + stages.replied + stages.won;
  const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "");

  const funnel = useMemo(() => buildOutreachFunnel(filtered), [filtered]);

  const selectable = filtered.filter((row) => Boolean(row.email));
  const allSelected =
    selectable.length > 0 && selectable.every((row) => selected.has(row.id));

  /** The venue the custom-mail preview is filled in for. */
  const previewProspect =
    prospects.find((row) => selected.has(row.id)) ?? selectable[0] ?? null;

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(selectable.map((row) => row.id)));
  }

  function handleSend() {
    const ids = [...selected];
    if (ids.length === 0) return;
    const count = `${ids.length} ${ids.length === 1 ? "zaak" : "zaken"}`;
    const chosenTemplate = templates.find((template) => template.id === bulkTemplateId);
    if (sendMode === "template" && !chosenTemplate) return;
    if (sendMode === "custom" && (!customSubject.trim() || !customBody.trim())) {
      setMessage("Vul een onderwerp en een tekst in voor je eigen mail.");
      return;
    }
    const question =
      sendMode === "template"
        ? `"${chosenTemplate?.name}" versturen naar ${count}?`
        : `Je eigen mail "${customSubject.trim()}" versturen naar ${count}?`;
    if (
      !confirm(
        `${question}\n\nDit stuurt echte mail. Afgemelde zaken en bounces worden altijd overgeslagen.`,
      )
    ) {
      return;
    }

    setMessage(null);
    startTransition(async () => {
      const result =
        sendMode === "template"
          ? await sendTemplateToManyAction(ids, bulkTemplateId)
          : await sendCustomMailAction({
              prospectIds: ids,
              subject: customSubject,
              body: customBody,
            });
      if (result.error) {
        setMessage(result.error);
        return;
      }
      const skipped = result.failures.length;
      setMessage(
        `${result.sent} verstuurd${skipped > 0 ? `, ${skipped} overgeslagen: ${result.failures
          .slice(0, 5)
          .map((failure) => `${failure.name} (${failure.reason})`)
          .join(", ")}${skipped > 5 ? "…" : ""}` : "."}`,
      );
      setSelected(new Set());
      router.refresh();
    });
  }

  function handleImport() {
    if (!csv.trim()) return;
    setMessage(null);
    startTransition(async () => {
      const result = await importProspectsCsvAction(csv, importCity);
      if (result.error) {
        setMessage(result.error);
        return;
      }
      setMessage(
        `${result.imported} zaken geïmporteerd of bijgewerkt${result.skipped > 0 ? `, ${result.skipped} regels overgeslagen` : ""}.`,
      );
      setCsv("");
      setShowImport(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-wine/45">Bars</p>
          <h1 className="font-serif text-3xl text-burgundy">Outreach</h1>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowImport((value) => !value)}
            className="inline-flex items-center justify-center rounded-full border border-burgundy/25 bg-cream px-5 py-2.5 text-sm font-medium text-burgundy transition hover:border-burgundy/50 hover:bg-burgundy/[0.04]"
          >
            Importeer CSV
          </button>
          <Link
            href={adminPath("/outreach/mails")}
            className="inline-flex items-center justify-center rounded-full border border-burgundy/25 bg-cream px-5 py-2.5 text-sm font-medium text-burgundy transition hover:border-burgundy/50 hover:bg-burgundy/[0.04]"
          >
            Verzonden mails
          </Link>
          <Link
            href={adminPath("/outreach/templates")}
            className="inline-flex items-center justify-center rounded-full border border-burgundy/25 bg-cream px-5 py-2.5 text-sm font-medium text-burgundy transition hover:border-burgundy/50 hover:bg-burgundy/[0.04]"
          >
            Templates ({templates.length})
          </Link>
        </div>
      </div>

      {sendingDomainWarning ? (
        <p className="rounded-2xl border border-gold/40 bg-gold/[0.1] px-5 py-4 text-sm text-[#7A5A2B]">
          {sendingDomainWarning}
        </p>
      ) : null}

      {message ? (
        <p className="rounded-2xl border border-burgundy/20 bg-burgundy/[0.05] px-5 py-4 text-sm text-burgundy">
          {message}
        </p>
      ) : null}

      {showImport ? (
        <div className="space-y-3 rounded-2xl border border-border-subtle/80 bg-cream/60 p-5 shadow-[0_8px_30px_rgba(43,13,18,0.03)]">
          <p className="text-sm text-wine/70">
            Plak de inhoud van een prospect-CSV (kolommen: naam, categorie, adres,
            google maps, website, email, telefoon, rating, reviews). Bestaande zaken
            worden bijgewerkt; status en notities blijven staan.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm text-wine/70">
              Stad
              <input
                value={importCity}
                onChange={(event) => setImportCity(event.target.value)}
                className="ml-2 rounded-full border border-border-subtle bg-cream px-3.5 py-2 text-sm text-wine outline-none focus:border-burgundy/40"
              />
            </label>
            <span className="text-xs text-wine/50">
              Gebruikt als de CSV zelf geen stad-kolom heeft.
            </span>
          </div>
          <textarea
            value={csv}
            onChange={(event) => setCsv(event.target.value)}
            rows={8}
            placeholder='"naam","categorie","adres",…'
            className="w-full rounded-2xl border border-border-subtle bg-cream px-4 py-3 font-mono text-xs text-wine outline-none focus:border-burgundy/40"
          />
          <button
            type="button"
            onClick={handleImport}
            disabled={pending || !csv.trim()}
            className="inline-flex items-center justify-center rounded-full bg-burgundy px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-burgundy/90 disabled:opacity-50"
          >
            {pending ? "Bezig…" : "Importeer"}
          </button>
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {PIPELINE.map((p) => (
            <StageTile
              key={p.key}
              label={p.label}
              count={stages[p.key]}
              sub={
                p.key === "mailed"
                  ? `${pct(reached, stages.todo + reached)} bereikt`
                  : p.key === "replied"
                    ? `${pct(stages.replied + stages.won, reached)} reageerde`
                    : p.key === "won"
                      ? `${pct(stages.won, stages.replied + stages.won)} werd partner`
                      : undefined
              }
              tone={p.key === "won" ? "good" : undefined}
              on={filter === p.key}
              onClick={() => setFilter(filter === p.key ? "all" : p.key)}
            />
          ))}
          <StageTile
            label="Opvolgen"
            count={stages.followup}
            sub={`${FOLLOW_UP_DAYS}+ dagen stil`}
            tone="bad"
            on={filter === "followup"}
            onClick={() => setFilter(filter === "followup" ? "all" : "followup")}
          />
          <StageTile
            label="Bellen"
            count={stages.call}
            sub="geen e-mailadres"
            on={filter === "call"}
            onClick={() => setFilter(filter === "call" ? "all" : "call")}
          />
          <StageTile
            label="Afgevallen"
            count={stages.lost}
            sub="nee of bounce"
            tone="muted"
            on={filter === "lost"}
            onClick={() => setFilter(filter === "lost" ? "all" : "lost")}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip on={cityFilter === "all"} onClick={() => setCityFilter("all")}>
            Alle steden
          </Chip>
          {cities.map(([city, n]) => (
            <Chip key={city} on={cityFilter === city} onClick={() => setCityFilter(city)}>
              {city}
              <span className="ml-1 text-[11px] opacity-60">{n}</span>
            </Chip>
          ))}
        </div>
      </div>

      <div className="space-y-4 rounded-xl border border-border-subtle bg-beige/60 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Zoek op naam, e-mail of adres"
            className="w-full max-w-md rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm text-wine outline-none transition focus:border-burgundy/40 focus:ring-2 focus:ring-burgundy/10"
          />
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(event.target.value as "all" | VenueType)
              }
              className="rounded-full border border-border-subtle bg-cream px-3.5 py-2 text-sm text-wine outline-none focus:border-burgundy/40"
              aria-label="Filter op type zaak"
            >
              <option value="all">Alle types</option>
              {VENUE_TYPES.filter((type) => typeCounts.has(type)).map((type) => (
                <option key={type} value={type}>
                  {VENUE_TYPE_LABELS[type]} ({typeCounts.get(type)})
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className="rounded-full border border-border-subtle bg-cream px-3.5 py-2 text-sm text-wine outline-none focus:border-burgundy/40"
              aria-label="Sorteer"
            >
              {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                <option key={key} value={key}>
                  {SORT_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle/60 pt-4">
          <label className="flex items-center gap-2 text-sm text-wine/70">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleAll}
              className="h-4 w-4 accent-[#600D1E]"
            />
            Alles in filter ({selectable.length})
          </label>
          <select
            value={sendMode}
            onChange={(event) =>
              setSendMode(event.target.value as "template" | "custom")
            }
            className="rounded-full border border-border-subtle bg-cream px-3.5 py-2 text-sm text-wine outline-none focus:border-burgundy/40"
            aria-label="Wat versturen"
          >
            <option value="template">Een specifiek template</option>
            <option value="custom">Eigen mail</option>
          </select>
          {sendMode === "template" ? (
            <select
              value={bulkTemplateId}
              onChange={(event) => setBulkTemplateId(event.target.value)}
              className="rounded-full border border-border-subtle bg-cream px-3.5 py-2 text-sm text-wine outline-none focus:border-burgundy/40"
              aria-label="Kies template"
            >
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            onClick={handleSend}
            disabled={pending || selected.size === 0}
            className="inline-flex items-center justify-center rounded-full bg-burgundy px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-burgundy/90 disabled:opacity-40"
          >
            {pending ? "Bezig met versturen…" : `Verstuur naar ${selected.size}`}
          </button>
          <span className="text-xs text-wine/50">
            {filtered.length} van {prospects.length} zaken
          </span>
        </div>

        {sendMode === "custom" ? (
          <div className="border-t border-border-subtle/60 pt-4">
            <CustomMailFields
              subject={customSubject}
              body={customBody}
              onSubjectChange={setCustomSubject}
              onBodyChange={setCustomBody}
              previewProspect={previewProspect}
              disabled={pending}
            />
          </div>
        ) : null}
      </div>

      <OutreachFunnelPanel funnel={funnel} />

      <div className="divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-beige/60">
        {filtered.length === 0 ? (
          <p className="p-6 text-sm text-wine/60">
            –
          </p>
        ) : (
          filtered.map((row) => (
            <div
              key={row.id}
              className={`flex flex-col gap-3 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4 ${overdueDays(row, now) !== null ? "border-l-[3px] border-l-red-700" : ""}`}
            >
              <input
                type="checkbox"
                checked={selected.has(row.id)}
                onChange={() => toggle(row.id)}
                disabled={!row.email}
                aria-label={`Selecteer ${row.name}`}
                className="h-4 w-4 shrink-0 accent-[#600D1E] disabled:opacity-30"
              />
              <Link
                href={adminPath(`/outreach/${row.id}`)}
                className="min-w-0 flex-1"
              >
                <p className="truncate text-sm font-medium text-burgundy">
                  {row.name}
                </p>
                <p className="truncate text-xs text-wine/55">
                  {[row.category, row.email ?? "geen e-mail", row.city]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </Link>
              <div className="flex flex-wrap items-center gap-3 text-xs text-wine/60">
                {/* Outside the row Link on purpose — an anchor inside an anchor
                    is invalid and the browser would swallow one of the two. */}
                {row.mapsUrl ? (
                  <a
                    href={row.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`${row.name} op Google Maps`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border-subtle bg-cream px-2.5 py-1 text-xs text-wine/65 transition hover:border-burgundy/40 hover:text-burgundy"
                  >
                    <MapPinIcon />
                    Maps
                  </a>
                ) : null}
                <OutreachStatusPill status={row.status} />
                {overdueDays(row, now) !== null ? (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-800" title={`Laatst gemaild ${formatDate(row.lastSentAt)}`}>
                    opvolgen · {overdueDays(row, now)} dagen
                  </span>
                ) : (
                  <span className="text-wine/50" title="Laatst gemaild">
                    {formatDate(row.lastSentAt)}
                  </span>
                )}
                {row.openedCount > 0 ? (
                  <span className="text-burgundy" title="Geopende mails">
                    {row.openedCount}× open
                  </span>
                ) : null}
                {row.replyCount > 0 ? (
                  <span
                    className="rounded-full border border-gold/40 bg-gold/[0.12] px-2 py-0.5 font-medium text-[#7A5A2B]"
                    title="Geregistreerde antwoorden"
                  >
                    {row.replyCount}× antwoord
                  </span>
                ) : null}
                {row.bouncedCount > 0 ? (
                  <span className="text-red-700" title="Bounces">
                    bounce
                  </span>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
