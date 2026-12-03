import { requireAdmin } from "@/lib/admin-auth";
import { isDbConfigured } from "@/db/index";
import { getWaitlistInsights } from "@/lib/waitlist-insights-data";
import { WaitlistInsightsView } from "@/components/admin/WaitlistInsightsView";
import {
  FORMAT_LABELS,
  GENDER_LABELS,
  AGE_LABELS,
  WHY_LABELS,
  COMPANY_LABELS,
  TABLE_TYPE_LABELS,
  VIBE_LABELS,
  TICKET_PRICE_LABELS,
  ALL_INCLUSIVE_PRICE_LABELS,
  EXPERIENCE_LABELS,
} from "@/lib/priority-list-labels";

export default async function AdminWaitlistInsightsPage() {
  await requireAdmin();

  if (!isDbConfigured()) {
    return <p>Database niet geconfigureerd.</p>;
  }

  const insights = await getWaitlistInsights();

  return (
    <WaitlistInsightsView
      insights={insights}
      labelMaps={{
        city: {},
        format: FORMAT_LABELS,
        gender: GENDER_LABELS,
        ageRange: AGE_LABELS,
        why: WHY_LABELS,
        company: COMPANY_LABELS,
        tableType: TABLE_TYPE_LABELS,
        vibe: VIBE_LABELS,
        ticketPrice: TICKET_PRICE_LABELS,
        allInclusivePrice: ALL_INCLUSIVE_PRICE_LABELS,
        experience: EXPERIENCE_LABELS,
      }}
    />
  );
}
