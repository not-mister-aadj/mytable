import Link from "next/link";
import { adminPath } from "@/lib/admin-url";
import { GuestAvatar } from "@/components/admin/GuestAvatar";
import { FeedbackReply, ReportReply } from "./ReportReply";
import { sundayNumberLabel } from "@/lib/admin/sunday-number-label";
import { SPEND_LABELS } from "@/lib/feedback-reasons";
import { avgSpend, avgStars, nps, type FeedbackListRow, type FeedbackReportItem, type FeedbackOverview, type NextBooking, type Score } from "@/lib/admin/feedback-overview";

/** Cijfers, tab Feedback: how we score after a Sunday in the chosen range:
 * in total, per city, per bar, and every answer. */
const MOOD: Record<string, { label: string; dot: string }> = {
  great: { label: "Geweldig", dot: "bg-[#1f9d55]" },
  good: { label: "Leuk", dot: "bg-[#8cc795]" },
  meh: { label: "Matig", dot: "bg-[#e9a2a2]" },
  bad: { label: "Niet leuk", dot: "bg-[#d64550]" },
};

const VENUE_LABEL: Record<string, string> = { great: "Hier wil ik terug", good: "Fijne plek", meh: "Gaat wel", bad: "Niet mijn plek" };

const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "-");
const npsLabel = (n: number | null) => (n === null ? "-" : n > 0 ? `+${n}` : String(n));
const starsLabel = (n: number | null) => (n === null ? "-" : `${n.toFixed(1).replace(".", ",")} ★`);

const card = "rounded-xl border border-border-subtle bg-beige/60";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={`${card} flex min-w-0 flex-col gap-1 p-4`}>
      <p className="text-xs font-medium text-wine/55">{label}</p>
      <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{value}</p>
      {sub ? <p className="text-xs text-wine/70">{sub}</p> : null}
    </div>
  );
}

export function FeedbackTab({ data, stad, cityHref }: { data: FeedbackOverview; stad: string | null; cityHref: (city: string | null) => string }) {
  const t = data.total;
  return (
    <div className="space-y-8">
      <div className="no-print flex flex-wrap gap-2 text-sm">
        <Pill href={cityHref(null)} on={!stad}>
          Alle steden
        </Pill>
        {data.cities.map((c) => (
          <Pill key={c} href={cityHref(c)} on={c === stad}>
            {c}
          </Pill>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Gezelschap NPS" value={npsLabel(nps(t))} />
        <Stat label="Bar" value={starsLabel(avgStars(t))} />
        <Stat label="Besteed" value={spendLabel(avgSpend(t))} sub={t.spendRated ? `gemiddeld, ${t.spendRated} antwoorden` : undefined} />
        <Stat label="Klik" value={pct(t.picked, t.answered)} sub={`${t.mutual} wederzijds`} />
        <Stat label="Respons" value={pct(t.answered, t.mailed)} sub={`${t.answered} van ${t.mailed}`} />
      </div>

      <ScoreTable title="Per stad" first="Stad" rows={data.perCity.map((s) => ({ key: s.city, label: s.city, ...s }))} />
      <ScoreTable
        title="Per bar"
        first="Bar"
        rows={data.perVenue.map((s) => ({ key: `${s.venue}|${s.city}`, label: s.venue, sub: s.city, ...s }))}
      />

      <section>
        <h2 className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">Alle antwoorden · {data.rows.length}</h2>
        <div className="mt-3 space-y-6">
          {groupBySunday(data.rows).map((g) => (
            <SundayAnswers key={g.eventId} rows={g.rows} />
          ))}
        </div>
      </section>
    </div>
  );
}

function Pill({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 ${on ? "bg-burgundy text-cream" : "border border-border-subtle bg-cream text-wine hover:border-burgundy/30"}`}
    >
      {children}
    </Link>
  );
}

type Tone = "good" | "bad" | null;
const toneClass = (t: Tone) => (t === "good" ? "font-semibold text-emerald-700" : t === "bad" ? "font-semibold text-red-700" : "");
const npsTone = (n: number | null): Tone => (n === null ? null : n >= 30 ? "good" : n < 0 ? "bad" : null);
const starsTone = (n: number | null): Tone => (n === null ? null : n >= 4.5 ? "good" : n < 4 ? "bad" : null);
const spendLabel = (n: number | null) => (n === null ? "-" : `~€${Math.round(n)}`);

/** Scores per city or bar. Cancellations, no-shows and reports sit under the guests, so it fits without scrolling. */
function ScoreTable({ title, first, rows }: { title: string; first: string; rows: (Score & { key: string; label: string; sub?: string })[] }) {
  return (
    <section>
      <h2 className="text-xs font-semibold uppercase tracking-[0.1em] text-wine/45">{title}</h2>
      <div className="mt-3 overflow-x-auto rounded-xl border border-border-subtle bg-beige/60">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-border-subtle text-xs uppercase tracking-[0.06em] text-wine/50">
              <th className="px-4 py-2.5">{first}</th>
              <th className="px-3 py-2.5 text-right">Gasten</th>
              <th className="px-3 py-2.5 text-right">Respons</th>
              <th className="px-3 py-2.5 text-right">NPS</th>
              <th className="px-3 py-2.5 text-right">Bar</th>
              <th className="px-3 py-2.5 text-right">Besteed</th>
              <th className="px-3 py-2.5 text-right">Klik</th>
              <th className="px-4 py-2.5 text-right">Komt terug</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-4 text-wine/55">
                  –
                </td>
              </tr>
            ) : null}
            {rows.map((s) => {
              const n = nps(s);
              const stars = avgStars(s);
              const spend = avgSpend(s);
              const issues = [
                s.lateCancels ? `${s.lateCancels} afgezegd` : null,
                s.noShows ? `${s.noShows} niet gekomen` : null,
                s.reports ? `${s.reports} ${s.reports === 1 ? "melding" : "meldingen"}` : null,
              ].filter(Boolean);
              return (
                <tr key={s.key} className="border-b border-border-subtle/50 last:border-0">
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-wine">{s.label}</span>
                    {s.sub ? <span className="text-wine/50"> · {s.sub}</span> : null}
                    <span className="block text-xs text-wine/45">
                      {s.sundays} {s.sundays === 1 ? "zondag" : "zondagen"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right align-top">
                    <span className="text-wine">{s.guests}</span>
                    {issues.length ? (
                      <span className={`block text-xs ${s.reports ? "font-semibold text-red-700" : s.noShows ? "text-amber-800" : "text-wine/50"}`}>{issues.join(" · ")}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right align-top">
                    {pct(s.answered, s.mailed)}
                    <span className="block text-xs text-wine/45">
                      {s.answered}/{s.mailed}
                    </span>
                  </td>
                  <td className={`px-3 py-2.5 text-right align-top ${toneClass(npsTone(n))}`}>{npsLabel(n)}</td>
                  <td className={`px-3 py-2.5 text-right align-top whitespace-nowrap ${toneClass(starsTone(stars))}`}>{starsLabel(stars)}</td>
                  <td className="px-3 py-2.5 text-right align-top" title={s.spendRated ? `${s.spendRated} antwoorden` : undefined}>
                    {spendLabel(spend)}
                  </td>
                  <td className="px-3 py-2.5 text-right align-top">
                    {pct(s.picked, s.answered)}
                    {s.mutual ? <span className="block text-xs text-wine/45">{s.mutual} wederzijds</span> : null}
                  </td>
                  <td className="px-4 py-2.5 text-right align-top">{pct(s.rebooked, s.rebookBase)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="whitespace-nowrap tracking-wide" aria-label={`${n} van 5`}>
      <span className="text-gold">{"★".repeat(n)}</span>
      <span className="text-wine/20">{"★".repeat(5 - n)}</span>
    </span>
  );
}

function Mood({ mood, venue }: { mood: string | null; venue?: boolean }) {
  if (!mood) return <span className="text-wine/35">-</span>;
  const m = MOOD[mood];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={`h-2 w-2 rounded-full ${m?.dot ?? "bg-wine/30"}`} />
      {(venue ? VENUE_LABEL[mood] : m?.label) ?? mood}
    </span>
  );
}

const nextLabel = (n: NextBooking) =>
  [n.how === "member" ? "lid" : n.how === "free" ? "gratis plek" : null, n.early ? "al eerder geboekt" : null].filter(Boolean).join(" · ");

/** The answers per Sunday, newest Sunday first, in the order they came. */
function groupBySunday(rows: FeedbackListRow[]): { eventId: string; rows: FeedbackListRow[] }[] {
  const groups = new Map<string, FeedbackListRow[]>();
  for (const r of rows) groups.set(r.eventId, [...(groups.get(r.eventId) ?? []), r]);
  return [...groups].map(([eventId, list]) => ({ eventId, rows: list }));
}

const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(new Date(iso));
const filledLabel = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" }).format(new Date(iso));

function SundayAnswers({ rows }: { rows: FeedbackListRow[] }) {
  const first = rows[0]!;
  const venues = [...new Set(rows.map((r) => r.venue).filter(Boolean))].join(", ");
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <Link
          href={adminPath(`/events/${first.eventId}/guests?tab=feedback`)}
          className="text-xs font-semibold uppercase tracking-[0.1em] text-wine hover:text-burgundy hover:underline"
        >
          {first.city} · {dayLabel(first.startsAt)}
          {venues ? ` · ${venues}` : ""}
        </Link>
        <span className="text-xs text-wine/50">
          {rows.length} {rows.length === 1 ? "antwoord" : "antwoorden"}
        </span>
      </div>
      <ul className="mt-2 divide-y divide-border-subtle/70 overflow-hidden rounded-xl border border-border-subtle bg-beige/60">
        {rows.map((r) => (
          <AnswerCard key={r.bookingId} r={r} />
        ))}
      </ul>
    </div>
  );
}

function ReportBlock({ m, name }: { m: FeedbackReportItem; name: string }) {
  return (
    <div className={`rounded-lg border-l-4 bg-cream px-4 py-3 ${m.withdrawnAt ? "border-wine/20 opacity-60" : "border-red-600"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <p className="text-wine">
          <span className="text-xs font-semibold uppercase tracking-[0.06em] text-red-800">Melding over </span>
          <span className="font-semibold">{m.about.join(", ")}</span>
        </p>
        <p className="text-xs text-wine/50">
          {filledLabel(m.createdAt)}
          {m.withdrawnAt ? ` · ingetrokken ${dayLabel(m.withdrawnAt)}` : ""}
        </p>
      </div>
      <p className="mt-2 whitespace-pre-wrap leading-relaxed text-wine">{m.body}</p>
      <p className="mt-2 text-xs">
        {m.contactOk ? (
          <a href={`mailto:${m.email}`} className="font-semibold text-burgundy hover:underline">
            Mail {name.split(" ")[0]}
          </a>
        ) : (
          <span className="text-wine/50">geen contact</span>
        )}
      </p>
      <ReportReply m={m} />
    </div>
  );
}

function Chips({ items }: { items: string[] }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {items.map((t) => (
        <span key={t} className="rounded-full border border-wine/10 bg-cream px-2.5 py-0.5 text-xs text-wine/80">
          {t}
        </span>
      ))}
    </span>
  );
}

function AnswerCard({ r }: { r: FeedbackListRow }) {
  const sub = [r.group !== null ? `groep ${r.group}` : null, sundayNumberLabel(r.sundayNumber)].filter(Boolean).join(" · ");
  const hasLiked = r.liked.length > 0 || Boolean(r.highlight);
  const hasBetter = r.disliked.length > 0 || Boolean(r.improve);
  return (
    <li className="flex gap-3 px-4 py-4 sm:px-5">
      <GuestAvatar name={r.name} photoUrl={r.photoUrl} size={36} />
      <div className="min-w-0 flex-1 space-y-2 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <p>
            {r.customerId ? (
              <Link href={adminPath(`/customers/${r.customerId}`)} className="font-semibold text-wine hover:text-burgundy hover:underline">
                {r.name}
              </Link>
            ) : (
              <span className="font-semibold text-wine">{r.name}</span>
            )}
            {sub ? <span className="text-wine/50"> · {sub}</span> : null}
            {r.reported ? <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">Melding</span> : null}
          </p>
          <p className="text-xs text-wine/50">
            {r.filledAt ? filledLabel(r.filledAt) : "-"}
            {r.filledPartly ? " · niet afgerond" : ""}
          </p>
        </div>

        {r.mood || r.venueRating || r.venueMood || r.spend || r.wants.length ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-wine/80">
          <Mood mood={r.mood} />
          {r.venueRating ? <Stars n={r.venueRating} /> : r.venueMood ? <Mood mood={r.venueMood} venue /> : null}
          {r.spend ? (
            <span>
              <span className="text-wine/50">Besteed </span>
              {SPEND_LABELS[r.spend]}
            </span>
          ) : null}
          {r.wants.length ? (
            <span>
              <span className="text-wine/50">Wil terugzien </span>
              {r.wants.join(", ")}
            </span>
          ) : null}
        </div>
        ) : null}

        {hasLiked ? (
          <div className="grid gap-1.5 sm:grid-cols-[4.5rem_1fr]">
            <span className="text-xs font-medium uppercase tracking-[0.06em] text-wine/45 sm:pt-1">Leuk</span>
            <div className="space-y-1">
              {r.liked.length ? <Chips items={r.liked} /> : null}
              {r.highlight ? <p className="italic text-wine/70">&ldquo;{r.highlight}&rdquo;</p> : null}
            </div>
          </div>
        ) : null}

        {hasBetter ? (
          <div className="grid gap-1.5 sm:grid-cols-[4.5rem_1fr]">
            <span className="text-xs font-medium uppercase tracking-[0.06em] text-wine/45 sm:pt-1">Beter</span>
            <div className="space-y-1">
              {r.disliked.length ? <Chips items={r.disliked} /> : null}
              {r.improve ? <p className="italic text-wine/70">&ldquo;{r.improve}&rdquo;</p> : null}
              {r.improve ? <FeedbackReply bookingId={r.bookingId} reply={r.reply} /> : null}
            </div>
          </div>
        ) : null}

        {r.reports.map((m) => (
          <ReportBlock key={m.createdAt} m={m} name={r.name} />
        ))}

        {r.next ? (
          <p className="text-wine/70">
            <span className="text-wine/50">Komt terug </span>
            {dayLabel(r.next.startsAt)} · {r.next.city}
            {nextLabel(r.next) ? <span className="text-wine/50"> · {nextLabel(r.next)}</span> : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}
