import Link from "next/link";
import { adminPath } from "@/lib/admin-url";

const TABS = [
  { id: "lijst", label: "Lijst", path: "/priority-list" },
  { id: "antwoorden", label: "Antwoorden", path: "/customers/antwoorden" },
  { id: "insights", label: "Insights", path: "/priority-list/insights" },
] as const;

/** The Wachtlijst title with its three views as tabs: the list, the answers and the insights. */
export function WaitlistHeader({ active, actions }: { active: (typeof TABS)[number]["id"]; actions?: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-wine/45">Gasten</p>
          <h1 className="mt-1 font-serif text-3xl text-burgundy sm:text-4xl">Wachtlijst</h1>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
      <nav className="flex gap-1 border-b border-border-subtle" aria-label="Wachtlijst">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={adminPath(t.path)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm transition ${
              t.id === active ? "border-burgundy font-medium text-burgundy" : "border-transparent text-wine/60 hover:text-wine"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
