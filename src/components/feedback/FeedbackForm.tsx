"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { bookFreeSeatAction, completeFeedbackAction, saveFeedbackAction, uploadFeedbackPhotoAction } from "@/app/[locale]/hoe-was-het/[token]/actions";
import { PhotoCropper } from "@/components/PhotoCropper";
import type { FeedbackPage, FeedbackState, Mood } from "@/lib/feedback";
import { DISLIKED_LABELS, DISLIKED_REASONS, LIKED_LABELS, LIKED_REASONS, SPEND_LABELS, SPEND_LABELS_EN, SPEND_RANGES, orderFor } from "@/lib/feedback-reasons";

const COPY = {
  nl: {
    moodTitle: (name: string, venue: string | null, city: string) =>
      `${name ? `Hoi ${name}, hoe` : "Hoe"} was je middag ${venue ? `bij ${venue}` : `in ${city}`}?`,
    moodSub: "Een paar korte vragen, 1 minuut.",
    moods: { great: "Geweldig", good: "Leuk", meh: "Matig", bad: "Niet leuk" } as Record<Mood, string>,
    photoAdd: "Foto toevoegen",
    photoChange: "Wijzig",
    photoBusy: "Bezig…",
    photoError: "Je foto opslaan lukte niet. Probeer het opnieuw.",
    thanks: (name: string) => (name ? `Dank je, ${name}!` : "Dank je!"),
    thanksSub: "We lezen alles.",
    reservePrice: "Reserveer · €10",
    known: (n: number) => (n === 1 ? "1 persoon met wie je het gezellig had is er ook bij" : `${n} mensen met wie je het gezellig had zijn er ook bij`),
    memberLine: "Vaker komen? Als club member ben je elke Sunday Social welkom voor €10 per maand.",
    memberLink: "Word club member",
    missingQuiet: "Was er iemand van je tafel niet? Tik wie, alleen voor ons.",
    venueKicker: "De bar",
    venue: (venue: string) => `En ${venue} zelf?`,
    venueHint: "De plek, de wijn, de bediening.",
    stars: (n: number) => (n === 1 ? "1 ster" : `${n} sterren`),
    spendTitle: "Wat gaf je ongeveer uit?",
    spendHint: "Aan drankjes en hapjes, per persoon. Zonder je ticket.",
    liked: "Wat maakte het zo leuk?",
    likedGood: "Wat vond je het leukst?",
    improve: "Wat kan beter?",
    pickHint: "Tik aan wat klopt, meer mag ook.",
    improveHint: "Tik aan wat klopt, meer mag ook. Alleen voor ons, we lezen alles.",
    more: "Vertel er iets meer over (mag ook leeg)",
    wantTitle: "Wie wil je vaker zien?",
    wantNote: "Tik wie je graag terugziet. Kiezen jullie elkaar, dan zetten we jullie eerder weer bij elkaar. Niemand ziet wat je aanvinkt.",
    othersTitle: "Iemand van een andere tafel gesproken?",
    othersNote: "Kiezen jullie elkaar, dan zetten we jullie eerder bij elkaar. Niemand ziet wat je aanvinkt.",
    othersPicked: "Ook gekozen:",
    othersSee: (n: number) => `Bekijk de andere tafels (${n} ${n === 1 ? "gast" : "gasten"})`,
    othersTip: "Je kreeg een tip over",
    othersDone: "Klaar",
    table: (n: number) => `Tafel ${n}`,
    otherTable: "Andere tafel",
    me: "Jij",
    photoAddShort: "+ foto",
    photoWhy: "Voeg een profielfoto toe, dan herkennen anderen je makkelijker.",
    nextTitle: "Je volgende zondag",
    seats: (n: number) => `nog ${n} ${n === 1 ? "plek" : "plekken"}`,
    reserve: "Reserveer",
    noNext: "Bekijk de Sunday Socials",
    contact: "Mogen we contact met je opnemen om het goed te maken?",
    save: "Versturen",
    next: "Volgende",
    skip: "Overslaan",
    back: "Terug",
    saving: "Bezig…",
    thanksSorry: "Dank je dat je het eerlijk zegt.",
    sorryBody:
      "Niet elke tafel klikt meteen, dat hoort erbij. Elke Sunday Social zit je met andere mensen, en met wat je ons net vertelde delen we je de volgende keer beter in.",
    freeTitle: "Je volgende ticket is op ons",
    freeBody: "Boek hier gratis je ticket voor de volgende Sunday Social.",
    freeCta: "Reserveer gratis",
    freeSmall: "Alleen als je nu hier boekt · eenmalig · voor jezelf",
    freeDone: (label: string) => `Je gratis ticket staat: ${label}. De bevestiging komt in je mail.`,
    freeBooked: (label: string) => `Je gratis ticket staat al: ${label}.`,
    freeFull: "Die datum is net vol. Kies een andere.",
    error: "Opslaan lukte niet. Probeer het opnieuw.",
  },
  en: {
    moodTitle: (name: string, venue: string | null, city: string) =>
      `${name ? `Hi ${name}, how` : "How"} was your afternoon ${venue ? `at ${venue}` : `in ${city}`}?`,
    moodSub: "A few short questions, 1 minute.",
    moods: { great: "Amazing", good: "Nice", meh: "So-so", bad: "Not great" } as Record<Mood, string>,
    photoAdd: "Add photo",
    photoChange: "Change",
    photoBusy: "Saving…",
    photoError: "Saving your photo didn't work. Please try again.",
    thanks: (name: string) => (name ? `Thank you, ${name}!` : "Thank you!"),
    thanksSub: "We read everything.",
    reservePrice: "Reserve · €10",
    known: (n: number) => (n === 1 ? "1 person you had a good time with is coming too" : `${n} people you had a good time with are coming too`),
    memberLine: "Coming more often? As a club member you're welcome at every Sunday Social for €10 a month.",
    memberLink: "Become a club member",
    missingQuiet: "Was anyone from your table not there? Tap who, only for us.",
    venueKicker: "The bar",
    venue: (venue: string) => `And ${venue} itself?`,
    venueHint: "The place, the wine, the service.",
    stars: (n: number) => (n === 1 ? "1 star" : `${n} stars`),
    spendTitle: "Roughly what did you spend?",
    spendHint: "On drinks and bites, per person. Without your ticket.",
    liked: "What made it so good?",
    likedGood: "What did you like most?",
    improve: "What could be better?",
    pickHint: "Tap what fits, more than one is fine.",
    improveHint: "Tap what fits, more than one is fine. Only for us, we read everything.",
    more: "Tell us a bit more (optional)",
    wantTitle: "Who would you like to see again?",
    wantNote: "Tap who you'd like to see again. If you choose each other, we're more likely to seat you together again. Nobody sees what you tick.",
    othersTitle: "Talked to someone from another table?",
    othersNote: "If you choose each other, we're more likely to seat you together. Nobody sees what you tick.",
    othersPicked: "Also chosen:",
    othersSee: (n: number) => `See the other tables (${n} ${n === 1 ? "guest" : "guests"})`,
    othersTip: "You got a tip about",
    othersDone: "Done",
    table: (n: number) => `Table ${n}`,
    otherTable: "Another table",
    me: "You",
    photoAddShort: "+ photo",
    photoWhy: "Add a profile photo so others recognise you more easily.",
    nextTitle: "Your next Sunday",
    seats: (n: number) => `${n} ${n === 1 ? "seat" : "seats"} left`,
    reserve: "Reserve",
    noNext: "See the Sunday Socials",
    contact: "May we contact you to make it right?",
    save: "Send",
    next: "Next",
    skip: "Skip",
    back: "Back",
    saving: "Saving…",
    thanksSorry: "Thank you for being honest.",
    sorryBody:
      "Not every table clicks straight away, that's part of it. Every Sunday Social you sit with different people, and with what you just told us we'll seat you better next time.",
    freeTitle: "Your next ticket is on us",
    freeBody: "Book your ticket for the next Sunday Social here, for free.",
    freeCta: "Book for free",
    freeSmall: "Only when you book here now · one time only · for yourself",
    freeDone: (label: string) => `Your free ticket is booked: ${label}. The confirmation is on its way to your inbox.`,
    freeBooked: (label: string) => `Your free ticket is already booked: ${label}.`,
    freeFull: "That date just filled up. Pick another one.",
    error: "Saving didn't work. Please try again.",
  },
} as const;

/** 1 to 5 stars; the stars up to the one tapped light up. */
function Stars({ value, onPick, label }: { value: number | null; onPick: (n: number) => void; label: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const lit = hover ?? value ?? 0;
  return (
    <div className="mt-4 flex gap-1" onMouseLeave={() => setHover(null)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onPick(n)}
          onMouseEnter={() => setHover(n)}
          aria-label={label(n)}
          aria-pressed={value === n}
          className="rounded-lg p-1 transition hover:scale-110"
        >
          <svg viewBox="0 0 24 24" className={`h-10 w-10 transition ${n <= lit ? "fill-gold text-gold" : "fill-transparent text-wine/25"}`} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
            <path d="M12 2.8l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.3l-5.7 3 1.1-6.3-4.6-4.5 6.4-.9z" />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** Only the two outer faces get a word, so the words don't steer the answer. */
/** The four answers as tiles, the same faces as in the mail. */
const MOOD_EMOJI: Record<Mood, string> = { great: "😍", good: "🙂", meh: "😐", bad: "🙁" };

function Faces({ value, onPick, labels }: { value: Mood | null; onPick: (m: Mood) => void; labels: Record<Mood, string> }) {
  return (
    <div className="mt-6 grid grid-cols-4 gap-2 sm:gap-3">
      {(["great", "good", "meh", "bad"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onPick(m)}
          aria-pressed={value === m}
          className={`flex flex-col items-center gap-1 rounded-2xl border bg-white px-1 pb-2.5 pt-3 transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy/50 sm:pb-3.5 sm:pt-4 ${
            value === m
              ? "border-burgundy bg-burgundy/[0.06] shadow-[0_6px_18px_rgba(90,15,27,0.12)]"
              : value
                ? "border-wine/10 opacity-45 hover:opacity-80"
                : "border-wine/10 hover:border-burgundy/40 hover:shadow-[0_6px_18px_rgba(43,13,18,0.07)]"
          }`}
        >
          <span aria-hidden className="text-[2rem] leading-tight sm:text-[2.4rem]">
            {MOOD_EMOJI[m]}
          </span>
          <span className="whitespace-nowrap text-[0.78rem] font-semibold text-wine sm:text-sm">{labels[m]}</span>
        </button>
      ))}
    </div>
  );
}

const card = "rounded-3xl border border-gold/30 bg-cream px-6 py-7 shadow-[0_20px_50px_rgba(43,13,18,0.06)] sm:px-8";
const field =
  "mt-2 w-full rounded-xl border border-wine/15 bg-white px-3.5 py-2.5 text-sm text-wine shadow-sm placeholder:text-wine/35 focus:border-burgundy/40 focus:outline-none focus:ring-2 focus:ring-burgundy/10";

/** Links from the last screen carry where they came from, so a booking made
 * after the feedback shows as "feedback" in the sources (utm_content: which button). */
function fromFeedback(href: string, content: string): string {
  const [rest, hash] = href.split("#");
  const url = new URL(rest!, "https://www.mytable.club");
  url.searchParams.set("utm_source", "mytable");
  url.searchParams.set("utm_medium", "feedback");
  url.searchParams.set("utm_campaign", "feedback");
  url.searchParams.set("utm_content", content);
  return `${url.pathname}${url.search}${hash ? `#${hash}` : ""}`;
}

type Step = "mood" | "venue" | "liked" | "improve" | "want";

/** One question per screen. Who they'd like to see again comes first, before
 * anyone drops off; when the mood came first (tapped in the mail) it stays
 * the first step and "want" follows, except after "Niet leuk": then first
 * what could be better (7 Dec 2026). */
function stepsFor(mood: Mood | null, hasMates: boolean, moodFirst: boolean): Step[] {
  const okish = mood === "great" || mood === "good";
  const want: Step[] = hasMates ? ["want"] : [];
  const reasons: Step[] = [...(okish ? (["liked"] as const) : []), ...(mood && mood !== "great" ? (["improve"] as const) : [])];
  if (moodFirst) return mood === "bad" ? ["mood", "improve", ...want, "venue"] : ["mood", ...want, "venue", ...reasons];
  return [...want, "mood", "venue", ...reasons];
}

export function FeedbackForm({
  page,
  token,
  mailAnswer = null,
  mailPick = null,
}: {
  page: FeedbackPage;
  token: string;
  /** The answer tapped in the mail. */
  mailAnswer?: Mood | null;
  /** A tablemate's name tapped in the mail (their booking id). */
  mailPick?: string | null;
}) {
  const t = COPY[page.locale];
  const venue = page.venueName ?? page.city;
  // A tap in the mail is the first answer, unless they answered before.
  // The last tap in a mail counts, also over an earlier answer.
  const fromMail = !page.saved.completed && mailAnswer !== page.saved.mood ? mailAnswer : null;
  // A name tapped in the mail: one of their tablemates, added to who they picked.
  const pickFromMail = !page.saved.completed && mailPick && page.tablemates.some((m) => m.bookingId === mailPick) && !page.saved.wantToSee.includes(mailPick) ? mailPick : null;
  const [state, setState] = useState<FeedbackState>(() => ({
    ...page.saved,
    ...(fromMail ? { mood: fromMail } : {}),
    ...(pickFromMail ? { wantToSee: [...page.saved.wantToSee, pickFromMail] } : {}),
  }));
  // The order is set once: mood first when it came from the mail or an earlier visit.
  const [moodFirst] = useState(() => Boolean(fromMail ?? page.saved.mood));
  // Back on the page after finishing (for instance as a new member): the last screen.
  const [sent, setSent] = useState(page.saved.completed);
  // Came through an answer in the mail: on with the next question.
  const [step, setStep] = useState(() => {
    if (page.saved.completed) return 0;
    if (fromMail) return 1;
    if (mailPick) return Math.max(0, stepsFor(page.saved.mood, page.tablemates.length > 0, Boolean(page.saved.mood)).indexOf("want"));
    return 0;
  });
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  // Saved from the browser, not when the link is fetched: a mail scanner
  // that opens the link leaves no answer behind.
  const savedFromMail = useRef(false);
  useEffect(() => {
    if ((!fromMail && !pickFromMail) || savedFromMail.current) return;
    savedFromMail.current = true;
    start(async () => {
      const r = await saveFeedbackAction(token, {
        ...(fromMail ? { mood: fromMail } : {}),
        ...(pickFromMail ? { wantToSee: [...page.saved.wantToSee, pickFromMail] } : {}),
      });
      setError(!r.ok);
    });
  }, [fromMail, pickFromMail, token, page.saved.wantToSee]);
  const likedOrder = useMemo(() => orderFor(LIKED_REASONS, page.bookingId), [page.bookingId]);
  const dislikedOrder = useMemo(() => orderFor(DISLIKED_REASONS, page.bookingId), [page.bookingId]);

  const save = (patch: Partial<FeedbackState>) => {
    setState((s) => ({ ...s, ...patch }));
    start(async () => {
      const r = await saveFeedbackAction(token, patch);
      setError(!r.ok);
    });
  };

  const okish = state.mood === "great" || state.mood === "good";
  const hasMates = page.tablemates.length > 0;
  const steps = stepsFor(state.mood, hasMates, moodFirst);
  const current = steps[Math.min(step, steps.length - 1)]!;
  const last = step >= steps.length - 1;

  const finish = () =>
    start(async () => {
      const r = await completeFeedbackAction(token, state);
      if (r.ok) setSent(true);
      else setError(true);
    });
  const next = () => (last ? finish() : setStep((n) => n + 1));
  // A tap answers the question: a moment to see it, then on.
  const pickAndGo = (patch: Partial<FeedbackState>) => {
    save(patch);
    const at = step;
    window.setTimeout(() => setStep((n) => (n === at ? n + 1 : n)), 280);
  };

  const toggle = (key: "wantToSee" | "missing", id: string) =>
    save({ [key]: state[key].includes(id) ? state[key].filter((x) => x !== id) : [...state[key], id] } as Partial<FeedbackState>);

  /** Who wasn't there: small chips, a face next to each name. */
  const missingChips = (
    <div className="mt-3 flex flex-wrap gap-2">
      {page.tablemates.map((m) => {
        const on = state.missing.includes(m.bookingId);
        return (
          <button
            key={m.bookingId}
            type="button"
            aria-pressed={on}
            onClick={() => toggle("missing", m.bookingId)}
            className={`inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-3.5 text-sm transition ${on ? "bg-burgundy text-cream" : "bg-white text-wine ring-1 ring-wine/15"}`}
          >
            {m.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.photoUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
            ) : (
              <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${on ? "bg-cream/20 text-cream" : "bg-burgundy/[0.1] text-burgundy"}`}>
                {m.firstName.charAt(0).toLocaleUpperCase()}
              </span>
            )}
            {m.firstName}
          </button>
        );
      })}
    </div>
  );

  // Their own photo, for who has none yet: added where they see the others' faces.
  const [myPhoto, setMyPhoto] = useState<string | null>(null);
  const [cropping, setCropping] = useState<File | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  async function uploadPhoto(file: File) {
    setPhotoBusy(true);
    setPhotoError(false);
    try {
      const form = new FormData();
      form.set("photo", file);
      const r = await uploadFeedbackPhotoAction(token, form);
      if (r.ok) setMyPhoto(r.url);
      else setPhotoError(true);
    } catch {
      setPhotoError(true);
    } finally {
      setPhotoBusy(false);
    }
  }
  // Their own photo: the first tile ("Jij"), tap to add or change it.
  const ownSrc = myPhoto ?? page.photoUrl;
  const photoControls = (
    <>
      {photoError ? <p className="mt-2 text-sm text-red-800">{t.photoError}</p> : null}
      <input
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) setCropping(e.target.files[0]);
          e.target.value = "";
        }}
      />
      {cropping ? (
        <PhotoCropper
          file={cropping}
          locale={page.locale}
          onCancel={() => setCropping(null)}
          onDone={(f) => {
            setCropping(null);
            void uploadPhoto(f);
          }}
        />
      ) : null}
    </>
  );
  const meTile = (
    <button
      type="button"
      disabled={photoBusy}
      onClick={() => photoInput.current?.click()}
      aria-label={ownSrc ? t.photoChange : t.photoAdd}
      className={`flex flex-col items-center gap-2 rounded-2xl border px-1 pb-3 pt-3.5 transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy/50 disabled:opacity-60 ${
        ownSrc ? "border-wine/10 bg-white/60" : "border-dashed border-burgundy/40 bg-burgundy/[0.04] hover:bg-burgundy/[0.07]"
      }`}
    >
      <span className="relative">
        {ownSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ownSrc} alt="" className="h-14 w-14 rounded-full object-cover sm:h-16 sm:w-16" />
        ) : (
          <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full bg-burgundy/[0.1] text-burgundy sm:h-16 sm:w-16">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.2-2h6.6l1.2 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z" />
              <circle cx="12" cy="13" r="3.2" />
            </svg>
          </span>
        )}
        {ownSrc ? null : (
          <span aria-hidden className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-burgundy text-sm font-bold leading-none text-cream ring-2 ring-white">
            +
          </span>
        )}
      </span>
      <span className="text-sm font-semibold text-wine">{t.me}</span>
      <span className="-mt-1.5 text-xs font-medium text-burgundy">{photoBusy ? t.photoBusy : ownSrc ? t.photoChange : t.photoAddShort}</span>
    </button>
  );

  /** Who they'd like to see again: a tile per tablemate, with their photo. */
  const mateTiles = (
    <div className={`mt-5 grid gap-2 sm:grid-cols-4 sm:gap-3 ${(page.tablemates.length + 1) % 3 === 0 || page.tablemates.length + 1 > 4 ? "grid-cols-3" : "grid-cols-2"}`}>
      {meTile}
      {page.tablemates.map((m) => {
        const on = state.wantToSee.includes(m.bookingId);
        return (
          <button
            key={m.bookingId}
            type="button"
            aria-pressed={on}
            onClick={() => toggle("wantToSee", m.bookingId)}
            className={`flex flex-col items-center gap-2 rounded-2xl border bg-white px-1 pb-3 pt-3.5 transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy/50 ${
              on
                ? "border-burgundy bg-burgundy/[0.06] shadow-[0_6px_18px_rgba(90,15,27,0.12)]"
                : "border-wine/10 hover:border-burgundy/40 hover:shadow-[0_6px_18px_rgba(43,13,18,0.07)]"
            }`}
          >
            <span className="relative">
              {m.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.photoUrl} alt="" className="h-14 w-14 rounded-full object-cover sm:h-16 sm:w-16" />
              ) : (
                <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full bg-burgundy/[0.1] font-serif text-2xl text-burgundy sm:h-16 sm:w-16">
                  {m.firstName.charAt(0).toLocaleUpperCase()}
                </span>
              )}
              {on ? (
                <span aria-hidden className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-burgundy text-[0.7rem] font-bold text-cream ring-2 ring-white">
                  ✓
                </span>
              ) : null}
            </span>
            <span className="max-w-full truncate px-1 text-sm font-semibold text-wine">{m.firstName}</span>
          </button>
        );
      })}
    </div>
  );

  /** Someone from another table: one quiet link, the list in a sheet. Tips on top. */
  const [othersOpen, setOthersOpen] = useState(false);
  const pickedOthers = page.otherTables.filter((o) => state.wantToSee.includes(o.bookingId));
  const tipped = page.otherTables.filter((o) => o.tip);
  const untipped = page.otherTables.filter((o) => !o.tip);
  const otherRow = (o: FeedbackPage["otherTables"][number]) => {
    const on = state.wantToSee.includes(o.bookingId);
    return (
      <li key={o.bookingId}>
        <button
          type="button"
          aria-pressed={on}
          onClick={() => toggle("wantToSee", o.bookingId)}
          className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-burgundy/[0.04]"
        >
          {o.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={o.photoUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
          ) : (
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-burgundy/[0.1] text-sm font-semibold text-burgundy">
              {o.firstName.charAt(0).toLocaleUpperCase()}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-[0.95rem] font-medium text-wine">{o.firstName}</span>
          <span
            aria-hidden
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${on ? "bg-burgundy text-cream" : "ring-1 ring-wine/25"}`}
          >
            {on ? "✓" : ""}
          </span>
        </button>
      </li>
    );
  };
  const otherTables =
    page.otherTables.length === 0 ? null : (
      <>
        <button
          type="button"
          onClick={() => setOthersOpen(true)}
          className="mt-4 flex w-full items-center gap-3 rounded-2xl border border-wine/10 bg-white px-3 py-3 text-left transition hover:border-burgundy/40 active:scale-[0.99]"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-wine">
              {pickedOthers.length > 0 ? `${t.othersPicked} ${pickedOthers.map((o) => o.firstName).join(", ")}` : t.othersTitle}
            </span>
            <span className="mt-0.5 block text-xs text-burgundy">{t.othersSee(page.otherTables.length)}</span>
          </span>
          <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-burgundy" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        {othersOpen ? (
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={t.othersTitle}>
            <button type="button" aria-label={t.othersDone} onClick={() => setOthersOpen(false)} className="absolute inset-0 bg-wine/30" />
            <div className="relative max-h-[80vh] w-full overflow-y-auto rounded-t-3xl bg-[#fbf7f2] px-4 pb-6 pt-3 shadow-2xl sm:max-w-md sm:rounded-3xl">
              <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-wine/15 sm:hidden" />
              <p className="px-2 font-serif text-xl font-medium text-wine">{t.othersTitle}</p>
              <p className="mt-1 px-2 text-xs leading-snug text-wine/55">{t.othersNote}</p>
              {tipped.length > 0 ? (
                <div className="mt-4">
                  <p className="px-2 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-burgundy/70">{t.othersTip}</p>
                  <ul className="mt-1">{tipped.map(otherRow)}</ul>
                </div>
              ) : null}
              {[...new Set(untipped.map((o) => o.table))].map((table) => (
                <div key={table ?? "none"} className="mt-4">
                  <p className="px-2 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-wine/45">{table ? t.table(table) : t.otherTable}</p>
                  <ul className="mt-1">{untipped.filter((o) => o.table === table).map(otherRow)}</ul>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setOthersOpen(false)}
                className="mt-5 w-full rounded-full bg-burgundy px-5 py-3 text-sm font-semibold text-cream transition hover:bg-wine"
              >
                {t.othersDone}
              </button>
            </div>
          </div>
        ) : null}
      </>
    );

  if (sent) {
    // One next step: the next Sunday. Becoming a member is a line under it.
    const nextHref = page.next
      ? okish && !page.member
        ? fromFeedback(`${page.next.path}?ticket=deze-zondag#boeken`, "eenmalig")
        : fromFeedback(page.next.path, "volgende")
      : null;
    const memberHref = page.next ? fromFeedback(`${page.next.path}?ticket=elke-zondag#boeken`, "lid-en-reserveer") : fromFeedback(page.joinPath, "lid");
    const freeSeat = !okish && page.freeSeat && (page.freeSeat.booked || page.freeSeat.options.length > 0);
    return (
      <section className={`${card} text-center`}>
        <p className="font-serif text-3xl text-wine">{okish ? t.thanks(page.firstName) : t.thanksSorry}</p>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-wine/70">
          {okish ? t.thanksSub : t.sorryBody}
        </p>
        {freeSeat ? (
          <FreeSeat page={page} token={token} t={t} />
        ) : okish || state.mood === "meh" ? (
          <NextSunday page={page} t={t} href={nextHref} label={okish && !page.member ? t.reservePrice : t.reserve} />
        ) : null}
        {okish && !page.member ? (
          <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-wine/70">
            {t.memberLine}{" "}
            <Link href={memberHref} className="whitespace-nowrap font-semibold text-burgundy underline decoration-burgundy/30 underline-offset-4">
              {t.memberLink}
            </Link>
          </p>
        ) : null}
        {hasMates ? (
          <div className="mt-7 border-t border-wine/10 pt-4 text-left">
            <p className="text-sm text-wine/60">{t.missingQuiet}</p>
            {missingChips}
          </div>
        ) : null}
      </section>
    );
  }

  const reasonStep = (kind: "liked" | "improve") => {
    const listKey = kind === "liked" ? "liked" : "disliked";
    const textKey = kind === "liked" ? "highlight" : "improve";
    const order: readonly string[] = kind === "liked" ? likedOrder : dislikedOrder;
    const labels: Record<string, string> = kind === "liked" ? LIKED_LABELS[page.locale] : DISLIKED_LABELS[page.locale];
    const picked: readonly string[] = state[listKey];
    const answered = picked.length > 0 || state[textKey].trim() !== "";
    const title = kind === "improve" ? t.improve : state.mood === "good" ? t.likedGood : t.liked;
    return (
      <>
        <h1 className="font-serif text-2xl font-medium text-wine sm:text-3xl">{title}</h1>
        <p className="mt-1 text-sm text-wine/55">{kind === "improve" ? t.improveHint : t.pickHint}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {order.map((key) => {
            const on = picked.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => save({ [listKey]: on ? picked.filter((k) => k !== key) : [...picked, key] } as Partial<FeedbackState>)}
                className={`rounded-full px-3.5 py-2 text-sm transition ${on ? "bg-burgundy text-cream" : "bg-white text-wine ring-1 ring-wine/15 hover:ring-wine/30"}`}
              >
                {on ? "✓ " : ""}
                {labels[key]}
              </button>
            );
          })}
        </div>
        <label className="mt-5 block text-sm text-wine/70">
          {t.more}
          <textarea
            rows={3}
            className={field}
            value={state[textKey]}
            onChange={(e) => setState((s) => ({ ...s, [textKey]: e.target.value }))}
          />
        </label>
        {kind === "improve" && state.mood === "bad" ? (
          <label className="mt-4 flex items-start gap-3 text-sm text-wine">
            <input type="checkbox" className="mt-1" checked={state.contactOk} onChange={(e) => save({ contactOk: e.target.checked })} />
            {t.contact}
          </label>
        ) : null}
        {nav({ primary: answered ? (last ? t.save : t.next) : t.skip, primaryStyle: answered ? "solid" : "ghost", onPrimary: () => {
            save({ [textKey]: state[textKey] } as Partial<FeedbackState>);
            next();
          } })}
      </>
    );
  };

  const nav = ({ primary, onPrimary, primaryStyle = "solid" }: { primary: string; onPrimary: () => void; primaryStyle?: "solid" | "ghost" }) => {
    return (
      <div className="mt-6 flex items-center gap-4">
        <button
          type="button"
          disabled={pending && last}
          onClick={onPrimary}
          className={`rounded-full px-6 py-3 text-sm font-semibold transition disabled:opacity-60 ${
            primaryStyle === "solid" ? "bg-burgundy text-cream hover:bg-burgundy/90" : "bg-white text-wine ring-1 ring-wine/15 hover:ring-wine/30"
          }`}
        >
          {pending && last ? t.saving : primary}
        </button>
        {step > 0 ? (
          <button type="button" onClick={() => setStep((n) => n - 1)} className="text-sm text-wine/55 hover:text-wine">
            {t.back}
          </button>
        ) : null}
        {error ? <span className="text-sm text-red-800">{t.error}</span> : null}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-gold">
            {page.dateLabel} · {page.city}
          </p>
          {state.mood ? (
            <span className="text-xs text-wine/45">
              {step + 1}/{steps.length}
            </span>
          ) : null}
        </div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-wine/10">
          <div className="h-full rounded-full bg-burgundy transition-all" style={{ width: `${((step + 1) / (state.mood ? steps.length : 5)) * 100}%` }} />
        </div>

        <div className="mt-6">
          {current === "mood" ? (
            <>
              <h1 className="font-serif text-3xl font-medium text-wine text-balance sm:text-4xl">{t.moodTitle(page.firstName, page.venueName, page.city)}</h1>
              <p className="mt-1.5 text-sm text-wine/55">{t.moodSub}</p>
              <Faces value={state.mood} onPick={(m) => pickAndGo({ mood: m })} labels={t.moods} />
            </>
          ) : current === "venue" ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-[0.15em] text-wine/45">{t.venueKicker}</p>
              <h1 className="mt-1 font-serif text-3xl font-medium text-wine sm:text-4xl">{t.venue(venue)}</h1>
              <p className="mt-1 text-sm text-wine/55">{t.venueHint}</p>
              <Stars value={state.venueRating} onPick={(n) => save({ venueRating: n })} label={t.stars} />
              {/* Like a review on a map: a range to tap, and on to the next question. */}
              <p className="mt-7 text-base font-semibold text-wine">{t.spendTitle}</p>
              <p className="mt-0.5 text-sm text-wine/55">{t.spendHint}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SPEND_RANGES.map((range) => {
                  const on = state.spend === range;
                  return (
                    <button
                      key={range}
                      type="button"
                      aria-pressed={on}
                      onClick={() => pickAndGo({ spend: range })}
                      className={`rounded-full px-4 py-2.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy/50 ${
                        on ? "bg-burgundy text-cream" : "bg-white text-wine ring-1 ring-wine/15 hover:ring-burgundy/40"
                      }`}
                    >
                      {(page.locale === "en" ? SPEND_LABELS_EN : SPEND_LABELS)[range]}
                    </button>
                  );
                })}
              </div>
              {nav({
                primary: state.venueRating || state.spend ? (last ? t.save : t.next) : t.skip,
                primaryStyle: state.venueRating || state.spend ? "solid" : "ghost",
                onPrimary: next,
              })}
            </>
          ) : current === "liked" || current === "improve" ? (
            reasonStep(current)
          ) : (
            <>
              <h1 className="font-serif text-3xl font-medium text-wine sm:text-4xl">{t.wantTitle}</h1>
              <p className="mt-1.5 text-sm leading-relaxed text-wine/60">{t.wantNote}</p>
              {mateTiles}
              {ownSrc ? null : <p className="mt-2.5 text-xs leading-snug text-wine/60">{t.photoWhy}</p>}
              {otherTables}
              {photoControls}
              {nav({ primary: state.wantToSee.length > 0 ? (last ? t.save : t.next) : t.skip, primaryStyle: state.wantToSee.length > 0 ? "solid" : "ghost", onPrimary: next })}
            </>
          )}
        </div>
      </section>

    </div>
  );
}

function FreeSeat({ page, token, t }: { page: FeedbackPage; token: string; t: (typeof COPY)["nl"] | (typeof COPY)["en"] }) {
  const options = page.freeSeat?.options ?? [];
  const [pick, setPick] = useState(options[0]?.eventId ?? "");
  const [done, setDone] = useState<string | null>(page.freeSeat?.booked ? t.freeBooked(page.freeSeat.booked) : null);
  const [full, setFull] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  if (done) return <p className="mx-auto mt-5 max-w-md rounded-2xl bg-white/70 px-4 py-3 text-sm font-medium text-wine ring-1 ring-wine/10">{done}</p>;
  const left = options.filter((o) => !full.includes(o.eventId));
  return (
    <div className="mt-6 rounded-2xl bg-white p-5 text-left ring-2 ring-burgundy shadow-[0_10px_30px_rgba(90,15,27,0.10)]">
      <p className="font-serif text-2xl text-wine">{t.freeTitle}</p>
      <p className="mt-1 text-sm text-wine/70">{t.freeBody}</p>
      <div className="mt-4 space-y-2">
        {left.map((o) => (
          <label key={o.eventId} className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ring-1 ring-wine/10 has-[:checked]:ring-burgundy">
            <input type="radio" name="free-seat" className="accent-burgundy" checked={pick === o.eventId} onChange={() => setPick(o.eventId)} />
            <span className="flex-1 text-sm text-wine">{o.label}</span>
            <span className="text-xs text-wine/50">{t.seats(o.seatsLeft)}</span>
          </label>
        ))}
      </div>
      {full.length > 0 ? <p className="mt-2 text-sm text-red-800">{t.freeFull}</p> : null}
      <button
        type="button"
        disabled={pending || !left.some((o) => o.eventId === pick)}
        onClick={() =>
          start(async () => {
            const r = await bookFreeSeatAction(token, pick);
            if (r.ok) setDone(t.freeDone(r.label));
            else if (r.error === "capacity") setFull((f) => [...f, pick]);
            else setError(true);
          })
        }
        className="mt-4 w-full rounded-full bg-burgundy px-5 py-3 text-sm font-semibold text-cream transition hover:bg-wine disabled:opacity-60"
      >
        {pending ? t.saving : t.freeCta}
      </button>
      {error ? <p className="mt-2 text-sm text-red-800">{t.error}</p> : null}
      <p className="mt-3 text-center text-xs text-wine/50">{t.freeSmall}</p>
    </div>
  );
}

function NextSunday({ page, t, href, label }: { page: FeedbackPage; t: (typeof COPY)["nl"] | (typeof COPY)["en"]; href: string | null; label: string }) {
  if (!page.next || !href) {
    return (
      <Link href={fromFeedback(page.cityPath, "steden")} className="mt-5 inline-flex rounded-full bg-burgundy px-5 py-2.5 text-sm font-semibold text-cream">
        {t.noNext}
      </Link>
    );
  }
  return (
    <div className="mt-6 rounded-2xl bg-white p-5 text-left ring-1 ring-wine/10">
      <p className="text-xs font-semibold uppercase tracking-[0.15em] text-gold">{t.nextTitle}</p>
      <p className="mt-1.5 text-lg font-semibold leading-snug text-wine first-letter:uppercase">{page.next.label}</p>
      <p className="text-sm text-wine/60">{page.next.city}</p>
      {page.next.seatLabel ? (
        <p className={`mt-2 inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${page.next.lastSeat ? "bg-burgundy text-cream" : "bg-burgundy/[0.09] text-burgundy"}`}>
          {page.next.seatLabel}
        </p>
      ) : null}
      {page.next.known > 0 ? (
        <p className="mt-3 flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-gold/25 via-gold/15 to-gold/5 px-3 py-2.5 text-sm font-semibold leading-snug text-wine">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-burgundy text-cream">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 3h10l-.7 6a4.3 4.3 0 0 1-8.6 0Z" />
              <path d="M7.5 7.4h9" />
              <path d="M12 13.3V20.5M8.5 20.5h7" />
            </svg>
          </span>
          {t.known(page.next.known)}
        </p>
      ) : null}
      <Link href={href} className="mt-4 block rounded-full bg-burgundy px-5 py-3 text-center text-sm font-semibold uppercase tracking-[0.08em] text-cream transition hover:bg-wine">
        {label}
      </Link>
    </div>
  );
}
