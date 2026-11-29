import {
  agendaPath,
  ambassadorsPath,
  blogPath,
  blogPostPath,
  jouwTafelMembershipPath,
  localePath,
  privacyPath,
  sundayTableLocationPath,
  sundayTableLpCityPath,
  sundayTableLpPath,
  termsPath,
} from "@/i18n/config";
import { getBlogPostsSorted } from "@/data/blog";
import { getGirlsOnlyCity } from "@/data/girls-only-cities";
import { getUpcomingSundaySocialDates } from "@/lib/seo/sitemap-dates";
import { INDEXED_CITY_SLUGS } from "@/lib/seo/retired";
import { absoluteUrl, getSeoSiteUrl } from "@/lib/seo/site";

type ChangeFreq =
  | "always"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "never";

type SitemapUrl = {
  loc: string;
  lastmod: string;
  changefreq: ChangeFreq;
  priority: number;
  images?: string[];
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Drop query strings so image URLs stay XML-safe and stable. */
function cleanImageUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url.split("?")[0] ?? url;
  }
}

function toLastmod(value?: Date | string | null): string {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  // Seconds precision — widely accepted by Google/sitemap validators.
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function pair(input: {
  nlPath: string;
  enPath: string;
  changefreq: ChangeFreq;
  priority: number;
  lastmod?: Date | string | null;
  images?: string[];
}): SitemapUrl[] {
  const lastmod = toLastmod(input.lastmod);
  const images = input.images?.map(cleanImageUrl).filter(Boolean);

  return [
    {
      loc: absoluteUrl(input.nlPath),
      lastmod,
      changefreq: input.changefreq,
      priority: input.priority,
      images,
    },
    {
      loc: absoluteUrl(input.enPath),
      lastmod,
      changefreq: input.changefreq,
      priority: Math.max(0.1, Number((input.priority - 0.05).toFixed(2))),
      images,
    },
  ];
}

/** Only what should rank (SEO clean-up, 29 Nov 2026): home, Sunday Social and
 * its live cities, the coming dates, agenda, membership, the blog posts that
 * fit, and the legal pages. Retired pages redirect (src/lib/seo/retired.ts). */
export async function collectSitemapUrls(): Promise<SitemapUrl[]> {
  getSeoSiteUrl();
  const now = new Date();

  const urls: SitemapUrl[] = [
    ...pair({
      nlPath: localePath("nl"),
      enPath: localePath("en"),
      changefreq: "daily",
      priority: 1,
      lastmod: now,
      images: [absoluteUrl("/girls-only/hero-poster.jpg")],
    }),
    ...pair({
      nlPath: sundayTableLpPath("nl"),
      enPath: sundayTableLpPath("en"),
      changefreq: "weekly",
      priority: 0.95,
      lastmod: now,
      images: [absoluteUrl("/girls-only/table-group.jpg")],
    }),
    ...INDEXED_CITY_SLUGS.flatMap((slug) => {
      const hero = getGirlsOnlyCity(slug)?.heroImage;
      return pair({
        nlPath: sundayTableLpCityPath("nl", slug),
        enPath: sundayTableLpCityPath("en", slug),
        changefreq: "weekly",
        priority: 0.93,
        lastmod: now,
        images: [absoluteUrl(hero ?? "/girls-only/table-group.jpg")],
      });
    }),
    ...pair({
      nlPath: agendaPath("nl"),
      enPath: agendaPath("en"),
      changefreq: "daily",
      priority: 0.9,
      lastmod: now,
    }),
    ...pair({
      nlPath: jouwTafelMembershipPath("nl"),
      enPath: jouwTafelMembershipPath("en"),
      changefreq: "monthly",
      priority: 0.7,
      lastmod: now,
    }),
    ...pair({
      nlPath: ambassadorsPath("nl"),
      enPath: ambassadorsPath("en"),
      changefreq: "monthly",
      priority: 0.4,
      lastmod: now,
    }),
    ...pair({
      nlPath: blogPath("nl"),
      enPath: blogPath("en"),
      changefreq: "weekly",
      priority: 0.6,
      lastmod: now,
    }),
    ...getBlogPostsSorted().flatMap((post) =>
      pair({
        nlPath: blogPostPath("nl", post.slug),
        enPath: blogPostPath("en", post.slug),
        changefreq: "monthly",
        priority: 0.65,
        lastmod: post.updatedAt ?? post.publishedAt,
        images: [absoluteUrl(post.image)],
      }),
    ),
    ...pair({
      nlPath: privacyPath("nl"),
      enPath: privacyPath("en"),
      changefreq: "yearly",
      priority: 0.3,
      lastmod: now,
    }),
    ...pair({
      nlPath: termsPath("nl"),
      enPath: termsPath("en"),
      changefreq: "yearly",
      priority: 0.3,
      lastmod: now,
    }),
  ];

  // The coming Sundays, each with its own page.
  try {
    for (const d of await getUpcomingSundaySocialDates()) {
      if (!(INDEXED_CITY_SLUGS as readonly string[]).includes(d.citySlug)) continue;
      urls.push(
        ...pair({
          nlPath: sundayTableLocationPath("nl", d.citySlug, d.date),
          enPath: sundayTableLocationPath("en", d.citySlug, d.date),
          changefreq: "daily",
          priority: 0.85,
          lastmod: d.updatedAt ?? now,
        }),
      );
    }
  } catch (err) {
    console.error("[sitemap] failed to load Sunday Social dates", err);
  }

  return urls;
}

/**
 * Match the browser-friendly format used by sites like glazenwasser.nl:
 * single-line urlset attrs, no xhtml:link (that namespace makes Chrome
 * render the file as HTML and hide the tags).
 * Hreflang stays on page metadata — that is the primary signal for Google.
 */
export function renderSitemapXml(urls: SitemapUrl[]): string {
  const body = urls
    .map((entry) => {
      const parts = [`<url>`, `<loc>${escapeXml(entry.loc)}</loc>`];

      for (const image of entry.images ?? []) {
        parts.push(
          `<image:image>`,
          `<image:loc>${escapeXml(image)}</image:loc>`,
          `</image:image>`,
        );
      }

      parts.push(
        `<lastmod>${escapeXml(entry.lastmod)}</lastmod>`,
        `<changefreq>${entry.changefreq}</changefreq>`,
        `<priority>${entry.priority}</priority>`,
        `</url>`,
      );

      return parts.join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${body}
</urlset>
`;
}
