"use client";

import Link from "next/link";
import { jouwTafelSettingsPath, jouwTafelStartPath, type Locale } from "@/i18n/config";

export type MemberTab = "zondagen" | "tafels" | "vrienden";

const COPY = {
  nl: { zondagen: "Zondagen", tafels: "Mijn tafels", vrienden: "Vrienden", soon: "binnenkort" },
  en: { zondagen: "Sundays", tafels: "My tables", vrienden: "Friends", soon: "coming up" },
} as const;

const icon = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ICONS: Record<MemberTab, React.ReactNode> = {
  zondagen: (
    <svg {...icon} aria-hidden>
      <path d="M7 3h10l-1 7a4 4 0 0 1-8 0z" />
      <path d="M12 14v6" />
      <path d="M8 21h8" />
    </svg>
  ),
  tafels: (
    <svg {...icon} aria-hidden>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  ),
  vrienden: (
    <svg {...icon} aria-hidden>
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <path d="M15 14.5c2.8.3 5 2.6 5 5.5" />
    </svg>
  ),
};

/** Where each tab goes. */
export function memberTabHref(tab: MemberTab, locale: Locale): string {
  if (tab === "zondagen") return jouwTafelStartPath(locale);
  return `${jouwTafelSettingsPath(locale)}?tab=${tab === "tafels" ? "reserveringen" : "vrienden"}`;
}

/**
 * The three things someone with an account comes back for, always at hand:
 * new Sundays, the tables they booked, their table friends. Preferences and
 * account stay behind the avatar. `soon`: a Sunday of theirs within a week.
 */
export function MemberTabBar({ locale, active, soon = false }: { locale: Locale; active: MemberTab | null; soon?: boolean }) {
  const t = COPY[locale === "en" ? "en" : "nl"];
  const tabs: MemberTab[] = ["zondagen", "tafels", "vrienden"];
  return (
    <nav
      aria-label={t.tafels}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-wine/[0.08] bg-cream/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-cream/85"
    >
      <ul className="mx-auto grid h-16 w-full max-w-md grid-cols-3">
        {tabs.map((tab) => {
          const on = tab === active;
          return (
            <li key={tab}>
              <Link
                href={memberTabHref(tab, locale)}
                aria-current={on ? "page" : undefined}
                className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[0.72rem] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-burgundy/40 ${
                  on ? "text-burgundy" : "text-wine/50 hover:text-wine/75"
                }`}
              >
                <span className="relative">
                  {ICONS[tab]}
                  {tab === "tafels" && soon ? (
                    <span className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-burgundy ring-2 ring-cream">
                      <span className="sr-only">{t.soon}</span>
                    </span>
                  ) : null}
                </span>
                {t[tab]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Has a booked Sunday within the next 7 days. */
export function hasSundaySoon(startsAt: (string | Date)[], now: number): boolean {
  return startsAt.some((s) => {
    const t = new Date(s).getTime();
    return t > now && t - now <= 7 * 86_400_000;
  });
}
