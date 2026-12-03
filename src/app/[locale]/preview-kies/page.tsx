import { getJouwTafelEvents } from "@/lib/jouw-tafel/data";
import { PreviewKies } from "./PreviewKies";

export const dynamic = "force-dynamic";

/** Local preview only. Not committed. */
export default async function Page() {
  const { events, now } = await getJouwTafelEvents();
  return <PreviewKies events={events} now={now} />;
}
