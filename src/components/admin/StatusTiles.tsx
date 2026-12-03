import Link from "next/link";

export type PartnerStatus = "new" | "talking" | "active" | "stopped";

export const PARTNER_STATUS: { id: PartnerStatus; label: string; tone: string; dot: string }[] = [
  { id: "new", label: "Nieuw", tone: "bg-amber-50 text-amber-800", dot: "bg-amber-500" },
  { id: "talking", label: "In gesprek", tone: "bg-sky-50 text-sky-800", dot: "bg-sky-500" },
  { id: "active", label: "Actief", tone: "bg-emerald-50 text-emerald-800", dot: "bg-emerald-600" },
  { id: "stopped", label: "Gestopt", tone: "bg-wine/[0.06] text-wine/55", dot: "bg-wine/30" },
];

export const statusInfo = (id: string) => PARTNER_STATUS.find((s) => s.id === id) ?? PARTNER_STATUS[0];

/** Four tiles with counts; each one filters the list below. */
export function StatusTiles({ counts, active, href }: { counts: Record<PartnerStatus, number>; active: PartnerStatus | null; href: (s: PartnerStatus | null) => string }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {PARTNER_STATUS.map((s) => {
        const on = active === s.id;
        return (
          <Link
            key={s.id}
            href={href(on ? null : s.id)}
            className={`flex min-w-0 flex-col gap-1 rounded-xl border p-4 transition ${on ? "border-burgundy bg-burgundy/[0.05]" : "border-border-subtle bg-beige/60 hover:border-burgundy/30"}`}
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-wine/55">
              <span className={`h-2 w-2 rounded-full ${s.dot}`} />
              {s.label}
            </span>
            <span className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{counts[s.id]}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** Small buttons to move someone to another status; the current one is shown as a pill. */
export function StatusSwitch({ id, status, action, options = PARTNER_STATUS.map((s) => s.id) }: { id: string; status: string; action: (formData: FormData) => Promise<void>; options?: PartnerStatus[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {options.map((o) => {
        const s = statusInfo(o);
        if (o === status)
          return (
            <span key={o} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${s.tone}`}>
              {s.label}
            </span>
          );
        return (
          <form key={o} action={action}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="status" value={o} />
            <button type="submit" className="rounded-full border border-border-subtle bg-cream px-2.5 py-1 text-xs text-wine/60 transition hover:border-burgundy/30 hover:text-burgundy">
              {s.label}
            </button>
          </form>
        );
      })}
    </div>
  );
}
