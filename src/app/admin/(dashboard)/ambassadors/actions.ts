"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb, isDbConfigured } from "@/db/index";
import { ambassadorApplications } from "@/db/schema";
import { requireAdmin } from "@/lib/admin-auth";
import { adminPath } from "@/lib/admin-url";

const STATUSES = new Set(["new", "talking", "active", "stopped"]);

export async function setAmbassadorStatusAction(formData: FormData): Promise<void> {
  await requireAdmin();
  if (!isDbConfigured()) return;
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !STATUSES.has(status)) return;
  await getDb().update(ambassadorApplications).set({ status }).where(eq(ambassadorApplications.id, id));
  revalidatePath(adminPath("/ambassadors"));
}
