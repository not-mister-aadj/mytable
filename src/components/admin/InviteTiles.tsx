import type { InviteWeek } from "@/lib/admin/invites-data";

const TILE = "flex min-w-0 flex-col gap-1 rounded-xl border border-border-subtle bg-beige/60 p-4";
const DAY_MONTH = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "-");

/** Sent, clicked and booked per week for the last 8 weeks, plus what is waiting. */
export function InviteTiles({
  weeks,
  open,
  lost,
}: {
  weeks: InviteWeek[];
  open: number;
  /** Totals now: unsubscribed everywhere, stopped after no reply, bounced or spam; out of everyone ever invited. */
  lost: { unsubscribed: number; stopped: number; bounced: number; recipients: number };
}) {
  const sent = weeks.reduce((n, w) => n + w.sent, 0);
  const clicked = weeks.reduce((n, w) => n + w.clicked, 0);
  const booked = weeks.reduce((n, w) => n + w.booked, 0);
  const max = Math.max(1, ...weeks.map((w) => w.sent));
  const last = weeks[weeks.length - 1];

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_1.6fr]">
      <div className="grid grid-cols-2 gap-3">
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Verstuurd</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{sent}</p>
          <p className="text-xs text-wine/60">8 weken · {last?.sent ?? 0} deze week</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Geklikt</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{clicked}</p>
          <p className="text-xs text-wine/60">{pct(clicked, sent)} van verstuurd</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Geboekt via uitnodiging</p>
          <p className={`font-serif text-3xl leading-tight tabular-nums ${booked ? "text-emerald-700" : "text-burgundy"}`}>{booked}</p>
          <p className="text-xs text-wine/60">{pct(booked, sent)} van verstuurd</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Open</p>
          <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{open}</p>
          <p className="text-xs text-wine/60">in de wachtrij</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Afgemeld</p>
          <p className={`font-serif text-3xl leading-tight tabular-nums ${lost.unsubscribed ? "text-red-700" : "text-burgundy"}`}>{lost.unsubscribed}</p>
          <p className="text-xs text-wine/60">{pct(lost.unsubscribed, lost.recipients)} van ontvangers</p>
        </div>
        <div className={TILE}>
          <p className="text-xs font-medium text-wine/55">Gestopt</p>
          <p className={`font-serif text-3xl leading-tight tabular-nums ${lost.stopped ? "text-red-700" : "text-burgundy"}`}>{lost.stopped}</p>
          <p className="text-xs text-wine/60">{lost.bounced ? `+${lost.bounced} bounce of spam` : "na Nog interesse?"}</p>
        </div>
      </div>

      <div className={TILE}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs font-medium text-wine/55">Per week</p>
          <p className="flex items-center gap-3 text-[11px] text-wine/55">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-burgundy/25" /> verstuurd
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-burgundy/70" /> geklikt
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-emerald-600" /> geboekt
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-red-600" /> afgemeld of gestopt
            </span>
          </p>
        </div>
        <div className="mt-2 flex h-40 items-end gap-2">
          {weeks.map((w) => (
            <div
              key={w.start}
              className="group relative flex h-full flex-1 flex-col justify-end"
              title={`${w.sent} verstuurd · ${w.clicked} geklikt · ${w.booked} geboekt · ${w.unsubscribed} afgemeld · ${w.stopped} gestopt`}
            >
              <span className="mb-1 text-center text-[11px] tabular-nums text-wine/55">{w.sent || ""}</span>
              <div className="relative w-full rounded-t-md bg-burgundy/25" style={{ height: `${(w.sent / max) * 100}%`, minHeight: w.sent ? 2 : 0 }}>
                <div className="absolute inset-x-0 bottom-0 rounded-t-md bg-burgundy/70" style={{ height: w.sent ? `${(w.clicked / w.sent) * 100}%` : 0 }} />
                <div className="absolute inset-x-0 bottom-0 rounded-t-md bg-emerald-600" style={{ height: w.sent ? `${(w.booked / w.sent) * 100}%` : 0 }} />
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          {weeks.map((w) => (
            <span key={w.start} className="flex h-4 flex-1 items-center justify-center gap-1 text-[11px] font-medium tabular-nums text-red-700">
              {w.unsubscribed + w.stopped ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-red-600" />−{w.unsubscribed + w.stopped}
                </>
              ) : null}
            </span>
          ))}
        </div>
        <div className="flex gap-2 border-t border-border-subtle pt-1">
          {weeks.map((w) => (
            <span key={w.start} className="flex-1 text-center text-[10px] text-wine/45">
              {DAY_MONTH.format(new Date(w.start))}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
