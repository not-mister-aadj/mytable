import { NextResponse } from "next/server";
import { isDbConfigured } from "@/db/index";
import { sendDueAutoMails } from "@/lib/admin/auto-feedback";
import { openUnclaimedSeats, sendDueSeatOffers } from "@/lib/seat-offer";
import { sendHandOverReminders } from "@/lib/seat-handover-link";

export const maxDuration = 300;

/** Hourly (vercel.json): the feedback mail from 20:00 on each Sunday, the reminder on Tuesday from 08:00, "Ze vonden je gezellig" on Wednesday from 19:00. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Cron not configured" }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDbConfigured()) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  const results = await sendDueAutoMails();
  // Seats that came free in the night are offered from 08:00 (seat-offer.ts).
  const seatOffers = await sendDueSeatOffers().catch((error) => {
    console.error("[cron] seat offers failed:", error);
    return [];
  });
  // Nobody on the waitlist fit or took a freed seat: it goes on sale for everyone.
  const openedSeats = await openUnclaimedSeats().catch((error) => {
    console.error("[cron] opening seats failed:", error);
    return [];
  });
  // A "geef mijn plek door" link nobody took: the giver hears it on Friday 10:00 (seat-handover-link.ts).
  const handOverReminders = await sendHandOverReminders().catch((error) => {
    console.error("[cron] hand-over reminders failed:", error);
    return { sent: 0 };
  });
  return NextResponse.json({ results, seatOffers, openedSeats, handOverReminders });
}
