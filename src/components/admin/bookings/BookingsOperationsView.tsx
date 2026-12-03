"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminBookingRow, AdminBookingsPageData } from "@/lib/admin-bookings-types";
import { BookingDetailDrawer } from "@/components/admin/bookings/BookingDetailDrawer";
import { BookingStatusPill } from "@/components/admin/bookings/BookingStatusPills";
import { GuestAvatar } from "@/components/admin/GuestAvatar";
import { ageFromBirthDate } from "@/lib/member-onboarding";
import { matchesBookingStatusFilter } from "@/lib/booking-lifecycle";

type StatusFilter = "paid" | "moved" | "cancelled" | "pending" | "all";
type Timing = "all" | "upcoming" | "past";

const STATUSES: { id: StatusFilter; label: string }[] = [
  { id: "paid", label: "Betaald" },
  { id: "moved", label: "Verplaatst" },
  { id: "cancelled", label: "Geannuleerd" },
  { id: "pending", label: "Openstaand" },
  { id: "all", label: "Alles" },
];
const TIMINGS: { id: Timing; label: string }[] = [
  { id: "all", label: "Alle zondagen" },
  { id: "upcoming", label: "Komend" },
  { id: "past", label: "Geweest" },
];

const TZ = "Europe/Amsterdam";
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const addDays = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const euro = (cents: number) => `€${(cents / 100).toLocaleString("nl-NL", { maximumFractionDigits: 0 })}`;
const fmtDay = (day: string) =>
  new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const fmtSunday = (iso: string) => new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: TZ }).format(new Date(iso));
const fmtTime = (iso: string) => new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));

const seatsLabel = (n: number) => `${n} ${n === 1 ? "plek" : "plekken"}`;

/** A new sale: paid, not made by moving another booking, money or a member's own seat. */
const isSale = (r: AdminBookingRow) => r.paymentStatus === "paid" && !r.movedIn && (r.amountCents > 0 || r.isMember);

const TAG = {
  lid: "bg-burgundy/[0.08] text-burgundy",
  terug: "bg-emerald-50 text-emerald-800",
  nieuw: "bg-amber-50 text-amber-800",
} as const;
const tagOf = (r: AdminBookingRow): keyof typeof TAG => (r.isMember ? "lid" : r.isReturningGuest ? "terug" : "nieuw");

const TILE = "flex min-w-0 flex-col gap-1 rounded-xl border border-border-subtle bg-beige/60 p-4";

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

function Delta({ now, was }: { now: number; was: number }) {
  if (now === was) return <span className="text-wine/50">gelijk aan de week ervoor</span>;
  return (
    <span className={now > was ? "text-emerald-700" : "text-red-700"}>
      {now > was ? "▲" : "▼"} was {was}
    </span>
  );
}

export function BookingsOperationsView({ data }: { data: AdminBookingsPageData }) {
  const [status, setStatus] = useState<StatusFilter>("paid");
  const [timing, setTiming] = useState<Timing>("all");
  const [city, setCity] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const router = useRouter();
  const selected = selectedId ? (data.bookings.find((r) => r.id === selectedId) ?? null) : null;
  const today = data.today;

  // Tiles: new sales by the day they were made.
  const tiles = useMemo(() => {
    const sales = data.bookings.filter(isSale);
    const within = (from: number, to: number) =>
      sales.filter((r) => {
        const d = dayOf(r.createdAt);
        return d > addDays(today, -from) && d <= addDays(today, -to);
      });
    const seats = (rows: AdminBookingRow[]) => rows.reduce((n, r) => n + r.seats, 0);
    const cents = (rows: AdminBookingRow[]) => rows.reduce((n, r) => n + r.amountCents, 0);
    const week = within(7, 0);
    const prevWeek = within(14, 7);
    const todayRows = within(1, 0);
    const late = data.bookings.filter((r) => r.cancelledLateAt && dayOf(r.event.startsAt) >= today);
    return {
      todaySeats: seats(todayRows),
      todayBookings: todayRows.length,
      weekSeats: seats(week),
      prevWeekSeats: seats(prevWeek),
      weekCents: cents(week),
      prevWeekCents: cents(prevWeek),
      lateSeats: seats(late),
      lateSundays: new Set(late.map((r) => r.event.id)).size,
    };
  }, [data.bookings, today]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^mt-?/, "");
    return data.bookings.filter((r) => {
      if (status !== "all" && !matchesBookingStatusFilter({ paymentStatus: r.paymentStatus, lifecycleStatus: r.lifecycleStatus }, status)) return false;
      if (city !== "all" && r.event.city !== city) return false;
      const sunday = dayOf(r.event.startsAt);
      if (timing === "upcoming" && sunday < today) return false;
      if (timing === "past" && sunday >= today) return false;
      if (q && ![r.email, r.customerName ?? "", r.reservationCode.toLowerCase(), r.event.city].some((v) => v.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [data.bookings, status, city, timing, search, today]);

  const days = useMemo(() => {
    const groups: { day: string; rows: AdminBookingRow[] }[] = [];
    for (const r of filtered) {
      const day = dayOf(r.createdAt);
      const last = groups[groups.length - 1];
      if (last?.day === day) last.rows.push(r);
      else groups.push({ day, rows: [r] });
    }
    return groups;
  }, [filtered]);

  const dayLabel = (day: string) => (day === today ? "Vandaag" : day === addDays(today, -1) ? "Gisteren" : fmtDay(day));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-wine/45">Zondagen</p>
        <h1 className="font-serif text-3xl text-burgundy">Boekingen</h1>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Vandaag geboekt</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{tiles.todaySeats}</p>
          <p className="text-xs text-wine/60">
            {tiles.todayBookings} {tiles.todayBookings === 1 ? "boeking" : "boekingen"}
          </p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Plekken, laatste 7 dagen</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{tiles.weekSeats}</p>
          <p className="text-xs">
            <Delta now={tiles.weekSeats} was={tiles.prevWeekSeats} />
          </p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Omzet, laatste 7 dagen</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{euro(tiles.weekCents)}</p>
          <p className="text-xs">
            {tiles.weekCents === tiles.prevWeekCents ? (
              <span className="text-wine/50">gelijk aan de week ervoor</span>
            ) : (
              <span className={tiles.weekCents > tiles.prevWeekCents ? "text-emerald-700" : "text-red-700"}>
                {tiles.weekCents > tiles.prevWeekCents ? "▲" : "▼"} was {euro(tiles.prevWeekCents)}
              </span>
            )}
          </p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Afgezegd, komende zondagen</p>
          <p className={`font-serif text-3xl leading-tight tabular-nums ${tiles.lateSeats ? "text-amber-700" : "text-burgundy"}`}>{tiles.lateSeats}</p>
          <p className="text-xs text-wine/60">
            {tiles.lateSundays ? `op ${tiles.lateSundays} ${tiles.lateSundays === 1 ? "zondag" : "zondagen"}` : "–"}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {STATUSES.map((s) => (
            <Chip key={s.id} on={status === s.id} onClick={() => setStatus(s.id)}>
              {s.label}
            </Chip>
          ))}
          <span className="mx-1 h-5 w-px bg-border-subtle" />
          {TIMINGS.map((t) => (
            <Chip key={t.id} on={timing === t.id} onClick={() => setTiming(t.id)}>
              {t.label}
            </Chip>
          ))}
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Zoek op naam, e-mail of code"
            className="w-full max-w-xs rounded-full border border-border-subtle bg-cream px-4 py-2 text-sm text-wine outline-none focus:border-burgundy/40 lg:ml-auto"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Chip on={city === "all"} onClick={() => setCity("all")}>
            Alle steden
          </Chip>
          {data.cities.map((c) => (
            <Chip key={c} on={city === c} onClick={() => setCity(c)}>
              {c}
            </Chip>
          ))}
        </div>
      </div>

      {days.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-subtle bg-beige/50 px-6 py-12 text-center text-wine/60">–</p>
      ) : (
        <div className="space-y-5">
          {days.map((g) => {
            const sales = g.rows.filter(isSale);
            return (
              <section key={g.day}>
                <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                  <h2 className="font-serif text-xl capitalize text-burgundy">{dayLabel(g.day)}</h2>
                  <p className="text-xs tabular-nums text-wine/55">
                    {g.rows.length} {g.rows.length === 1 ? "boeking" : "boekingen"}
                    {sales.length ? ` · ${seatsLabel(sales.reduce((n, r) => n + r.seats, 0))} · ${euro(sales.reduce((n, r) => n + r.amountCents, 0))}` : ""}
                  </p>
                </div>
                <ul className="divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-beige/60">
                  {g.rows.map((r) => (
                    <BookingLine key={r.id} row={r} onSelect={() => setSelectedId(r.id)} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <BookingDetailDrawer
        booking={selected}
        allBookings={data.bookings}
        stripeDashboardBase={data.stripeDashboardBase}
        onClose={() => setSelectedId(null)}
        onBookingUpdated={() => router.refresh()}
      />
    </div>
  );
}

function BookingLine({ row, onSelect }: { row: AdminBookingRow; onSelect: () => void }) {
  const name = row.customerName?.trim() || row.email;
  const tag = tagOf(row);
  const age = ageFromBirthDate(row.birthDate);
  const special = row.cancelledLateAt ? "afgezegd" : row.bookingStatus === "confirmed" || row.bookingStatus === "completed" ? null : row.bookingStatus;
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-left text-sm transition hover:bg-cream/70 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_3.5rem_4.5rem_6.5rem_3rem]"
      >
        <span className="flex min-w-0 items-center gap-3">
          <GuestAvatar name={name} photoUrl={row.photoUrl} size={32} />
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate font-medium text-wine">{name}</span>
              {row.paymentStatus === "paid" ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${TAG[tag]}`}>{tag}</span> : null}
            </span>
            <span className="block truncate text-xs text-wine/50">
              {age !== null ? `${age} jaar · ` : ""}
              {row.reservationCode}
            </span>
          </span>
        </span>
        <span className="hidden min-w-0 md:block">
          <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-cream px-2.5 py-0.5 text-xs text-wine/80 ring-1 ring-wine/[0.08]">
            {row.event.city} · {fmtSunday(row.event.startsAt)}
          </span>
          {row.transferDestination ? (
            <span className="ml-1 text-xs text-orange-800">
              → {row.transferDestination.city} {fmtSunday(row.transferDestination.startsAt)}
            </span>
          ) : null}
        </span>
        <span className="hidden text-right tabular-nums text-wine/70 md:block">{row.seats > 1 ? `×${row.seats}` : ""}</span>
        <span className="text-right tabular-nums text-wine">{row.isMember && row.amountCents === 0 ? <span className="text-burgundy/70">lid</span> : euro(row.amountCents)}</span>
        <span className="hidden justify-end md:flex">
          {special === "afgezegd" ? (
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">Afgezegd</span>
          ) : special ? (
            <BookingStatusPill status={special} />
          ) : null}
        </span>
        <span className="hidden text-right text-xs tabular-nums text-wine/45 md:block">{fmtTime(row.createdAt)}</span>
      </button>
    </li>
  );
}
