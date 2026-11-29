import { Footer } from "@/components/Footer";
import { BrandLandingView } from "@/components/brand/BrandLandingView";
import { JsonLd } from "@/components/seo/JsonLd";
import { getBrandLandingLabels } from "@/i18n/get-brand-landing";
import { isValidLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { loadSoldOutSundays } from "@/lib/home-sold-out";
import { buildPageMetadata } from "@/lib/seo/metadata";
import {
  organizationJsonLd,
  websiteJsonLd,
} from "@/lib/seo/json-ld";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const revalidate = 60;

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!isValidLocale(locale)) return {};
  const labels = getBrandLandingLabels(locale as Locale);
  return buildPageMetadata({
    locale: locale as Locale,
    kind: "home",
    // What people search for, then the brand. The H1 keeps the brand line.
    title: locale === "en" ? "Meet new people over wine · MyTable" : "Nieuwe mensen ontmoeten bij een glas wijn · MyTable",
    description: labels.line,
    image: "/girls-only/hero-poster.jpg",
  });
}

export function generateStaticParams() {
  return [{ locale: "nl" }, { locale: "en" }];
}

export default async function Home({ params }: Props) {
  const { locale } = await params;
  if (!isValidLocale(locale)) notFound();

  const dict = getDictionary(locale);
  const labels = getBrandLandingLabels(locale);
  const soldOut = await loadSoldOutSundays(locale);

  return (
    <>
      <JsonLd data={[organizationJsonLd(), websiteJsonLd(locale)]} />
      <main>
        <BrandLandingView
          locale={locale}
          headerDict={dict.header}
          labels={labels}
          soldOut={soldOut}
        />
      </main>
      <div className="pb-28 lg:pb-0">
        <Footer dict={dict.footer} locale={locale} />
      </div>
    </>
  );
}
