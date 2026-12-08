"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { bookingFeedback, feedbackReports } from "@/db/schema";
import { getDb, isDbConfigured } from "@/db/index";
import { requireAdmin } from "@/lib/admin-auth";

/** Our reaction to a melding, added by hand (a call, WhatsApp, our own inbox). Empty note and no reply clears it. */
export async function saveReportReplyAction(reportId: string, note: string, clear = false): Promise<{ ok: boolean }> {
  await requireAdmin();
  if (!isDbConfigured() || !/^[0-9a-f-]{36}$/i.test(reportId)) return { ok: false };
  const text = note.trim().slice(0, 2000);
  await getDb()
    .update(feedbackReports)
    .set(clear ? { replyNote: null, repliedAt: null } : { replyNote: text || null, repliedAt: new Date() })
    .where(eq(feedbackReports.id, reportId));
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Our reaction to a guest's feedback form, added by hand. Clear removes it. */
export async function saveFeedbackReplyAction(bookingId: string, note: string, clear = false): Promise<{ ok: boolean }> {
  await requireAdmin();
  if (!isDbConfigured() || !/^[0-9a-f-]{36}$/i.test(bookingId)) return { ok: false };
  const text = note.trim().slice(0, 2000);
  await getDb()
    .update(bookingFeedback)
    .set(clear ? { replyNote: null, repliedAt: null } : { replyNote: text || null, repliedAt: new Date() })
    .where(eq(bookingFeedback.bookingId, bookingId));
  revalidatePath("/admin", "layout");
  return { ok: true };
}
