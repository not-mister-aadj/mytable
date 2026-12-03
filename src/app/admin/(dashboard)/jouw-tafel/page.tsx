import Link from "next/link";
import { headers } from "next/headers";
import { DirtyForm } from "@/components/admin/DirtyForm";
import { FormatTabs } from "@/components/admin/FormatTabs";
import { isDbConfigured } from "@/db/index";
import { jouwTafelTablePath } from "@/i18n/config";
import { requireAdmin } from "@/lib/admin-auth";
import { adminPath, resolveHostname } from "@/lib/admin-url";
import { QUIZ_CITIES } from "@/lib/jouw-tafel/logic";
import { loadSeriesAdminData, type SeriesTableRow } from "@/lib/jouw-tafel/series-server";
import {
  addPauseAction,
  deletePauseAction,
  generateNowAction,
  removeTableAction,
  saveSeriesAction,
  saveTableAction,
} from "./actions";

const inline =
  "rounded-md border border-transparent bg-transparent px-1 py-0.5 tabular-nums text-wine outline-none hover:border-border-subtle focus:border-burgundy/40 focus:bg-cream";
const field =
  "rounded-full border border-border-subtle bg-cream px-3.5 py-2 text-sm text-wine outline-none focus:border-burgundy/40";
const button =
  "rounded-full bg-burgundy px-4 py-2 text-xs font-semibold uppercase tracking-[0.1em] text-cream transition hover:bg-wine";
const ghostButton =
  "rounded-full border border-border-subtle px-3.5 py-2 text-xs font-semibold text-wine/70 transition hover:border-burgundy/40 hover:text-burgundy";

function formatDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y!, m! - 1, d!, 12)),
  );
}

function formatMoment(iso: string) {
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Amsterdam",
  }).format(new Date(iso));
}

/** Whole days from now to a date (YYYY-MM-DD). */
function daysTo(iso: string) {
  return Math.round((new Date(`${iso}T12:00:00Z`).getTime() - Date.now()) / 86_400_000);
}

function status(row: SeriesTableRow): string {
  if (row.comingSoon) return "Binnenkort";
  if (row.membersOnlyUntil && new Date(row.membersOnlyUntil).getTime() > Date.now()) {
    return `Open voor leden tot ${formatMoment(row.membersOnlyUntil)}`;
  }
  if (row.spotsSold >= row.capacity) return "Vol";
  return row.closedEmpty ? "Gesloten (geen boekingen)" : "Open";
}

export default async function AdminJouwTafelPage() {
  await requireAdmin();
  if (!isDbConfigured()) return <p>Database niet geconfigureerd.</p>;

  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3001";
  const hostname = resolveHostname(host) ?? host.split(":")[0].toLowerCase();

  const data = await loadSeriesAdminData();
  const attention = data.tables.filter((t) => t.needsAttention);
  const freeCities = QUIZ_CITIES.filter((c) => !data.series.some((s) => s.city === c));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-wine/45">Zondagen</p>
        <h1 className="font-serif text-3xl text-burgundy">Planning</h1>
      </div>
      <FormatTabs active="jouw-tafel" hostname={hostname} />

      {attention.length > 0 ? (
        <section>
          <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.12em] text-wine/50">Aandacht nodig</h2>
          <ul className="divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-beige/60">
            {attention.map((t) => {
              const days = daysTo(t.date);
              const urgent = days <= 7;
              return (
                <li key={t.id}>
                  <Link
                    href={adminPath(`/jouw-tafel/${t.id}`, hostname)}
                    className={`flex items-center gap-3 border-l-[3px] px-4 py-2.5 text-sm transition hover:bg-cream/70 ${urgent ? "border-l-red-700" : "border-l-amber-500"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-wine">Bar kiezen voor {t.city}</span>
                      <span className="ml-2 text-wine/55">
                        {formatDate(t.date)} · {t.spotsSold}/{t.capacity} geboekt
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${urgent ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"}`}>
                      over {days} {days === 1 ? "dag" : "dagen"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section>
        <div className="mb-2 flex items-center justify-between gap-3 px-1">
          <h2 className="font-serif text-xl text-burgundy">Komende tafels</h2>
          <form action={generateNowAction}>
            <button type="submit" className={ghostButton}>
              Nu aanvullen
            </button>
          </form>
        </div>
        {data.tables.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border-subtle bg-beige/50 px-6 py-10 text-center text-wine/60">–</p>
        ) : (
          <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-beige/60">
            {data.tables.map((t) => {
              const st = status(t);
              const pct = t.capacity > 0 ? Math.min(100, Math.round((t.spotsSold / t.capacity) * 100)) : 0;
              return (
                <li
                  key={t.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-sm md:grid-cols-[8.5rem_6.5rem_minmax(0,1fr)_minmax(10rem,13rem)_auto]"
                >
                  <a href={jouwTafelTablePath("nl", t.slug)} target="_blank" rel="noreferrer" className="font-medium tabular-nums text-wine hover:underline">
                    {formatDate(t.date)}
                    {t.seriesId ? null : <span className="ml-1.5 text-xs font-normal text-wine/45">los</span>}
                  </a>
                  <span className="hidden text-wine md:block">{t.city}</span>
                  <span className="hidden min-w-0 items-center gap-2 md:flex">
                    <span className={`truncate ${t.venueNames.length ? "text-wine/70" : "font-medium text-amber-700"}`}>
                      {t.venueNames.length ? t.venueNames.join(" · ") : "Geen bar"}
                    </span>
                    {st !== "Open" ? (
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${st === "Vol" ? "bg-emerald-50 text-emerald-800" : "bg-wine/[0.06] text-wine/65"}`}>{st}</span>
                    ) : null}
                  </span>
                  <DirtyForm action={saveTableAction} className="hidden items-center gap-2 md:flex">
                    <input type="hidden" name="id" value={t.id} />
                    <span className="h-1.5 w-16 overflow-hidden rounded-full bg-wine/10">
                      <span className={`block h-full rounded-full ${pct >= 100 ? "bg-emerald-600" : "bg-burgundy/70"}`} style={{ width: `${pct}%` }} />
                    </span>
                    <span className="tabular-nums text-wine/70">{t.spotsSold}/</span>
                    <input
                      type="number"
                      name="capacity"
                      min={Math.max(1, t.spotsSold)}
                      max={100}
                      defaultValue={t.capacity}
                      className="w-14 rounded-md border border-transparent bg-transparent px-1 py-0.5 tabular-nums text-wine outline-none hover:border-border-subtle focus:border-burgundy/40 focus:bg-cream"
                      aria-label={`Maximale capaciteit ${t.city} ${t.date}`}
                    />
                  </DirtyForm>
                  <span className="flex items-center justify-end gap-1">
                    <Link href={adminPath(`/jouw-tafel/${t.id}`, hostname)} className={ghostButton}>
                      Indelen
                    </Link>
                    {t.spotsSold === 0 ? (
                      <form action={removeTableAction}>
                        <input type="hidden" name="id" value={t.id} />
                        <button type="submit" title="Verwijder datum" aria-label="Verwijder datum" className="rounded-full px-2.5 py-1.5 text-wine/40 transition hover:bg-red-50 hover:text-red-900">
                          ✕
                        </button>
                      </form>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 px-1 font-serif text-xl text-burgundy">Reeksen</h2>
        <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-beige/60">
          {data.series.map((s) => (
            <li key={s.id} className="px-4 py-2.5">
              <DirtyForm action={saveSeriesAction} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-wine/60">
                <input type="hidden" name="id" value={s.id} />
                <input type="hidden" name="city" value={s.city} />
                <span className={`w-28 font-medium ${s.active ? "text-wine" : "text-wine/40"}`}>{s.city}</span>
                <label>
                  vanaf <input type="date" name="firstDate" defaultValue={s.firstDate} className={inline} />
                </label>
                <label>
                  om de <input type="number" name="intervalWeeks" min={1} max={12} defaultValue={s.intervalWeeks} className={`${inline} w-12`} /> weken
                </label>
                <label>
                  om <input type="time" name="startTime" defaultValue={s.startTime} className={inline} />
                </label>
                <label>
                  max <input type="number" name="defaultCapacity" min={1} max={100} defaultValue={s.defaultCapacity} className={`${inline} w-14`} />
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" name="active" defaultChecked={s.active} className="accent-burgundy" /> aan
                </label>
              </DirtyForm>
            </li>
          ))}
          <li className="bg-cream/40 px-4 py-2.5">
            <form action={saveSeriesAction} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-28 font-medium text-wine/60">Nieuwe reeks</span>
              {freeCities.length > 0 ? (
                <select name="city" className={field} defaultValue={freeCities[0]} aria-label="Stad">
                  {freeCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : (
                <input name="city" placeholder="Stad" className={field} aria-label="Stad" />
              )}
              <input type="date" name="firstDate" className={field} aria-label="Eerste zondag" required />
              <input type="number" name="intervalWeeks" min={1} max={12} defaultValue={4} className={`${field} w-16`} aria-label="Om de zoveel weken" />
              <input type="time" name="startTime" defaultValue="14:00" className={field} aria-label="Starttijd" />
              <input type="number" name="defaultCapacity" min={1} max={100} defaultValue={20} className={`${field} w-20`} aria-label="Maximale capaciteit" />
              <input type="hidden" name="active" value="on" />
              <button type="submit" className={button}>
                Toevoegen
              </button>
            </form>
          </li>
        </ul>
      </section>

      <section>
        <h2 className="mb-2 px-1 font-serif text-xl text-burgundy">Pauzes</h2>
        <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-beige/60 text-sm">
          {data.pauses.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="flex-1 text-wine">
                {formatDate(p.startsOn)} t/m {formatDate(p.endsOn)}
                {p.label ? <span className="text-wine/55"> · {p.label}</span> : null}
              </span>
              <form action={deletePauseAction}>
                <input type="hidden" name="id" value={p.id} />
                <button type="submit" title="Verwijder pauze" aria-label="Verwijder pauze" className="rounded-full px-2.5 py-1.5 text-wine/40 transition hover:bg-red-50 hover:text-red-900">
                  ✕
                </button>
              </form>
            </li>
          ))}
          <li className="bg-cream/40 px-4 py-2.5">
            <form action={addPauseAction} className="flex flex-wrap items-center gap-2">
              <input type="date" name="startsOn" className={field} aria-label="Van" required />
              <input type="date" name="endsOn" className={field} aria-label="Tot en met" required />
              <input name="label" placeholder="Bijvoorbeeld zomer" className={field} aria-label="Omschrijving" />
              <button type="submit" className={button}>
                Pauze toevoegen
              </button>
            </form>
          </li>
        </ul>
      </section>
    </div>
  );
}
