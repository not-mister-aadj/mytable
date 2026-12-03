import { desc, sql } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/db/index";
import { makers } from "@/db/schema";
import { requireAdmin } from "@/lib/admin-auth";
import { makerCodeFromName, makerLink } from "@/lib/makers/shared";
import { StatusSwitch, StatusTiles, type PartnerStatus } from "@/components/admin/StatusTiles";
import { approveMakerAction, markMakerPaidOutAction, setMakerStatusAction } from "./actions";

export const dynamic = "force-dynamic";

const dash = (v: string | null | undefined) => (v && v.trim() ? v : "-");
const euro = (cents: number) => `€${(cents / 100).toFixed(2).replace(".", ",").replace(/,00$/, "")}`;
const dateLabel = (d: Date) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" }).format(d);

const STYLE: Record<string, string> = { self: "Post zelf", us: "Wij posten", either: "Maakt niet uit" };

function profileHref(value: string, site: "instagram" | "tiktok"): string {
  if (/^https?:\/\//i.test(value)) return value;
  const handle = value.replace(/^@/, "").trim();
  return site === "instagram" ? `https://www.instagram.com/${handle}/` : `https://www.tiktok.com/@${handle}`;
}

type Totals = {
  maker_id: string;
  customers: number;
  seats: number;
  earned: number;
  upcoming: number;
  paid_out: number;
};

/** Makers: applications to approve, and per maker what they brought in and what we owe. */
export default async function AdminMakersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdmin();
  if (!isDbConfigured()) return <p>Database niet geconfigureerd.</p>;
  const db = getDb();
  const rows = await db.select().from(makers).orderBy(desc(makers.createdAt)).limit(500);
  const totals = (await db.execute(sql`
    select m.id as maker_id,
      (select count(*) from maker_referrals r where r.maker_id = m.id and r.first_paid_at is not null)::int as customers,
      coalesce(sum(c.seats) filter (where c.booking_id is not null and ok.paid), 0)::int as seats,
      coalesce(sum(c.amount_cents) filter (where c.paid_out_at is null and ok.paid and (c.event_starts_at is null or c.event_starts_at < now())), 0)::int as earned,
      coalesce(sum(c.amount_cents) filter (where c.paid_out_at is null and ok.paid and c.event_starts_at >= now()), 0)::int as upcoming,
      coalesce(sum(c.amount_cents) filter (where c.paid_out_at is not null), 0)::int as paid_out
    from makers m
    left join maker_commissions c on c.maker_id = m.id
    left join lateral (
      select c.booking_id is null or exists (select 1 from bookings b where b.id = c.booking_id and b.payment_status = 'paid') as paid
    ) ok on true
    where m.status in ('approved', 'stopped')
    group by m.id
  `)) as unknown as Totals[];
  const byMaker = new Map(totals.map((t) => [t.maker_id, t]));

  const statusOf = (s: string): PartnerStatus => (s === "approved" ? "active" : s === "talking" ? "talking" : s === "new" ? "new" : "stopped");
  const counts: Record<PartnerStatus, number> = { new: 0, talking: 0, active: 0, stopped: 0 };
  for (const r of rows) counts[statusOf(r.status)]++;
  const wanted = (await searchParams).status;
  const filter = (["new", "talking", "active", "stopped"] as const).find((s) => s === wanted) ?? null;
  const shown = filter ? rows.filter((r) => statusOf(r.status) === filter) : rows;
  const order: PartnerStatus[] = ["new", "talking", "active", "stopped"];
  shown.sort((a, b) => order.indexOf(statusOf(a.status)) - order.indexOf(statusOf(b.status)));
  const owed = totals.reduce((n, t) => n + t.earned, 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-wine/45">Groei</p>
          <h1 className="font-serif text-3xl text-burgundy">Creators</h1>
        </div>
        {owed ? <p className="text-sm text-wine/60">Te betalen: <span className="font-semibold text-burgundy">{euro(owed)}</span></p> : null}
      </header>

      <StatusTiles counts={counts} active={filter} href={(s) => (s ? `?status=${s}` : "?")} />

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-subtle bg-beige/50 px-6 py-12 text-center text-wine/60">-</p>
      ) : (
        <ul className="grid gap-3 xl:grid-cols-2">
          {shown.map((r) => {
            const status = statusOf(r.status);
            const t = byMaker.get(r.id);
            const options: PartnerStatus[] = r.code ? ["new", "talking", "active", "stopped"] : ["new", "talking", "stopped"];
            return (
              <li key={r.id} className={`rounded-xl border border-border-subtle bg-beige/60 px-5 py-4 ${status === "stopped" ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-burgundy/[0.08] font-serif text-lg text-burgundy">
                      {r.name.trim().charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-wine">{r.name}</p>
                      <p className="text-xs text-wine/55">
                        {r.city} · {dateLabel(r.createdAt)}
                        {r.code ? <span className="ml-1 font-mono">· {makerLink(r.code).replace("https://www.", "")}</span> : null}
                      </p>
                    </div>
                  </div>
                  <StatusSwitch id={r.id} status={status} action={setMakerStatusAction} options={options} />
                </div>

                {r.code ? (
                  <div className="mt-4 grid grid-cols-5 gap-2 text-center">
                    {[
                      ["Klanten", String(t?.customers ?? 0)],
                      ["Plekken", String(t?.seats ?? 0)],
                      ["Te betalen", t?.earned ? euro(t.earned) : "-"],
                      ["Nog te gaan", t?.upcoming ? euro(t.upcoming) : "-"],
                      ["Uitbetaald", t?.paid_out ? euro(t.paid_out) : "-"],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg bg-cream/70 px-2 py-2">
                        <p className="text-[11px] text-wine/50">{label}</p>
                        <p className={`tabular-nums ${label === "Te betalen" && t?.earned ? "font-semibold text-burgundy" : "text-wine"}`}>{value}</p>
                      </div>
                    ))}
                  </div>
                ) : null}

                <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  <Row label="E-mail">
                    <a href={`mailto:${r.email}`} className="text-burgundy hover:underline">
                      {r.email}
                    </a>
                  </Row>
                  <Row label="Hoe">{STYLE[r.workStyle] ?? r.workStyle}</Row>
                  <Row label="Instagram">
                    {r.instagram ? (
                      <a href={profileHref(r.instagram, "instagram")} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">
                        {r.instagram}
                      </a>
                    ) : (
                      "-"
                    )}
                  </Row>
                  <Row label="TikTok">
                    {r.tiktok ? (
                      <a href={profileHref(r.tiktok, "tiktok")} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">
                        {r.tiktok}
                      </a>
                    ) : (
                      "-"
                    )}
                  </Row>
                  <Row label="Werk">
                    {r.portfolioUrl ? (
                      <a href={r.portfolioUrl} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">
                        {r.portfolioUrl}
                      </a>
                    ) : (
                      "-"
                    )}
                  </Row>
                  <Row label="Bericht">{dash(r.note)}</Row>
                </dl>

                {!r.code && status !== "stopped" ? (
                  <form action={approveMakerAction} className="mt-4 flex items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <input
                      name="code"
                      defaultValue={makerCodeFromName(r.name)}
                      aria-label="Code"
                      className="w-36 rounded-lg border border-border-subtle bg-cream px-3 py-1.5 text-sm uppercase text-wine"
                    />
                    <button type="submit" className="rounded-full bg-burgundy px-4 py-1.5 text-sm font-semibold text-cream hover:bg-burgundy/90">
                      Goedkeuren
                    </button>
                  </form>
                ) : null}
                {t?.earned ? (
                  <form action={markMakerPaidOutAction} className="mt-3">
                    <input type="hidden" name="id" value={r.id} />
                    <button type="submit" className="rounded-full border border-burgundy px-3 py-1 text-xs font-semibold text-burgundy hover:bg-burgundy/5">
                      {euro(t.earned)} uitbetaald
                    </button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-20 shrink-0 text-wine/50">{label}</dt>
      <dd className="min-w-0 break-words text-wine">{children}</dd>
    </div>
  );
}
