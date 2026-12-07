import type { Metadata } from "next";

/** The dashboard never belongs in Google. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
