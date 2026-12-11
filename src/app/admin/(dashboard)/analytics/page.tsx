import Link from "next/link";
import { headers } from "next/headers";
import { BoardView, TABS, type Tab } from "@/components/admin/board/BoardView";
import { isDbConfigured } from "@/db/index";
import { requireAdmin } from "@/lib/admin-auth";
import { adminPath, resolveHostname } from "@/lib/admin-url";
import { FIRST_MONTH, currentMonth, getBoardData, shiftMonth } from "@/lib/admin/board-data";
import { getGrowth } from "@/lib/admin/growth-data";
import { getIntake, type IntakeUnit } from "@/lib/admin/intake-data";
import { getProspectMap, getVenueMap } from "@/lib/admin/venue-map-data";
import type { Bucket, Range } from "@/lib/admin/board-data";
import { loadFeedbackOverview } from "@/lib/admin/feedback-overview";
import { GuestScoreBlock } from "@/components/admin/board/GuestScoreBlock";
import { loadGuestScoreStats } from "@/lib/guest-score/server";
import { getPostHogGrowthDashboardUrl, isPostHogAdminConfigured } from "@/lib/posthog/config";

type Props = { searchParams: Promise<{ tab?: string; van?: string; tot?: string; per?: string; stad?: string; maand?: string; instroom?: string }> };

const PER: Record<string, Bucket> = { week: "week", maand: "month", month: "month", kwartaal: "quarter", quarter: "quarter" };
const PER_PARAM: Record<Bucket, string> = { week: "week", month: "maand", quarter: "kwartaal" };
const INSTROOM: Record<string, IntakeUnit> = { dag: "day", week: "week", maand: "month" };
const INSTROOM_PARAM: Record<IntakeUnit, string> = { day: "dag", week: "week", month: "maand" };
const isMonth = (v: string | undefined): v is string => Boolean(v && /^\d{4}-\d{2}$/.test(v));

/** Cijfers: tabs over one chosen range of months (?van=2026-09&tot=2026-12). */
export default async function AdminBoardPage({ searchParams }: Props) {
  await requireAdmin();
  if (!isDbConfigured()) return <p>Database niet geconfigureerd.</p>;

  const params = await searchParams;
  const now = currentMonth();
  const latest = shiftMonth(now, 12);
  const tab: Tab = TABS.find((t) => t.id === params.tab)?.id ?? "overzicht";
  const bucket: Bucket = (params.per && PER[params.per]) || "month";
  // ?maand= is the old single-month link.
  const clamp = (m: string) => (m < FIRST_MONTH ? FIRST_MONTH : m > latest ? latest : m);
  let from = clamp(isMonth(params.van) ? params.van : isMonth(params.maand) ? params.maand : now);
  let to = clamp(isMonth(params.tot) ? params.tot : isMonth(params.van) ? (params.van > now ? params.van : now) : from);
  if (to < from) [from, to] = [to, from];
  const range: Range = { from, to };
  const stad = params.stad?.trim() || null;
  const intakeUnit: IntakeUnit = (params.instroom && INSTROOM[params.instroom]) || "day";

  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3001";
  const hostname = resolveHostname(host) ?? host.split(":")[0].toLowerCase();
  const href = (next: { tab?: Tab; range?: Range; bucket?: Bucket; stad?: string | null; instroom?: IntakeUnit }) => {
    const t = next.tab ?? tab;
    const r = next.range ?? range;
    const b = next.bucket ?? bucket;
    const s = next.stad === undefined ? stad : next.stad;
    const query = new URLSearchParams();
    if (t !== "overzicht") query.set("tab", t);
    if (!(r.from === now && r.to === now)) {
      query.set("van", r.from);
      query.set("tot", r.to);
    }
    if (b !== "month") query.set("per", PER_PARAM[b]);
    if (s && t === "feedback") query.set("stad", s);
    const i = next.instroom ?? intakeUnit;
    if (t === "overzicht" && i !== "day") query.set("instroom", INSTROOM_PARAM[i]);
    const qs = query.toString();
    return adminPath(`/analytics${qs ? `?${qs}` : ""}`, hostname);
  };

  const feedbackWindow = { since: new Date(`${from}-01T00:00:00+01:00`), until: new Date(`${shiftMonth(to, 1)}-01T00:00:00+01:00`) };
  const [data, feedback, growth, guestScore, venueMap, prospectMap, intake] = await Promise.all([
    tab === "feedback" || tab === "kaart" ? null : getBoardData(range, bucket),
    tab === "feedback" ? loadFeedbackOverview(feedbackWindow, stad).catch(() => null) : null,
    tab === "gasten" ? getGrowth().catch(() => null) : null,
    tab === "feedback" ? loadGuestScoreStats().catch(() => null) : null,
    tab === "kaart" ? getVenueMap().catch(() => null) : null,
    tab === "kaart" ? getProspectMap().catch(() => null) : null,
    tab === "overzicht" ? getIntake(range, intakeUnit).catch(() => null) : null,
  ]);
  const posthogUrl = isPostHogAdminConfigured() ? getPostHogGrowthDashboardUrl() : null;

  return (
    <div className="space-y-8">
      <BoardView
        tab={tab}
        range={range}
        bucket={bucket}
        now={now}
        data={data}
        feedback={feedback}
        stad={stad}
        hrefs={{
          tab: (t) => href({ tab: t }),
          range: (r) => href({ range: r }),
          bucket: (b) => href({ bucket: b }),
          city: (c) => href({ stad: c }),
        }}
        eventHref={(id) => adminPath(`/events/${id}`, hostname)}
        waitlistHref={adminPath("/priority-list", hostname)}
        growth={growth}
        venueMap={venueMap}
        prospectMap={prospectMap}
        intake={intake}
        intakeUnit={intakeUnit}
        intakeHref={(u) => href({ instroom: u })}
      />
      {guestScore && tab === "feedback" ? <GuestScoreBlock data={guestScore} /> : null}
      {posthogUrl && tab === "marketing" ? (
        <p className="no-print text-sm text-wine/60">
          Meer detail over bezoek en klikken:{" "}
          <Link href={posthogUrl} target="_blank" rel="noopener noreferrer" className="text-burgundy hover:underline">
            PostHog dashboard
          </Link>
        </p>
      ) : null}
    </div>
  );
}

