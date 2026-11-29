import Link from "next/link";
import { headers } from "next/headers";
import { BoardView } from "@/components/admin/board/BoardView";
import { isDbConfigured } from "@/db/index";
import { requireAdmin } from "@/lib/admin-auth";
import { adminPath, resolveHostname } from "@/lib/admin-url";
import { BOARD_PERIODS, currentMonth, getBoardData } from "@/lib/admin/board-data";
import type { BoardPeriod } from "@/lib/admin/board-data";
import { getPostHogGrowthDashboardUrl, isPostHogAdminConfigured } from "@/lib/posthog/config";
import { avgStars, loadFeedbackOverview, nps } from "@/lib/admin/feedback-overview";
import type { FeedbackSummary } from "@/components/admin/board/BoardView";

type Props = { searchParams: Promise<{ maand?: string; periode?: string }> };

/** Cijfers: every number on one page, per Sunday month. */
export default async function AdminBoardPage({ searchParams }: Props) {
  await requireAdmin();
  if (!isDbConfigured()) return <p>Database niet geconfigureerd.</p>;

  const params = await searchParams;
  const requested = params.maand;
  const period: BoardPeriod = BOARD_PERIODS.find((d) => String(d) === params.periode) ?? 30;
  const now = currentMonth();
  const month = requested && /^\d{4}-\d{2}$/.test(requested) && requested <= now ? requested : now;

  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3001";
  const hostname = resolveHostname(host) ?? host.split(":")[0].toLowerCase();
  const href = (m: string, days: number) => {
    const query = new URLSearchParams();
    if (m && m !== now) query.set("maand", m);
    if (days !== 30) query.set("periode", String(days));
    const qs = query.toString();
    return adminPath(`/analytics${qs ? `?${qs}` : ""}`, hostname);
  };
  const monthHref = (m: string) => href(m, period);
  const periodHref = (days: number) => href(month, days);
  const eventHref = (id: string) => adminPath(`/events/${id}`, hostname);

  const [data, overview] = await Promise.all([getBoardData(month, period), loadFeedbackOverview("90", null).catch(() => null)]);
  const t = overview?.total;
  const feedback: FeedbackSummary | null = t
    ? { answered: t.answered, mailed: t.mailed, nps: nps(t), stars: avgStars(t), picked: t.picked, mutual: t.mutual }
    : null;
  const posthogUrl = isPostHogAdminConfigured() ? getPostHogGrowthDashboardUrl() : null;

  return (
    <div className="space-y-8">
      <BoardView
        data={data}
        feedback={feedback}
        monthHref={monthHref}
        eventHref={eventHref}
        periodHref={periodHref}
        feedbackHref={adminPath("/feedback", hostname)}
        waitlistHref={adminPath("/priority-list", hostname)}
      />
      {posthogUrl ? (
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
