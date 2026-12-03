"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { PartnerRow } from "@/lib/admin/partners-data";
import { deleteVenueAction } from "@/app/admin/(dashboard)/venues/actions";
import { adminPath } from "@/lib/admin-url";

type Show = "partners" | "all";
const TILE =
  "flex min-w-0 flex-col gap-1 rounded-xl border border-border-subtle bg-beige/60 p-4";
const fmt = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/Amsterdam",
  })
    .format(new Date(iso))
    .replace(".", "");
const stars = (n: number | null) =>
  n === null ? "–" : n.toFixed(1).replace(".", ",");

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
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

/** Weighted average over bars, by how many answered. */
function weighted(
  rows: PartnerRow[],
  value: (r: PartnerRow) => number | null,
  n: (r: PartnerRow) => number,
) {
  const used = rows.filter((r) => value(r) !== null && n(r) > 0);
  const total = used.reduce((s, r) => s + n(r), 0);
  return total
    ? used.reduce((s, r) => s + (value(r) ?? 0) * n(r), 0) / total
    : null;
}

export function PartnersView({ rows }: { rows: PartnerRow[] }) {
  const [show, setShow] = useState<Show>("partners");
  const [city, setCity] = useState("all");

  const pool = useMemo(
    () => rows.filter((r) => show === "all" || r.partner),
    [rows, show],
  );
  const cities = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of pool) m.set(r.city, (m.get(r.city) ?? 0) + 1);
    return [...m.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
  }, [pool]);
  const shown = useMemo(
    () =>
      pool
        .filter((r) => city === "all" || r.city === city)
        // Next Sunday first, then the most used, then never used.
        .sort(
          (a, b) =>
            (a.nextAt ?? "9").localeCompare(b.nextAt ?? "9") ||
            b.held - a.held ||
            a.name.localeCompare(b.name),
        ),
    [pool, city],
  );

  const scope = rows.filter((r) => city === "all" || r.city === city);
  const partners = scope.filter((r) => r.partner);
  const unused = partners.filter(
    (r) => r.held === 0 && r.upcoming === 0,
  ).length;
  const avgStars = weighted(
    scope,
    (r) => r.stars,
    (r) => r.rated,
  );
  const avgSpend = weighted(
    scope,
    (r) => r.spend,
    (r) => r.spendN,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-wine/45">
            Bars
          </p>
          <h1 className="font-serif text-3xl text-burgundy">Partners</h1>
        </div>
        <Link
          href={adminPath("/venues/new")}
          className="inline-flex justify-center rounded-full bg-burgundy px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-burgundy/90"
        >
          + Nieuwe bar
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Partners</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
            {partners.length}
          </p>
          <p
            className={`text-xs ${unused ? "text-amber-700" : "text-wine/60"}`}
          >
            {unused ? `${unused} nog nooit ingezet` : "allemaal ingezet"}
          </p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Gehouden</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
            {scope.reduce((n, r) => n + r.held, 0)}
          </p>
          <p className="text-xs text-wine/60">
            {scope.reduce((n, r) => n + r.guests, 0)} gasten ·{" "}
            {scope.reduce((n, r) => n + r.upcoming, 0)} gepland
          </p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Sterren van gasten</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
            {stars(avgStars)}
            {avgStars !== null ? (
              <span className="ml-1 text-lg text-amber-500">★</span>
            ) : null}
          </p>
          <p className="text-xs text-wine/60">
            {scope.reduce((n, r) => n + r.rated, 0)} beoordelingen
          </p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Besteed per gast</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
            {avgSpend === null ? "–" : `€${Math.round(avgSpend)}`}
          </p>
          <p className="text-xs text-wine/60">
            {scope.reduce((n, r) => n + r.spendN, 0)} antwoorden
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Chip on={show === "partners"} onClick={() => setShow("partners")}>
          Partners
        </Chip>
        <Chip on={show === "all"} onClick={() => setShow("all")}>
          Alle bars
        </Chip>
        <span className="mx-1 h-5 w-px bg-border-subtle" />
        <Chip on={city === "all"} onClick={() => setCity("all")}>
          Alle steden
        </Chip>
        {cities.map(([c, n]) => (
          <Chip key={c} on={city === c} onClick={() => setCity(c)}>
            {c}
            <span className="ml-1 text-[11px] opacity-60">{n}</span>
          </Chip>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-subtle bg-beige/50 px-6 py-12 text-center text-wine/60">
          –
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((r) => (
            <PartnerCard key={r.id} row={r} />
          ))}
        </div>
      )}
    </div>
  );
}

function PartnerCard({ row }: { row: PartnerRow }) {
  const href = adminPath(`/venues/${row.id}`);
  const never = row.held === 0 && row.upcoming === 0;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-beige/60 transition hover:border-burgundy/30">
      <Link href={href} className="flex gap-3 p-3">
        <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-wine/5">
          {row.imageUrl ? (
            <Image src={row.imageUrl} alt="" fill className="object-cover" sizes="80px" />
          ) : (
            <span className="flex h-full items-center justify-center font-serif text-2xl text-wine/25">{row.name.slice(0, 1)}</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-medium text-wine">{row.name}</span>
            {!row.partner ? (
              <span className="shrink-0 rounded-full bg-wine/[0.06] px-2 py-0.5 text-[11px] text-wine/60">
                geen partner
              </span>
            ) : null}
          </span>
          <span className="block truncate text-xs text-wine/55">
            {row.city}
            {row.area ? ` · ${row.area}` : ""}
          </span>
          <span className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
            {row.nextAt ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                {fmt(row.nextAt)}
                {row.upcomingGuests ? ` · ${row.upcomingGuests} gasten` : ""}
              </span>
            ) : never ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                nog nooit ingezet
              </span>
            ) : (
              <span className="rounded-full bg-wine/[0.06] px-2 py-0.5 text-wine/60">
                niets gepland
              </span>
            )}
            {row.lastAt ? (
              <span className="rounded-full bg-cream px-2 py-0.5 text-wine/60 ring-1 ring-wine/[0.08]">
                laatst {fmt(row.lastAt)}
              </span>
            ) : null}
          </span>
        </span>
      </Link>
      <Link
        href={href}
        className="grid grid-cols-4 border-t border-border-subtle text-center"
      >
        <Stat label="Gehouden" value={row.held} />
        <Stat
          label="Gasten"
          value={row.guests}
          sub={row.returning ? `${row.returning} terug` : undefined}
        />
        <Stat
          label="Sterren"
          value={row.stars === null ? "–" : `${stars(row.stars)}★`}
          sub={row.rated ? `${row.rated}×` : undefined}
          tone={row.stars !== null && row.stars < 4 ? "bad" : null}
        />
        <Stat
          label="Besteed"
          value={row.spend === null ? "–" : `€${row.spend}`}
          sub={row.spendN ? `${row.spendN}×` : undefined}
        />
      </Link>
      <details className="absolute right-2 top-2">
        <summary
          aria-label="Meer acties"
          className="flex h-7 w-7 cursor-pointer list-none items-center justify-center rounded-full text-wine/40 opacity-0 transition hover:bg-cream hover:text-burgundy group-hover:opacity-100 [&::-webkit-details-marker]:hidden"
        >
          …
        </summary>
        <div className="absolute right-0 z-20 mt-1 flex w-40 flex-col gap-1 rounded-xl border border-border-subtle bg-beige p-2 text-sm shadow-xl">
          <Link
            href={adminPath(`/venues/${row.id}/edit`)}
            className="rounded-lg px-3 py-2 text-wine hover:bg-cream"
          >
            Bewerken
          </Link>
          <form
            action={deleteVenueAction.bind(null, row.id)}
            onSubmit={(e) => {
              if (
                !confirm(
                  `Weet je zeker dat je "${row.name}" wilt verwijderen? De bar wordt losgekoppeld van zondagen.`,
                )
              )
                e.preventDefault();
            }}
          >
            <button
              type="submit"
              className="w-full rounded-lg px-3 py-2 text-left text-red-900 hover:bg-red-50"
            >
              Verwijderen
            </button>
          </form>
        </div>
      </details>
    </article>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: number | string;
  sub?: string;
  tone?: "bad" | null;
}) {
  return (
    <span className="border-r border-border-subtle px-2 py-2 last:border-0">
      <span className="block text-[10px] uppercase tracking-[0.08em] text-wine/45">
        {label}
      </span>
      <span
        className={`block font-serif text-lg leading-tight tabular-nums ${tone === "bad" ? "text-red-700" : "text-burgundy"}`}
      >
        {value}
      </span>
      <span className="block h-3.5 text-[10px] text-wine/45">{sub ?? ""}</span>
    </span>
  );
}
