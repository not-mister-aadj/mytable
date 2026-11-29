/**
 * What Google should and should not find (SEO clean-up, 29 Nov 2026).
 * No path aliases here: next.config.ts imports this file for its redirects.
 */

/** Cities with Sunday Socials now: indexed and in the sitemap. Other city pages stay
 * up (waitlist) with noindex until they go live. */
export const INDEXED_CITY_SLUGS = ["rotterdam", "den-haag", "utrecht", "amsterdam", "eindhoven"] as const;

export function isIndexedCity(slug: string): boolean {
  return (INDEXED_CITY_SLUGS as readonly string[]).includes(slug);
}

/** Old products; their pages now send people to the Sunday Social. */
export const RETIRED_FORMATS = ["wine-tasting", "wine-walk", "chefs-special"] as const;

/** Blog posts that no longer fit, and where each one now goes. */
export const RETIRED_BLOG_POSTS: Record<string, "city" | "sundaySocial" | "blog"> = {
  "wijnproeverij-in-rotterdam": "city",
  "girls-only-in-welke-stad": "sundaySocial",
  "solo-naar-een-girls-only-wijnproeverij": "sundaySocial",
  "priority-list-uitgelegd": "sundaySocial",
  "wat-is-een-wijnspijs-proeverij": "blog",
  "met-vriendinnen-een-eigen-tafel": "blog",
  "vriendinnenuitje-in-nederland": "blog",
  "leuk-uitje-met-vriendinnen": "blog",
};

export function isRetiredBlogPost(slug: string): boolean {
  return slug in RETIRED_BLOG_POSTS;
}

type Redirect = { source: string; destination: string; permanent: true };

/** Permanent redirects for the retired pages, NL and EN. */
export function retiredRedirects(): Redirect[] {
  const out: Redirect[] = [];
  const active = INDEXED_CITY_SLUGS.join("|");
  for (const format of RETIRED_FORMATS) {
    for (const [from, to] of [
      ["", ""],
      ["/:locale(en|nl)", "/:locale"],
    ] as const) {
      out.push(
        { source: `${from}/${format}`, destination: `${to}/sunday-social`, permanent: true },
        // Live cities keep their city; every other city goes to the overview.
        { source: `${from}/${format}/:city(${active})`, destination: `${to}/sunday-social/:city`, permanent: true },
        { source: `${from}/${format}/:city([a-z-]+)`, destination: `${to}/sunday-social`, permanent: true },
      );
    }
  }
  for (const [slug, target] of Object.entries(RETIRED_BLOG_POSTS)) {
    for (const [from, to] of [
      ["", ""],
      ["/en", "/en"],
    ] as const) {
      const destination =
        target === "city" ? `${to}/sunday-social/rotterdam` : target === "sundaySocial" ? `${to}/sunday-social` : `${to}/blog`;
      out.push({ source: `${from}/blog/${slug}`, destination, permanent: true });
    }
  }
  return out;
}
