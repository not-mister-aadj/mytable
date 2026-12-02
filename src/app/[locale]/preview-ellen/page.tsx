// Temporary local preview, never commit: a guest's settings page with her data read from prod.
import { readFileSync } from "node:fs";
import { notFound } from "next/navigation";
import { JouwTafelSettings } from "@/components/jouw-tafel/settings/JouwTafelSettings";

export default async function PreviewEllen() {
  if (process.env.NODE_ENV === "production") notFound();
  const props = JSON.parse(readFileSync("scripts/tmp-dbg/preview-settings.json", "utf8"));
  return <JouwTafelSettings {...props} />;
}
