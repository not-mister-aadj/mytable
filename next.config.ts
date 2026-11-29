import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { retiredRedirects } from "./src/lib/seo/retired";

const nextConfig: NextConfig = {
  images: {
    formats: ["image/avif", "image/webp"],
    // Next.js 16 defaults to only allowing quality 75. The landing pages use
    // 90 and the homepage uses 100 for less visible compression on detailed
    // photos. A quality not listed here is silently coerced to the closest
    // allowed value.
    qualities: [75, 90, 100],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/sitemap",
        headers: [
          {
            key: "Content-Type",
            value: "application/xml; charset=utf-8",
          },
          {
            key: "Content-Disposition",
            value: "inline",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
        ],
      },
      {
        source: "/sitemap.xml",
        headers: [
          {
            key: "Content-Type",
            value: "application/xml; charset=utf-8",
          },
          {
            key: "Content-Disposition",
            value: "inline",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
        ],
      },
    ];
  },
  async redirects() {
    // City pages moved from /girls-only to /sunday-social. The slug pattern
    // only matches plain slugs, so the /girls-only/*.jpg images keep working.
    return [
      // The girls-only hub is gone: its old links land on Sunday Social.
      { source: "/girls-only", destination: "/sunday-social", permanent: true },
      { source: "/:locale(en|nl)/girls-only", destination: "/:locale/sunday-social", permanent: true },
      {
        source: "/girls-only/:city([a-z-]+)",
        destination: "/sunday-social/:city",
        permanent: true,
      },
      {
        source: "/:locale(en|nl)/girls-only/:city([a-z-]+)",
        destination: "/:locale/sunday-social/:city",
        permanent: true,
      },
      // The agenda concept was renamed from Sunday Table to Sunday Social.
      {
        source: "/sunday-table",
        destination: "/sunday-social",
        permanent: true,
      },
      {
        source: "/sunday-table/:path*",
        destination: "/sunday-social/:path*",
        permanent: true,
      },
      {
        source: "/:locale(en|nl)/sunday-table",
        destination: "/:locale/sunday-social",
        permanent: true,
      },
      {
        source: "/:locale(en|nl)/sunday-table/:path*",
        destination: "/:locale/sunday-social/:path*",
        permanent: true,
      },
      // Old products and blog posts that no longer fit (src/lib/seo/retired.ts).
      ...retiredRedirects(),
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  // Avoid ad-blockers blocking error reports
  tunnelRoute: "/monitoring",
});
