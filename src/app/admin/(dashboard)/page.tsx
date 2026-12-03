import { headers } from "next/headers";
import { adminPath } from "@/lib/admin-url";
import { isDbConfigured } from "@/db/index";
import { requireAdmin } from "@/lib/admin-auth";
import { getTodayData } from "@/lib/admin/today-data";
import { emailVolume } from "@/lib/email/volume";
import { TodayView } from "@/components/admin/TodayView";

/** "Vandaag": the numbers that matter now, what needs doing, the coming Sundays and the latest bookings. */
export default async function AdminTodayPage() {
  await requireAdmin();
  if (!isDbConfigured()) {
    return <p className="text-wine/70">DATABASE_URL ontbreekt. Zie .env.example.</p>;
  }

  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3001";
  const hostname = host.split(":")[0].toLowerCase();
  const href = (path: string) => adminPath(path, hostname);
  const eventHref = (id: string, tab?: string) => href(`/events/${id}/guests${tab ? `?tab=${tab}` : ""}`);

  const [data, volume] = await Promise.all([getTodayData(eventHref), emailVolume().catch(() => [])]);
  return <TodayView data={data} volume={volume} href={href} eventHref={eventHref} />;
}
