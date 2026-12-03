import { requireAdmin } from "@/lib/admin-auth";
import { getPartners } from "@/lib/admin/partners-data";
import { isDbConfigured } from "@/db/index";
import { PartnersView } from "@/components/admin/PartnersView";

export default async function AdminVenuesPage() {
  await requireAdmin();
  if (!isDbConfigured()) return <p>Database niet geconfigureerd.</p>;
  return <PartnersView rows={await getPartners()} />;
}
