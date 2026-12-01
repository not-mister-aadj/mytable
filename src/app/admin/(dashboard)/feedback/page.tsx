import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-url";

type Props = { searchParams: Promise<{ stad?: string }> };

/** Feedback is a tab on Cijfers now. */
export default async function AdminFeedbackPage({ searchParams }: Props) {
  const sp = await searchParams;
  const q = new URLSearchParams({ tab: "feedback", van: "2026-06" });
  if (sp.stad) q.set("stad", sp.stad);
  redirect(adminPath(`/analytics?${q}`));
}
