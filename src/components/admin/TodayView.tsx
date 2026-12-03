import Link from "next/link";
import type { TodayData, TodoItem, TodoKind } from "@/lib/admin/today-data";
import { EMAIL_DAY_LIMIT, EMAIL_DAY_WARN } from "@/lib/email/volume";
import { dismissTodoAction, restoreTodoAction } from "@/app/admin/(dashboard)/today-actions";
import { SundayCard, SundayLine } from "@/components/admin/SundayCard";
import { GuestAvatar } from "@/components/admin/GuestAvatar";

/** The page body, apart so a local preview can show it with live data. */
export function TodayView({
  data,
  volume,
  href,
  eventHref,
}: {
  data: TodayData;
  volume: { day: string; count: number }[];
  href: (path: string) => string;
  eventHref: (id: string, tab?: string) => string;
}) {
  const busy = volume.filter((v) => v.count >= EMAIL_DAY_WARN);
  const todayLabel = new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Amsterdam",
  }).format(new Date());
  const thisWeek = data.sundays.filter((s) => s.daysUntil <= 7);
  const later = data.sundays.filter((s) => s.daysUntil > 7);
  const todos = [...data.todos].sort((a, b) => URGENCY_ORDER[urgencyOf(a)] - URGENCY_ORDER[urgencyOf(b)] || (a.sunday?.daysUntil ?? 99) - (b.sunday?.daysUntil ?? 99));

  return (
    <div className="space-y-10">
      <header>
        <p className="text-sm capitalize text-wine/55">{todayLabel}</p>
        <h1 className="mt-1 font-serif text-3xl text-burgundy">Vandaag</h1>
      </header>

      {busy.length > 0 ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {busy
            .map(
              (v, i) =>
                `${i === 0 && v.day === volume[0]?.day ? "Vandaag" : "Morgen"} ${v.count} mails · Resend-limiet ${EMAIL_DAY_LIMIT} per dag`,
            )
            .join(" · ")}
        </p>
      ) : null}

      <Tiles data={data} mailsToday={volume[0]?.count ?? null} />

      <section aria-labelledby="todo-title">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="todo-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">
            Te doen{todos.length ? <span className="ml-1.5 text-wine/35">{todos.length}</span> : null}
          </h2>
          <UrgencyLegend />
        </div>
        {todos.length === 0 ? (
          <p className="mt-3 rounded-xl border border-border-subtle bg-beige/60 px-4 py-4 text-sm text-wine/65">
            Niets dat nu aandacht nodig heeft.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-beige/60">
            {todos.map((todo) => (
              <TodoRow key={todo.key} todo={todo} />
            ))}
          </ul>
        )}
        {data.dismissed.length > 0 ? <DismissedTodos todos={data.dismissed} /> : null}
      </section>

      <section aria-labelledby="week-title">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="week-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">
            Deze week
          </h2>
          <Link href={href("/events")} className="text-sm text-burgundy hover:underline">
            Alle zondagen
          </Link>
        </div>
        {thisWeek.length === 0 ? (
          <p className="mt-3 text-sm text-wine/60">Geen zondag deze week.</p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {thisWeek.map((sunday) => (
              <SundayCard key={sunday.id} sunday={sunday} href={eventHref(sunday.id)} />
            ))}
          </div>
        )}
      </section>

      {later.length > 0 ? (
        <section aria-labelledby="later-title">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="later-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">
              Later
            </h2>
            <span className="text-xs text-wine/45">tempo = plekken per dag, laatste 14 dagen</span>
          </div>
          <div className="mt-3 overflow-x-auto rounded-xl border border-border-subtle bg-beige/60">
            <div className="min-w-[720px]">
              {later.map((sunday) => (
                <SundayLine key={sunday.id} sunday={sunday} href={eventHref(sunday.id)} />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="recent-title">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="recent-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">
            Laatste boekingen
          </h2>
          <Link href={href("/bookings")} className="text-sm text-burgundy hover:underline">
            Alle boekingen
          </Link>
        </div>
        <RecentBookings bookings={data.recentBookings} days={data.bookedDays} customerHref={(id) => href(`/customers/${id}`)} />
      </section>
    </div>
  );
}

const euro = (cents: number) => `€${Math.round(cents / 100).toLocaleString("nl-NL")}`;
const card = "flex min-w-0 flex-col gap-1 rounded-xl border border-border-subtle bg-beige/60 p-4";

function Tiles({ data, mailsToday }: { data: TodayData; mailsToday: number | null }) {
  const week = data.sundays.filter((s) => s.daysUntil <= 7);
  const weekSold = week.reduce((n, s) => n + s.seatsSold, 0);
  const weekCap = week.reduce((n, s) => n + s.capacity, 0);
  const days = data.bookedDays;
  const today = days[days.length - 1];
  const sevenSeats = days.reduce((n, d) => n + d.seats, 0);
  const sevenRevenue = days.reduce((n, d) => n + d.revenueCents, 0);
  const maxDay = Math.max(1, ...days.map((d) => d.seats));
  const m = data.month;
  const monthPct = m.targetCents ? Math.min(100, Math.round((m.revenueCents / m.targetCents) * 100)) : null;
  const reached = m.targetCents !== null && m.revenueCents >= m.targetCents;
  const mailPct = mailsToday === null ? 0 : Math.min(100, (mailsToday / EMAIL_DAY_LIMIT) * 100);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className={card}>
        <p className="text-xs font-medium text-wine/55">Deze week</p>
        <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
          {weekSold}
          <span className="text-lg text-wine/45">/{weekCap}</span>
        </p>
        <Bar pct={weekCap ? (weekSold / weekCap) * 100 : 0} good={weekCap > 0 && weekSold >= weekCap} />
        <p className="text-xs text-wine/60">
          {week.length} {week.length === 1 ? "zondag" : "zondagen"}
          {weekCap > weekSold ? ` · ${weekCap - weekSold} open` : ""}
        </p>
      </div>

      <div className={card}>
        <p className="text-xs font-medium text-wine/55">Geboekt vandaag</p>
        <div className="flex items-end justify-between gap-2">
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{today?.seats ?? 0}</p>
          <span className="mb-1.5 flex h-7 w-24 items-end gap-[3px]" aria-hidden>
            {days.map((d, i) => (
              <span
                key={d.day}
                title={`${dayName(d.day)}: ${d.seats} plekken`}
                className={`flex-1 rounded-t-[2px] ${i === days.length - 1 ? "bg-burgundy" : "bg-burgundy/30"}`}
                style={{ height: `${(d.seats / maxDay) * 100}%`, minHeight: d.seats > 0 ? 2 : 1 }}
              />
            ))}
          </span>
        </div>
        <p className="text-xs text-wine/60">
          {sevenSeats} plekken · {euro(sevenRevenue)} in 7 dagen
        </p>
      </div>

      <div className={card}>
        <p className="text-xs font-medium capitalize text-wine/55">Doel {m.label}</p>
        <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">
          {euro(m.revenueCents)}
          {m.targetCents !== null ? <span className="text-lg text-wine/45">/{euro(m.targetCents)}</span> : null}
        </p>
        {monthPct !== null ? <Bar pct={monthPct} good={reached} /> : null}
        <p className="text-xs text-wine/60">
          {reached ? "Doel gehaald" : m.targetCents !== null ? `Nog ${euro(m.targetCents - m.revenueCents)}` : "Geen doel"} · {m.seats} plekken
        </p>
      </div>

      <div className={card}>
        <p className="text-xs font-medium text-wine/55">Mails vandaag</p>
        <p className={`font-serif text-3xl leading-tight tabular-nums ${mailsToday !== null && mailsToday >= EMAIL_DAY_WARN ? "text-red-700" : "text-burgundy"}`}>
          {mailsToday ?? "–"}
          <span className="text-lg text-wine/45">/{EMAIL_DAY_LIMIT}</span>
        </p>
        <Bar pct={mailPct} bad={mailsToday !== null && mailsToday >= EMAIL_DAY_WARN} />
        <p className="text-xs text-wine/60">Resend-limiet per dag</p>
      </div>
    </div>
  );
}

function Bar({ pct, good, bad }: { pct: number; good?: boolean; bad?: boolean }) {
  return (
    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-wine/10">
      <span className={`block h-full rounded-full ${bad ? "bg-red-700" : good ? "bg-emerald-600" : "bg-burgundy/70"}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(iso));
}

function dayName(day: string): string {
  return new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

function relative(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} u`;
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(iso));
}

type Urgency = "now" | "next" | "later";
const URGENCY_ORDER: Record<Urgency, number> = { now: 0, next: 1, later: 2 };
const URGENCY: Record<Urgency, { bar: string; icon: string; label: string }> = {
  now: { bar: "bg-red-600", icon: "bg-red-50 text-red-700", label: "deze week" },
  next: { bar: "bg-amber-500", icon: "bg-amber-50 text-amber-700", label: "volgende week" },
  later: { bar: "bg-wine/20", icon: "bg-wine/[0.05] text-wine/55", label: "later" },
};

/** By the Sunday it is about: this week, next week, later. Without a Sunday, by how pressing it is. */
function urgencyOf(todo: TodoItem): Urgency {
  if (todo.sunday) return todo.sunday.daysUntil <= 7 ? "now" : todo.sunday.daysUntil <= 14 ? "next" : "later";
  return todo.tone === "urgent" ? "now" : todo.tone === "soon" ? "next" : "later";
}

function UrgencyLegend() {
  return (
    <span className="flex items-center gap-3 text-xs text-wine/50">
      {(["now", "next", "later"] as const).map((u) => (
        <span key={u} className="flex items-center gap-1.5">
          <span className={`h-2.5 w-1 rounded-full ${URGENCY[u].bar}`} />
          {URGENCY[u].label}
        </span>
      ))}
    </span>
  );
}

const ICON: Record<TodoKind, string> = {
  location: "M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  saturday: "M4 6h16v12H4zM4 7l8 6 8-6",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  questions: "M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01",
  full: "M5 12.5l4.5 4.5L19 7.5",
  notify: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 20a2 2 0 0 0 4 0",
  pending: "M3 7h18v10H3zM3 10h18",
  draft: "M12 8v5M12 16.5v.01M10.3 3.9 2.5 17.5A2 2 0 0 0 4.2 20.5h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
  report: "M5 21V4h11l-1.5 4L16 12H5",
};

function TodoRow({ todo }: { todo: TodoItem }) {
  const u = URGENCY[urgencyOf(todo)];
  return (
    <li className="relative flex items-start transition hover:bg-cream/70">
      <span className={`absolute inset-y-0 left-0 w-1 ${u.bar}`} aria-hidden />
      <Link href={todo.href} className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-5">
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${u.icon}`} aria-hidden>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            <path d={ICON[todo.kind]} />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-wine">{todo.title}</span>
            {todo.sunday ? (
              <span className="rounded-full bg-cream px-2 py-0.5 text-[11px] text-wine/70 ring-1 ring-wine/[0.08]" title={todo.sunday.label}>
                {todo.sunday.daysUntil <= 0 ? "vandaag" : todo.sunday.daysUntil === 1 ? "morgen" : `over ${todo.sunday.daysUntil} dagen`}
              </span>
            ) : null}
          </span>
          <span className="block text-sm text-wine/60">{todo.detail}</span>
        </span>
        <span className="mt-1 shrink-0 text-xs tabular-nums text-wine/40">{shortDate(todo.since)}</span>
      </Link>
      <form action={dismissTodoAction.bind(null, todo.key, todo.detail)}>
        <button type="submit" aria-label="Wegklikken" title="Wegklikken" className="px-4 py-3 text-lg leading-none text-wine/30 hover:text-burgundy">
          ×
        </button>
      </form>
    </li>
  );
}

function DismissedTodos({ todos }: { todos: TodoItem[] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-wine/50 hover:text-burgundy">{todos.length} weggeklikt</summary>
      <ul className="mt-2 divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-beige/40">
        {todos.map((todo) => (
          <li key={todo.key} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate text-wine/60">{todo.title}</span>
            <form action={restoreTodoAction.bind(null, todo.key)}>
              <button type="submit" className="text-burgundy hover:underline">
                Terugzetten
              </button>
            </form>
          </li>
        ))}
      </ul>
    </details>
  );
}

const TAG: Record<TodayData["recentBookings"][number]["tag"], string> = {
  nieuw: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  terug: "bg-amber-50 text-amber-800 ring-amber-200",
  lid: "bg-burgundy/[0.07] text-burgundy ring-burgundy/20",
};

function RecentBookings({ bookings, days, customerHref }: { bookings: TodayData["recentBookings"]; days: TodayData["bookedDays"]; customerHref: (id: string) => string }) {
  // The last of the booked days is today (Amsterdam), the one before it yesterday.
  const todayKey = days[days.length - 1]?.day;
  const yesterdayKey = days[days.length - 2]?.day;
  const groups: { label: string; rows: typeof bookings }[] = [];
  for (const b of bookings) {
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date(b.createdAt));
    const label = key === todayKey ? "Vandaag" : key === yesterdayKey ? "Gisteren" : "Eerder";
    const last = groups[groups.length - 1];
    if (last?.label === label) last.rows.push(b);
    else groups.push({ label, rows: [b] });
  }
  if (bookings.length === 0) return <p className="mt-3 text-sm text-wine/60">–</p>;
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-border-subtle bg-beige/60 text-sm">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="border-b border-border-subtle bg-wine/[0.03] px-4 py-1.5 text-xs font-medium text-wine/55">
            {g.label} <span className="text-wine/35">{g.rows.length}</span>
          </p>
          <ul className="divide-y divide-border-subtle">
            {g.rows.map((b) => {
              const row = (
                <>
                  <GuestAvatar name={b.name} photoUrl={b.photoUrl} size={30} />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-wine">{b.name}</span>
                    {b.seats > 1 ? <span className="text-wine/50"> +{b.seats - 1}</span> : null}
                    <span className="text-wine/50">
                      {" "}
                      · {b.city} {shortDate(b.startsAt)}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ring-1 ${TAG[b.tag]}`}>{b.tag}</span>
                  <span className="w-12 shrink-0 text-right text-xs tabular-nums text-wine/45">{relative(b.createdAt)}</span>
                </>
              );
              return (
                <li key={b.id}>
                  {b.customerId ? (
                    <Link href={customerHref(b.customerId)} className="flex items-center gap-3 px-4 py-2 hover:bg-cream/70">
                      {row}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 px-4 py-2">{row}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
