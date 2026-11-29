import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SundayTableEventReveal } from "@/components/sunday-table-lp/SundayTableEventReveal";
import type {
  DateHighlights,
  DaySteps,
} from "@/components/sunday-table-lp/SundayTableDateDetails";
import { JsonLd } from "@/components/seo/JsonLd";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import {
  isValidLocale,
  jouwTafelMembershipPath,
  localePath,
  sundayTableLocationPath,
  sundayTableLpCityPath,
  sundayTableLpPath,
  type Locale,
} from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { sundayTableLpCityFromSlug } from "@/data/sunday-table-lp-cities";
import {
  findSundaySocialSeriesTable,
  hasSundaySocialCityPage,
  sundaySocialCityFromSlug,
} from "@/lib/sunday-social-tables";
import { getSundayTableLocation } from "@/lib/sunday-table-locations";
import { getCityPartners, type PartnerVenue } from "@/lib/partner-venues";
import {
  formatSundayTableDate,
  formatSundayTableTime,
  parseAmsterdamDateIso,
} from "@/lib/sunday-wine-table";
import { breadcrumbJsonLd, organizationJsonLd } from "@/lib/seo/json-ld";
import { absoluteUrl } from "@/lib/seo/site";
import { images } from "@/data/images";
import { seatUrgency } from "@/lib/event-display";
import { getSundayTableMotivationStats } from "@/lib/sunday-table-motivation-stats";
import { and, eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/db/index";
import { feedbackProofLabel, getFeedbackProof } from "@/lib/feedback-proof";
import { events } from "@/db/schema";

export const revalidate = 60;

type Props = {
  params: Promise<{ locale: string; city: string; date: string }>;
};

interface HeroImage {
  src: string;
  alt: string;
  position?: string;
}

/** Manually curated per-venue photos until Sunday Social locations get their
 * own image field. Other venues (including "Locatie volgt") show the photo
 * set on the event in admin, then a neutral stock photo. */
function buildVenueHeroImages(
  venueName: string,
  eventImageUrl: string | null,
  locale: Locale,
): HeroImage[] {
  if (venueName === "Bar Juni Rotterdam") {
    return [
      {
        src: "https://lh3.googleusercontent.com/grass-cs/ACvplmPKHPMZLbYmXXtC7a58PZZXLNLyYVbh6MRSFgUerRrfHIuVrFPWpbL6PJEEE7g98cQ-HZDirRJoY7D7WXBNHAZMPMDr3matKwDmgYtgoXZmnsoswO2hHtZNvhOCgJOql5VWJkywm4G80yYn=w1600-h1200-p-k-no",
        alt:
          locale === "en"
            ? "Inside Bar Juni's wine wall"
            : "De wijnmuur bij Bar Juni",
      },
      {
        src: "https://lh3.googleusercontent.com/gps-cs-s/AHRPTWl9xDO-rYp6DZNrs2MrdV4c0CybHT7EDF0ziTlIBLN1n0t3aytKQZtz2g1EPdcNOSqBNaywC3GdDzXEXf6dUw0WJXxRxFjc_kh9ra9blHRJIExyhj37RIwGqlCo7av_3o3EZwgjR3wMEbo=s1600-k-no",
        alt:
          locale === "en"
            ? "The entrance of Bar Juni Rotterdam"
            : "De ingang van Bar Juni Rotterdam",
        position: "object-top",
      },
      {
        src: "/girls-only/wine-tasting-toast.jpg",
        alt:
          locale === "en"
            ? "A full table raises a toast during a MyTable wine tasting"
            : "Een volle tafel proost tijdens een MyTable wijnproeverij",
      },
    ];
  }
  if (venueName === "Vino Victoria") {
    return [
      {
        src: "https://lh3.googleusercontent.com/grass-cs/AABkmLfmM_mNJB6V3i3BHDd13uRpL_I10Kp44XBjdjQXnJA1T6rZToAZO2Rdi_Ft1-x3zHfDOZGPnPdy1cHrqejjaGGA90i4uaFMudzhW_bEx4mlEou82dXxkE1v5-luVL0lYWhLXZ1hJha4pusf=w1600-h1200-p-k-no",
        alt:
          locale === "en"
            ? "The wine shelves at Vino Victoria"
            : "De wijnkast bij Vino Victoria",
      },
      {
        src: "https://lh3.googleusercontent.com/grass-cs/AABkmLckHvVdPHXi-K3KdQ1yWMkdkesDPShHehPn9Ovya5IRFCQa2zhLqRs2vFhARNTRuikWy4yF1st3VwfMOzqD7fSBunaK5JO-am7YqJREoI6KZXr400t1eibkz6yH9U_Fiq3UIBx_E--lTylP=w1600-h1200-p-k-no",
        alt:
          locale === "en"
            ? "A bite and a glass of wine at Vino Victoria"
            : "Een hapje en een glas wijn bij Vino Victoria",
      },
      {
        src: "/girls-only/wine-tasting-toast.jpg",
        alt:
          locale === "en"
            ? "A full table raises a toast during a MyTable wine tasting"
            : "Een volle tafel proost tijdens een MyTable wijnproeverij",
      },
    ];
  }
  if (venueName === "Bar Cava") {
    return [
      {
        src: "/venues/bar-cava-utrecht.jpg",
        alt: locale === "en" ? "The bar at Bar Cava in Utrecht" : "De bar van Bar Cava in Utrecht",
      },
      {
        src: "https://lh3.googleusercontent.com/grass-cs/AABkmLfQtb4Cex5CXMeK52EPnEuuxbJs-A5C2j0d0PY-UAOPJ9hpYcXMu1mCY_FmUUX3C5P1hGceyfgElUrZwFt2_fn9MXIdfuj--zIP4fJHeYPTQoeV7ltU7hpdOPLk16h080Cj9Io=w1600-h1200-p-k-no",
        alt:
          locale === "en"
            ? "The front of Bar Cava on the Ganzenmarkt"
            : "De gevel van Bar Cava aan de Ganzenmarkt",
      },
      {
        src: "/girls-only/wine-tasting-toast.jpg",
        alt:
          locale === "en"
            ? "A full table raises a toast during a MyTable wine tasting"
            : "Een volle tafel proost tijdens een MyTable wijnproeverij",
      },
    ];
  }
  if (eventImageUrl?.trim()) {
    return [
      {
        src: eventImageUrl.trim(),
        alt: locale === "en" ? "Wine at the table" : "Wijn aan tafel",
      },
    ];
  }
  return [
    {
      src: images.wineGlasses,
      alt: locale === "en" ? "A glass of wine being poured" : "Een glas wijn wordt ingeschonken",
    },
  ];
}


/** The seat chip as of this request (see `seatUrgency`). */
function seatChipNow(event: { capacity: number; spotsSold: number }, startsAt: string | null, locale: Locale) {
  const now = Date.now();
  return seatUrgency({ capacity: event.capacity, spotsSold: event.spotsSold, startsAt: startsAt ?? now, now, locale });
}

async function loadTicketEvent(cityName: string, startsAt: Date) {
  if (!isDbConfigured()) return null;
  const db = getDb();
  const [row] = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.experienceType, "sunday-table"),
        eq(events.city, cityName),
        eq(events.startsAt, startsAt),
        eq(events.workflowStatus, "published"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** "Sunday Social · 20-39" -> "20-39", so the bracket can be shown on its own
 * without repeating "Sunday Social" everywhere it's used on the page. */
function ageBracketFromEventName(name: string): string | null {
  const parts = name.split("·").map((part) => part.trim());
  return parts.length > 1 ? parts[parts.length - 1] : null;
}

async function loadLocation(citySlug: string, date: string) {
  const city = sundayTableLpCityFromSlug(citySlug);
  if (!city) return null;
  const table = parseAmsterdamDateIso(date);
  if (!table) return null;
  const location = await getSundayTableLocation({
    city: city.name,
    tableDate: date,
    tableType: "mixed",
  });
  if (!location) return null;
  return { city, table, location };
}

type SundaySocialPageData = {
  city: { slug: string; name: string };
  table: Date;
  location: { venueName: string; address: string };
  ticketEvent: {
    id: string;
    nameNl: string;
    nameEn: string;
    capacity: number;
    spotsSold: number;
    priceCents: number;
    imageUrl: string | null;
    /** A ladies-only table: shown as a tag. */
    femaleOnly?: boolean;
  };
  comingSoon: boolean;
  /** False while no wine bar is linked yet: the page says when it follows
   * and why, instead of naming a venue. */
  venueKnown: boolean;
  /** The neighbourhood we choose the venue in, while none is set yet. */
  venueArea: string | null;
  /** A member can book from this moment, before everyone else (ISO). */
  memberOpensAt: string | null;
  startsAt: string | null;
  spotsLeft: number;
};

/**
 * The Sunday Social on this city and date: a hand-made one (a location
 * row and its "sunday-table" event), else the table the series planned for
 * that Sunday ("jouw-tafel", the same table "Kies je zondag" shows), with
 * its venue once an admin set one.
 */
async function loadSundaySocial(citySlug: string, date: string, locale: Locale): Promise<SundaySocialPageData | null> {
  const handMade = await loadLocation(citySlug, date);
  if (handMade) {
    const ticketEvent = await loadTicketEvent(handMade.city.name, handMade.table);
    if (ticketEvent) {
      return {
        city: handMade.city,
        table: handMade.table,
        location: { venueName: handMade.location.venueName, address: handMade.location.address },
        ticketEvent,
        comingSoon: Boolean(ticketEvent.extras?.comingSoon),
        venueKnown: true,
        venueArea: null,
        memberOpensAt: null,
        startsAt: ticketEvent.startsAt.toISOString(),
        spotsLeft: Math.max(0, ticketEvent.capacity - ticketEvent.spotsSold),
      };
    }
  }
  const city = sundaySocialCityFromSlug(citySlug);
  const table = parseAmsterdamDateIso(date);
  if (!city || !table) return null;
  const series = await findSundaySocialSeriesTable(city.name, date);
  if (!series) return null;
  return {
    city,
    table,
    location: {
      venueName:
        series.venue?.name ??
        (series.venueArea
          ? locale === "en"
            ? `A wine spot in ${series.venueArea}`
            : `Een wijnlocatie in ${series.venueArea}`
          : locale === "en"
            ? "Location to be announced"
            : "Locatie volgt"),
      address: series.venue?.address ?? "",
    },
    ticketEvent: series,
    comingSoon: series.comingSoon,
    venueKnown: Boolean(series.venue),
    venueArea: series.venue ? null : series.venueArea,
    memberOpensAt: series.memberOpensAt,
    startsAt: series.startsAt,
    spotsLeft: series.closed ? 0 : Math.max(0, series.capacity - series.spotsSold),
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, city: citySlug, date } = await params;
  if (!isValidLocale(locale)) return {};
  const found = await loadSundaySocial(citySlug, date, locale as Locale);
  if (!found) return {};
  const { city, table, ticketEvent } = found;
  const ageBracket = ageBracketFromEventName(
    locale === "en" ? ticketEvent.nameEn : ticketEvent.nameNl,
  );
  const bracketSuffix = ageBracket ? ` · ${ageBracket}` : "";
  const dateLabel = formatSundayTableDate(table, locale as Locale);
  // The bar is never named here: the page shows the partner selection.
  const title = `Sunday Social${bracketSuffix} · ${dateLabel} in ${city.name} | MyTable`;
  const description =
    locale === "en"
      ? `Sunday Social in ${city.name} on ${dateLabel}, at one of our partner wine bars.`
      : `Sunday Social in ${city.name} op ${dateLabel}, bij een van onze partner-wijnbars.`;
  return {
    title,
    description,
    alternates: {
      canonical: absoluteUrl(sundayTableLocationPath(locale as Locale, city.slug, date)),
      languages: {
        nl: absoluteUrl(sundayTableLocationPath("nl", city.slug, date)),
        en: absoluteUrl(sundayTableLocationPath("en", city.slug, date)),
      },
    },
  };
}

export default async function SundayTableEventPage({ params }: Props) {
  const { locale: localeParam, city: citySlug, date } = await params;
  if (!isValidLocale(localeParam)) notFound();
  const locale = localeParam as Locale;
  const found = await loadSundaySocial(citySlug, date, locale);
  if (!found) notFound();
  const { city, table, ticketEvent, comingSoon, memberOpensAt, startsAt, spotsLeft } = found;
  const partners = await getCityPartners(city.name);
  // Filled a table at a time: the seats left at the table being filled
  // always show.
  // Far ahead the Sunday's own count, from four weeks the table being filled;
  // nothing to count means the plain "Beschikbaar" chip.
  const urgency = seatChipNow(ticketEvent, startsAt, locale === "en" ? "en" : "nl");
  const showSpotsCount = spotsLeft > 0 && urgency !== null;
  const pricePerSeatEuros = Math.round(ticketEvent.priceCents / 100);
  const ageBracket = ageBracketFromEventName(
    locale === "en" ? ticketEvent.nameEn : ticketEvent.nameNl,
  );
  // A bare "35+" doesn't read as an age on its own, so spell that out here
  // rather than in the stored event name (which stays short for titles/URLs).
  const ageBracketLabel = ageBracket
    ? `${ageBracket} ${locale === "en" ? "yrs" : "jaar"}`
    : null;
  // Only what sets this Sunday apart: an age group or ladies only. "Alle
  // leeftijden" and "Gemengd" were on nearly every Sunday and raised more
  // questions than they answered.
  const tags = [ageBracketLabel, ticketEvent.femaleOnly ? "Ladies only" : null].filter(
    (tag): tag is string => Boolean(tag),
  );
  const motivationStats = await getSundayTableMotivationStats();

  const dict = getDictionary(locale);
  const dateLabel = formatSundayTableDate(table, locale);
  const capitalizedDate =
    dateLabel.charAt(0).toLocaleUpperCase(locale === "nl" ? "nl-NL" : "en-GB") +
    dateLabel.slice(1);
  const timeLabel = formatSundayTableTime(locale);
  const pageUrl = absoluteUrl(sundayTableLocationPath(locale, city.slug, date));
  const en = locale === "en";
  // The partner bars of this city, their photos as the slideshow; the bar
  // itself is never named on this page.
  const partnerImages = partners
    .filter((p): p is PartnerVenue & { imageUrl: string } => Boolean(p.imageUrl))
    .map((p) => ({ src: p.imageUrl, alt: en ? `${p.name}, one of our partners` : `${p.name}, een van onze partners` }));
  const heroImages = partnerImages.length > 0 ? partnerImages : buildVenueHeroImages("", ticketEvent.imageUrl, locale);
  const venueLabel: string | null = null;
  const menuVenue: string | null = null;
  const venueTeam = en
    ? venueLabel
      ? `the team at ${venueLabel}`
      : "the team at the venue"
    : venueLabel
      ? `het team van ${venueLabel}`
      : "het team van de zaak";

  const highlights: DateHighlights = {
    eyebrow: en ? "Highlights" : "Hoogtepunten",
    title: en ? "A Sunday you won't forget" : "Een zondag die je niet snel vergeet",
    prevLabel: en ? "Previous" : "Vorige",
    nextLabel: en ? "Next" : "Volgende",
    items: [
      {
        title: en ? "Places we love" : "Plekken die wij goed vinden",
        body: en
          ? "No tourist spots. Bars where we like to sit ourselves, for the wine and for the atmosphere."
          : "Geen toeristische zaken. Bars waar wij zelf graag zitten, om de wijn en om de sfeer.",
        image: {
          src: "/girls-only/wine-tasting-toast.jpg",
          alt: en ? "A table raising their glasses" : "Een tafel die het glas heft",
        },
      },
      {
        title: en ? "A table that fits" : "Een tafel die klopt",
        body: en
          ? "Everyone at the table is in the mood for it. The day before, you already know who's joining."
          : "Iedereen aan tafel heeft er zin in. De dag ervoor weet je al wie er aanschuiven.",
        image: {
          src: "/girls-only/wine-tasting-conversation.jpg",
          alt: en ? "Guests in conversation at a MyTable table" : "Gasten in gesprek aan een MyTable-tafel",
        },
      },
      {
        title: en ? "Picks from the menu" : "Aanraders van de kaart",
        body: en
          ? `From us beforehand, and on the day from ${venueTeam}. All you do is choose.`
          : `Van ons vooraf, en ter plekke van ${venueTeam}. Jij hoeft alleen te kiezen.`,
        image: {
          src: "/girls-only/smiling-glasses.jpg",
          alt: en ? "A guest laughing with a glass of wine" : "Een lachende gast met een glas wijn",
        },
      },
    ],
  };

  // No wine bar yet: the heading is the date and city, and the page says
  // when the venue follows (7 days before) and why it is not named yet.
  const revealDate = formatSundayTableDate(new Date(table.getTime() - 7 * 24 * 60 * 60 * 1000), locale);
  const venuePending = {
    heading: `${capitalizedDate} in ${city.name}`,
    city: en ? "At one of our partners" : "Bij een van onze partners",
    note: en ? `Where, you'll hear by ${revealDate}` : `Waar, hoor je uiterlijk ${revealDate}`,
  };
  const pendingFaq = {
    question: en ? "Where is it?" : "Waar is het?",
    answer: en
      ? `At one of our partner bars in ${city.name}. Which bar it is, and which table you sit at, we decide once we know who is coming. You'll get the venue by email at least 7 days before. Club members see where we reserved when they book, and pick their bar themselves.`
      : `Bij een van onze partner-bars in ${city.name}. Welke bar het wordt en aan welke tafel je zit, bepalen we als we weten wie er komen. Uiterlijk 7 dagen van tevoren krijg je de locatie per mail. Club members zien bij het boeken waar we gereserveerd hebben en kiezen zelf hun bar.`,
  };
  const partnerSelection = {
    eyebrow: en ? `Our partner selection in ${city.name}` : `Onze partnerselectie in ${city.name}`,
    title: en ? "Bars we pick ourselves" : "Bars die wij zelf uitkiezen",
    body: en
      ? "No tourist spots, only places where we like to sit ourselves. Each Sunday we reserve at one or more of these bars. Which bar you're at, you'll hear 7 days before."
      : "Geen toeristische zaken, alleen plekken waar we zelf graag zitten. Per zondag reserveren we bij een of meer van deze bars. Bij welke bar jij zit, hoor je 7 dagen van tevoren.",
    memberTitle: en ? "Club member? Then you pick your bar." : "Club member? Dan kies je zelf je bar.",
    memberBody: en
      ? "Club members see in advance where we reserved, and choose which bar they join."
      : "Club members zien vooraf waar we gereserveerd hebben en kiezen zelf bij welke bar ze aanschuiven.",
    memberCta: en ? "Become a club member" : "Word club member",
    memberHref: jouwTafelMembershipPath(locale),
    prevLabel: en ? "Previous" : "Vorige",
    nextLabel: en ? "Next" : "Volgende",
    partners: partners.map((p) => ({ id: p.id, name: p.name, area: p.area, atmosphere: p.atmosphere, imageUrl: p.imageUrl })),
  };

  const daySteps: DaySteps = {
        eyebrow: en ? "In four steps" : "In vier stappen",
        title: en ? "How it works" : "Zo werkt het",
        steps: [
          {
            title: en ? "Book your seat" : "Je boekt je plek",
            body: en
              ? "Your ticket reserves a seat at one of our tables."
              : "Met je ticket reserveer je een plek aan een van onze tafels.",
          },
          {
            title: en ? "We set the tables" : "Wij delen de tafels in",
            body: en
              ? "By age and by what you chose when booking."
              : "Op leeftijd en op wat je bij het boeken koos.",
          },
          {
            title: en ? "The venue by email" : "De locatie per mail",
            body: en ? `By ${revealDate} at the latest.` : `Uiterlijk ${revealDate}.`,
          },
          {
            title: en ? "Sunday at 2:00 PM" : "Zondag om 14:00 schuif je aan",
            body: en
              ? "Plan for two to three hours. Or longer, if it clicks."
              : "Reken op twee tot drie uur. Of langer, als het klikt.",
          },
        ],
      };

  // Under the buy button, so its length never pushes the button out of view.
  // Four ticks plus the note, one thing per line.
  const included = en
    ? {
        title: `What you get for €${pricePerSeatEuros}`,
        items: [
          "A seat at a table with 4 to 6 new people",
          "A place we picked for you",
          "An email the day before with who's joining",
          "Our tips from the menu",
        ],
        note: "Your ticket is your seat at the table. What you drink and eat, you order yourself from the menu.",
      }
    : {
        title: `Wat je krijgt voor €${pricePerSeatEuros}`,
        items: [
          "Een plek aan tafel met 4 tot 6 nieuwe mensen",
          "Een zaak die wij voor je uitkozen",
          "De dag ervoor een mail met wie er aanschuiven",
          "Onze tips van de kaart",
        ],
        note: "Je ticket is je plek aan tafel. Wat je drinkt en eet, bestel je zelf van de kaart.",
      };

  const copy =
    locale === "en"
      ? {
          eyebrow: `Sunday Social · ${city.name}${ageBracket ? ` · ${ageBracket}` : ""}`,
          introLead: "Good wine tastes better in good company.",
          intro:
            "MyTable is a wine club for people who love a good glass and a good conversation. We reserve tables at one of our partner bars. You join one of those tables, with four to six easygoing people your own age.",
          detailsLabel: "Details",
          dateFieldLabel: "Date",
          venueFieldLabel: "Venue",
          ticketsLeftLabel: urgency?.text ?? "",
          availableChipLabel: "Available",
          soldOutChipLabel: "Sold out",
          comingSoonChipLabel: "Coming soon",
          comingSoonTitle: "Registration opens soon",
          comingSoonBody:
            "We're finalizing the venue for this table. Leave your email and we'll let you know the moment registration opens.",
          comingSoonEmailLabel: "Email",
          comingSoonSubmitLabel: "Notify me",
          comingSoonSuccessLabel: "Done. We'll email you as soon as it's open.",
          comingSoonErrorLabel: "Something went wrong. Please try again.",
          bookingEmailLabel: "Email",
          bookingNameLabel: "Name",
          bookingSeatsLabel: "Tickets",
          bookingSeatOneLabel: "1 ticket",
          bookingSeatTwoLabel: "2 tickets",
          bookingLanguageLabel: "Table language",
          bookingLanguageDutchLabel: "Dutch",
          bookingLanguageEnglishLabel: "English",
          bookingLanguageBothLabel: "No preference",
          bookingCtaLabel: "Buy your ticket",
          bookingCtaLabelPlural: "Buy your tickets",
          bookingSoldOutLabel: "This table is fully booked.",
          bookingGuarantees: ["Secure payment via iDEAL", "Free rescheduling up to 7 days before"],
          bookingErrorLabel: "Something went wrong. Please try again.",
          englishComingSoon: {
            title: "English-speaking tables are coming",
            body: `This table is held in Dutch. Speak Dutch too? Pick "No preference" and join us. Prefer English? We'll let you know first when the first English-speaking table in ${city.name === "Den Haag" ? "The Hague" : city.name} opens.`,
            cta: "Keep me posted",
            success: "Great, you'll be the first to know.",
            error: "Something went wrong. Please try again.",
          },
          shareLabel: "Share",
          shareCopiedLabel: "Link copied",
          shareTitle: `Sunday Social · ${dateLabel} in ${city.name}`,
          statsEyebrow: "Why people come to MyTable",
          statsTitle: "Sound familiar? Here's what we see across all our events",
          stats: [
            { value: `${motivationStats.meetNewPeople}%`, label: "come to meet new people" },
            { value: `${motivationStats.solo}%`, label: "come solo" },
            { value: `${motivationStats.discoverPlaces}%`, label: "want to discover a new place" },
            { value: `${motivationStats.justForFun}%`, label: "just come for good company" },
          ],
          faqEyebrow: "Questions",
          faqTitle: "Still on the fence? Here are the answers",
          faqItems: [
            {
              question: "What is Sunday Social?",
              answer:
                "One table full of new faces, at one of the best spots in the city. You book a seat, sit down with people you don't know yet, and discover a new place together. Along the way, we share our own wine and food pairing picks.",
            },
            {
              question: "Who's this table for?",
              answer:
                "Wine lovers and curious tasters up for good conversation. You don't need to bring anyone either: most guests come solo.",
            },
            {
              question: "What does it cost?",
              answer:
                "€10 for your seat. That's it. Drinks and bites you order and pay for yourself, straight from the menu. That menu changes regularly, so the day before, we email our own picks.",
            },
            {
              question: "Do I need to worry about allergies or dietary needs?",
              answer:
                `Not in advance. You order your own dishes from ${menuVenue ? `${menuVenue}'s` : "the venue's"} menu, so you simply pick what works for you. Need something specific? Just let the staff know on the spot.`,
            },
            {
              question: "What if I don't click with anyone at the table?",
              answer:
                "Give it a chance, more often than not it turns out to be a lot of fun, especially after the first glass of wine. Really doesn't click? Let us know within 48 hours and we'll find a solution together.",
            },
            {
              question: "How long does it last?",
              answer:
                "Plan for 2 to 3 hours. Some groups stay longer or head out to eat together afterward, as long as the venue's fine with it. Want to leave early, for whatever reason? That's fine too.",
            },
            {
              question: "Can I cancel or reschedule?",
              answer:
                "Cancelling isn't possible. You can move to a different Sunday Social for free up to 7 days in advance, through the link in your mail.",
            },
          ],
        }
      : {
          eyebrow: `Sunday Social · ${city.name}${ageBracket ? ` · ${ageBracket}` : ""}`,
          introLead: "Goede wijn smaakt beter in goed gezelschap.",
          intro:
            "MyTable is een wijnclub voor mensen die houden van een mooi glas en een goed gesprek. Wij reserveren tafels bij een van onze partner-bars. Jij schuift aan bij een van die tafels, met vier tot zes gezellige mensen van je leeftijd.",
          detailsLabel: "Details",
          dateFieldLabel: "Datum",
          venueFieldLabel: "Locatie",
          ticketsLeftLabel: urgency?.text ?? "",
          availableChipLabel: "Beschikbaar",
          soldOutChipLabel: "Uitverkocht",
          comingSoonChipLabel: "Binnenkort bekend",
          comingSoonTitle: "Aanmelden opent binnenkort",
          comingSoonBody:
            "We ronden de locatie voor deze tafel nog af. Laat je e-mail achter, dan laten we je weten zodra het aanmelden open gaat.",
          comingSoonEmailLabel: "E-mail",
          comingSoonSubmitLabel: "Hou me op de hoogte",
          comingSoonSuccessLabel: "Gelukt. We mailen je zodra het open gaat.",
          comingSoonErrorLabel: "Er ging iets mis. Probeer het opnieuw.",
          bookingEmailLabel: "E-mail",
          bookingNameLabel: "Naam",
          bookingSeatsLabel: "Tickets",
          bookingSeatOneLabel: "1 ticket",
          bookingSeatTwoLabel: "2 tickets",
          bookingLanguageLabel: "Taal aan tafel",
          bookingLanguageDutchLabel: "Nederlands",
          bookingLanguageEnglishLabel: "Engels",
          bookingLanguageBothLabel: "Maakt niet uit",
          bookingCtaLabel: "Koop je ticket",
          bookingCtaLabelPlural: "Koop je tickets",
          bookingSoldOutLabel: "Deze tafel zit vol.",
          bookingGuarantees: ["Veilig betalen via iDEAL", "Kosteloos verzetten tot 7 dagen vooraf"],
          bookingErrorLabel: "Er ging iets mis. Probeer het opnieuw.",
          // In English on the Dutch page too: whoever sees this just said
          // they'd rather speak English. Only the button name stays Dutch,
          // since that's what the button on this page says.
          englishComingSoon: {
            title: "English-speaking tables are coming",
            body: `This table is held in Dutch. Speak Dutch too? Pick "Maakt niet uit" (no preference) and join us. Prefer English? We'll let you know first when the first English-speaking table in ${city.name === "Den Haag" ? "The Hague" : city.name} opens.`,
            cta: "Keep me posted",
            success: "Great, you'll be the first to know.",
            error: "Something went wrong. Please try again.",
          },
          shareLabel: "Delen",
          shareCopiedLabel: "Link gekopieerd",
          shareTitle: `Sunday Social · ${dateLabel} in ${city.name}`,
          statsEyebrow: "Waarom mensen bij MyTable komen",
          statsTitle: "Herkenbaar? Dit blijkt uit de data van al onze events",
          stats: [
            { value: `${motivationStats.meetNewPeople}%`, label: "komt om nieuwe mensen te ontmoeten" },
            { value: `${motivationStats.solo}%`, label: "komt in z'n eentje" },
            { value: `${motivationStats.discoverPlaces}%`, label: "wil een nieuwe plek ontdekken" },
            { value: `${motivationStats.justForFun}%`, label: "komt gewoon voor de gezelligheid" },
          ],
          faqEyebrow: "Vragen",
          faqTitle: "Nog twijfels? Hier zijn de antwoorden",
          faqItems: [
            {
              question: "Wat is Sunday Social?",
              answer:
                "Eén tafel vol nieuwe gezichten, bij een van de leukste plekken van de stad. Je boekt een plek, schuift aan met mensen die je nog niet kent, en ontdekt samen een nieuwe plek. Onderweg geven wij onze eigen wijnspijs-aanraders mee.",
            },
            {
              question: "Voor wie is deze tafel?",
              answer:
                "Voor wijnliefhebbers en nieuwsgierige proevers die zin hebben in een goed gesprek. Je hoeft niemand mee te nemen: de meeste gasten komen solo.",
            },
            {
              question: "Wat kost het?",
              answer:
                "€10 voor je plek aan tafel. Meer niet. Drankjes en bites bestel en betaal je zelf ter plekke, rechtstreeks van de kaart. Die kaart wisselt regelmatig, dus een dag van tevoren mailen we onze aanraders.",
            },
            {
              question: "Moet ik rekening houden met allergieën of dieetwensen?",
              answer:
                `Nee, dat hoeft niet vooraf. Je bestelt je eigen gerechten van de kaart ${menuVenue ? `bij ${menuVenue}` : "van de zaak"}, dus je kiest gewoon wat bij jou past. Heb je toch iets bijzonders nodig? Geef het gerust aan bij de bediening ter plekke.`,
            },
            {
              question: "Wat als ik niemand tof vind aan tafel?",
              answer:
                "Geef het een kans: vaak merk je dat het toch gezellig is, zeker na het eerste wijntje. Klikt het echt niet? Laat het ons binnen 48 uur weten, dan zoeken we samen naar een oplossing.",
            },
            {
              question: "Hoe lang duurt het?",
              answer:
                "Reken op 2 tot 3 uur. Sommige groepen blijven langer hangen of gaan samen nog ergens eten, zolang de bar dat prima vindt. Wil je eerder weg, om wat voor reden dan ook? Dat kan gewoon.",
            },
            {
              question: "Kan ik annuleren of verplaatsen?",
              answer:
                "Annuleren is niet mogelijk. Wel kun je tot 7 dagen van tevoren gratis verzetten naar een andere Sunday Social, via de link in je mail.",
            },
          ],
        };

  return (
    <>
      <JsonLd
        data={[
          organizationJsonLd(),
          breadcrumbJsonLd(pageUrl, [
            { name: "Home", path: localePath(locale) },
            { name: "Sunday Social", path: sundayTableLpPath(locale) },
            {
              name: city.name,
              path: hasSundaySocialCityPage(city.slug) ? sundayTableLpCityPath(locale, city.slug) : sundayTableLpPath(locale),
            },
            { name: capitalizedDate, path: sundayTableLocationPath(locale, city.slug, date) },
          ]),
        ]}
      />
      <Header dict={dict.header} locale={locale} />
      <main className="bg-cream">
        <SundayTableEventReveal
          locale={locale}
          proofLabel={feedbackProofLabel(await getFeedbackProof(), locale === "en" ? "en" : "nl")}
          quickFacts={locale === "en" ? ["Table of 4 to 6, around your age", "A place we pick", "Our wine tips"] : ["Tafel van 4 tot 6, rond jouw leeftijd", "Een zaak die wij kiezen", "Onze wijntips"]}
          dateLabel={capitalizedDate}
          timeLabel={timeLabel}
          venuePending={venuePending}
          partnerSelection={partnerSelection}
          heroImages={heroImages}
          introLead={copy.introLead}
          intro={copy.intro}
          eyebrow={copy.eyebrow}
          tags={tags}
          detailsLabel={copy.detailsLabel}
          dateFieldLabel={copy.dateFieldLabel}
          venueFieldLabel={copy.venueFieldLabel}
          shareUrl={pageUrl}
          shareLabel={copy.shareLabel}
          shareCopiedLabel={copy.shareCopiedLabel}
          shareTitle={copy.shareTitle}
          statsEyebrow={copy.statsEyebrow}
          statsTitle={copy.statsTitle}
          stats={copy.stats}
          faqEyebrow={copy.faqEyebrow}
          faqTitle={copy.faqTitle}
          faqItems={[pendingFaq, ...copy.faqItems]}
          eventId={ticketEvent.id}
          spotsLeft={spotsLeft}
          showSpotsCount={showSpotsCount}
          pricePerSeatEuros={pricePerSeatEuros}
          comingSoon={comingSoon}
          memberOpensAt={memberOpensAt}
          startsAt={startsAt}
          ticketsLeftLabel={copy.ticketsLeftLabel}
          availableChipLabel={copy.availableChipLabel}
          soldOutChipLabel={copy.soldOutChipLabel}
          comingSoonChipLabel={copy.comingSoonChipLabel}
          comingSoonTitle={copy.comingSoonTitle}
          comingSoonBody={copy.comingSoonBody}
          comingSoonEmailLabel={copy.comingSoonEmailLabel}
          comingSoonSubmitLabel={copy.comingSoonSubmitLabel}
          comingSoonSuccessLabel={copy.comingSoonSuccessLabel}
          comingSoonErrorLabel={copy.comingSoonErrorLabel}
          bookingEmailLabel={copy.bookingEmailLabel}
          bookingNameLabel={copy.bookingNameLabel}
          bookingSeatsLabel={copy.bookingSeatsLabel}
          bookingSeatOneLabel={copy.bookingSeatOneLabel}
          bookingSeatTwoLabel={copy.bookingSeatTwoLabel}
          bookingLanguageLabel={copy.bookingLanguageLabel}
          bookingLanguageDutchLabel={copy.bookingLanguageDutchLabel}
          bookingLanguageEnglishLabel={copy.bookingLanguageEnglishLabel}
          bookingLanguageBothLabel={copy.bookingLanguageBothLabel}
          bookingCtaLabel={copy.bookingCtaLabel}
          bookingCtaLabelPlural={copy.bookingCtaLabelPlural}
          bookingSoldOutLabel={copy.bookingSoldOutLabel}
          bookingGuarantees={copy.bookingGuarantees}
          bookingErrorLabel={copy.bookingErrorLabel}
          perSeatLabel={locale === "en" ? "per seat" : "per plek"}
          cityName={city.name}
          englishComingSoon={copy.englishComingSoon}
          highlights={highlights}
          daySteps={daySteps}
          included={included}
          sectionNavLabels={
            en
              ? {
                  overview: "Overview",
                  highlights: "Highlights",
                  howItWorks: "How it works",
                  venue: "Partners",
                  reviews: "Reviews",
                  faq: "FAQ",
                  share: "Share",
                  copied: "Link copied",
                }
              : {
                  overview: "Overzicht",
                  highlights: "Hoogtepunten",
                  howItWorks: "Zo werkt het",
                  venue: "Partners",
                  reviews: "Ervaringen",
                  faq: "Vragen",
                  share: "Delen",
                  copied: "Link gekopieerd",
                }
          }
        />
      </main>
      <Footer dict={dict.footer} locale={locale} />
    </>
  );
}
