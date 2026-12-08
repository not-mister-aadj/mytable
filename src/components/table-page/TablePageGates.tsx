"use client";

import { useRouter, useParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cancelLateAction, handOverSeatAction, revokeSeatLinkAction, savePlusOneAction, shareSeatLinkAction, shareTableIntroAction } from "@/app/[locale]/aan-tafel/[token]/actions";
import { CANCEL_REASONS, type CancelReason } from "@/lib/cancel-reasons";
import { SundayTableIntroForm } from "@/components/booking/SundayTableIntroForm";
import type { Locale } from "@/i18n/config";
import type { IntroWine, SundayTableIntro } from "@/lib/sunday-table-intro";
import type { PlusOneAnswers } from "@/lib/table-page";
import { EmailTypoHint } from "@/components/ui/EmailTypoHint";

/** Not filled in yet (no open question answered): the intro form first, with
 * what they did give, and the table right after saving. */
export function TableIntroGate({
  locale,
  city,
  introToken,
  bookingCode,
  seats,
  intro,
}: {
  locale: Locale;
  city: string;
  introToken: string;
  bookingCode: string;
  seats: number;
  intro: SundayTableIntro;
}) {
  const router = useRouter();
  return (
    <section>
      <SundayTableIntroForm
        locale={locale}
        city={city}
        auth={{ token: introToken }}
        bookingCode={bookingCode}
        seats={seats}
        initial={intro}
        needsOpenAnswer
        onSaved={() => router.refresh()}
      />
    </section>
  );
}

/** Filled in but not shared: one button, then the table shows. */
export function TableShareGate({
  token,
  copy,
}: {
  token: string;
  copy: { lead: string; note: string; button: string; error: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  return (
    <div className="mt-5 rounded-2xl border border-wine/10 bg-white/60 p-5 text-center">
      <p className="text-sm text-wine">{copy.lead}</p>
      <p className="mt-1 text-xs text-wine/55">{copy.note}</p>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await shareTableIntroAction(token);
            if (result.ok) router.refresh();
            else setError(true);
          })
        }
        className="mt-4 rounded-full bg-burgundy px-6 py-3 text-sm font-semibold text-cream transition hover:bg-burgundy/90 disabled:opacity-60"
      >
        {copy.button}
      </button>
      {error ? <p className="mt-3 text-sm text-red-800">{copy.error}</p> : null}
    </div>
  );
}

const link = "text-sm font-medium text-burgundy underline-offset-4 hover:underline";

/** "Pas je antwoorden aan": the intro form with what they gave, on the page. */
export function EditOwnIntro({
  locale,
  city,
  introToken,
  bookingCode,
  seats,
  intro,
  label,
  closeLabel,
}: {
  locale: Locale;
  city: string;
  introToken: string;
  bookingCode: string;
  seats: number;
  intro: SundayTableIntro;
  label: string;
  closeLabel: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`mt-3 ${link}`}>
        {label}
      </button>
    );
  }
  return (
    <div className="relative -mx-4 mt-4 sm:-mx-6">
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label={closeLabel}
        className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white text-xl leading-none text-wine/60 shadow-sm ring-1 ring-wine/10 transition hover:text-burgundy"
      >
        ×
      </button>
      <SundayTableIntroForm
        locale={locale}
        city={city}
        auth={{ token: introToken }}
        bookingCode={bookingCode}
        seats={seats}
        initial={intro}
        onSaved={() => {
          setOpen(false);
          router.refresh();
        }}
      />
    </div>
  );
}

const field =
  "mt-1 w-full rounded-xl border border-wine/15 bg-white px-3.5 py-2.5 text-sm text-wine shadow-sm transition placeholder:text-wine/35 focus:border-burgundy/40 focus:outline-none focus:ring-2 focus:ring-burgundy/10";

/** A few words about the visitor's +1, only for this page. */
export function PlusOneEditor({
  token,
  answers,
  copy,
}: {
  token: string;
  answers: PlusOneAnswers;
  copy: {
    open: string;
    edit: string;
    note: string;
    askMeAbout: string;
    favoriteSpot: string;
    intoNow: string;
    wine: string;
    wines: Record<IntroWine, string>;
    save: string;
    cancel: string;
    error: string;
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<PlusOneAnswers>(answers);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const filled = Boolean(answers.askMeAbout || answers.favoriteSpot || answers.intoNow || answers.wine);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`mt-3 ${link}`}>
        {filled ? copy.edit : copy.open}
      </button>
    );
  }
  const text = (key: "askMeAbout" | "favoriteSpot" | "intoNow", label: string) => (
    <label className="block text-sm font-medium text-wine">
      {label}
      <input className={field} value={value[key] ?? ""} maxLength={140} onChange={(e) => setValue((v) => ({ ...v, [key]: e.target.value }))} />
    </label>
  );
  return (
    <div className="mt-4 space-y-3">
      <p className="text-xs text-wine/55">{copy.note}</p>
      {text("askMeAbout", copy.askMeAbout)}
      {text("favoriteSpot", copy.favoriteSpot)}
      {text("intoNow", copy.intoNow)}
      <div>
        <span className="block text-sm font-medium text-wine">{copy.wine}</span>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {(["red", "white", "bubbles"] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setValue((v) => ({ ...v, wine: v.wine === w ? undefined : w }))}
              className={`rounded-xl border px-2 py-2 text-sm font-medium transition ${
                value.wine === w ? "border-burgundy bg-burgundy text-cream" : "border-wine/15 bg-white text-wine hover:border-wine/30"
              }`}
            >
              {copy.wines[w]}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await savePlusOneAction(token, value);
              if (result.ok) {
                setOpen(false);
                router.refresh();
              } else setError(true);
            })
          }
          className="rounded-full bg-burgundy px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-burgundy/90 disabled:opacity-60"
        >
          {copy.save}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-wine/60 hover:text-wine">
          {copy.cancel}
        </button>
      </div>
      {error ? <p className="text-sm text-red-800">{copy.error}</p> : null}
    </div>
  );
}

/** "Kun je toch niet?": a small link; the explanation and the choice in a pop-up. */
export function CancelLate({
  token,
  copy,
}: {
  token: string;
  copy: { open: string; title: string; body: string; confirm: string; keep: string; error: string };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <p className="px-1">
        <button type="button" onClick={() => setOpen(true)} className="text-xs text-wine/50 underline underline-offset-4 hover:text-burgundy">
          {copy.open}
        </button>
      </p>
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy.title}
          className="fixed inset-0 z-50 flex items-end justify-center bg-wine/40 p-4 sm:items-center"
          onClick={() => !pending && setOpen(false)}
        >
          <div className="w-full max-w-md rounded-3xl bg-cream px-6 py-6 shadow-xl sm:px-8" onClick={(e) => e.stopPropagation()}>
            <p className="font-serif text-2xl text-wine">{copy.title}</p>
            <p className="mt-2 text-sm leading-relaxed text-wine/70">{copy.body}</p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const result = await cancelLateAction(token);
                    if (result.ok) router.refresh();
                    else setError(true);
                  })
                }
                className="rounded-full bg-burgundy px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-burgundy/90 disabled:opacity-60"
              >
                {copy.confirm}
              </button>
              <button type="button" disabled={pending} onClick={() => setOpen(false)} className="text-sm text-wine/60 hover:text-wine">
                {copy.keep}
              </button>
            </div>
            {error ? <p className="mt-3 text-sm text-red-800">{copy.error}</p> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

type SeatFixedCopy = {
  open: string;
  title: string;
  body: string;
  handOver: string;
  /** Under "Geef mijn plek door": what it means. */
  handOverHint: string;
  message: string;
  /** Under "Zeg af": what it means (with the price, or for a member without). */
  messageHint: string;
  keep: string;
  back: string;
  handOverTitle: string;
  handOverBody: string;
  name: string;
  email: string;
  handOverDone: string;
  handOverDoneBody: string;
  shareTitle: string;
  shareBody: string;
  /** The WhatsApp text, with {url} for the link. */
  shareMessage: string;
  shareWhatsApp: string;
  shareCopy: string;
  shareCopied: string;
  shareByHand: string;
  linkOpen: string;
  linkShareAgain: string;
  linkRevoke: string;
  messageTitle: string;
  reasons: Record<CancelReason, string>;
  messageBody: string;
  messagePlaceholder: string;
  send: string;
  errors: { invalid: string; same: string; already: string; closed: string; failed: string };
};

const seatField = "mt-1 w-full rounded-xl border border-gold/40 bg-white px-3 py-2.5 text-sm text-wine outline-none focus:border-burgundy";
const solid = "rounded-full bg-burgundy px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-burgundy/90 disabled:opacity-60";
const ghost = "rounded-full border border-burgundy px-5 py-2.5 text-sm font-semibold text-burgundy transition hover:bg-burgundy/5 disabled:opacity-60";
const choice = "w-full rounded-2xl border border-burgundy/40 bg-white px-4 py-3 text-left text-sm transition hover:border-burgundy hover:bg-burgundy/5";

/**
 * "Kun je toch niet?" once the seat is fixed (less than 7 days before): the
 * table is made around them, so the first choice is someone in their place;
 * else they tell us what happened, and give up the seat.
 */
export function SeatFixed({
  token,
  copy,
  linkOpen = false,
  handOverOnly = false,
}: {
  token: string;
  copy: SeatFixedCopy;
  linkOpen?: boolean;
  /** Before the seat is fixed: only "Geef mijn plek door", no cancelling. */
  handOverOnly?: boolean;
}) {
  const router = useRouter();
  const pageLocale = useParams<{ locale?: string }>()?.locale;
  const [view, setView] = useState<"closed" | "main" | "share" | "handOver" | "message" | "handedOver">("closed");
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<CancelReason | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = (next: typeof view) => {
    setError(null);
    setView(next);
  };
  /** "Geef mijn plek door": the link to share (the open one again, else a new one). */
  const openShare = () => {
    go("share");
    setCopied(false);
    start(async () => {
      const result = await shareSeatLinkAction(token);
      if (result.ok && result.url) setShareUrl(result.url);
      else setError(copy.errors.closed);
      router.refresh();
    });
  };
  // From "Geef je plek door" in their account: straight to the link to share.
  useEffect(() => {
    if (window.location.hash !== "#plek-doorgeven") return;
    const id = window.setTimeout(openShare, 0);
    return () => window.clearTimeout(id);
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const copyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      window.prompt(copy.shareCopy, shareUrl);
    }
  };

  if (view === "handedOver") {
    return (
      <section className="rounded-3xl border border-gold/30 bg-cream px-6 py-6 sm:px-8">
        <p className="font-serif text-2xl text-wine">{copy.handOverDone.replace("{name}", name.trim().split(" ")[0] ?? "")}</p>
        <p className="mt-1 text-sm text-wine/70">{copy.handOverDoneBody}</p>
      </section>
    );
  }
  return (
    <>
      {linkOpen ? (
        <div className="rounded-2xl border border-gold/30 bg-cream px-5 py-4">
          <p className="text-sm text-wine">{copy.linkOpen}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={openShare} className={ghost}>
              {copy.linkShareAgain}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await revokeSeatLinkAction(token);
                  router.refresh();
                })
              }
              className="text-sm text-wine/60 underline underline-offset-4 hover:text-wine"
            >
              {copy.linkRevoke}
            </button>
          </div>
        </div>
      ) : null}
      <p className="px-1">
        <button
          type="button"
          onClick={() => (handOverOnly ? openShare() : go("main"))}
          className="text-xs text-wine/50 underline underline-offset-4 hover:text-burgundy"
        >
          {handOverOnly ? copy.handOver : copy.open}
        </button>
      </p>
      {view !== "closed" ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy.title}
          className="fixed inset-0 z-50 flex items-end justify-center bg-wine/40 p-4 sm:items-center"
          onClick={() => !pending && go("closed")}
        >
          <div className="w-full max-w-md rounded-3xl bg-cream px-6 py-6 shadow-xl sm:px-8" onClick={(e) => e.stopPropagation()}>
            {view === "main" ? (
              <>
                <p className="font-serif text-2xl text-wine">{copy.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-wine/70">{copy.body}</p>
                {/* Two equal choices, each with what it means. */}
                <div className="mt-5 grid gap-3">
                  <button type="button" onClick={openShare} className={choice}>
                    <span className="block font-semibold text-burgundy">{copy.handOver}</span>
                    <span className="mt-0.5 block text-xs leading-snug text-wine/65">{copy.handOverHint}</span>
                  </button>
                  <button type="button" onClick={() => go("message")} className={choice}>
                    <span className="block font-semibold text-burgundy">{copy.message}</span>
                    <span className="mt-0.5 block text-xs leading-snug text-wine/65">{copy.messageHint}</span>
                  </button>
                </div>
                <button type="button" onClick={() => go("closed")} className="mt-4 text-sm text-wine/60 hover:text-wine">
                  {copy.keep}
                </button>
              </>
            ) : view === "share" ? (
              <>
                <p className="font-serif text-2xl text-wine">{copy.shareTitle}</p>
                <p className="mt-2 text-sm leading-relaxed text-wine/70">{copy.shareBody}</p>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <a
                    href={shareUrl ? `https://wa.me/?text=${encodeURIComponent(copy.shareMessage.replace("{url}", shareUrl))}` : undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-disabled={!shareUrl}
                    className={`${solid} ${shareUrl ? "" : "pointer-events-none opacity-60"}`}
                  >
                    {copy.shareWhatsApp}
                  </a>
                  <button type="button" disabled={!shareUrl} onClick={copyLink} className={ghost}>
                    {copied ? copy.shareCopied : copy.shareCopy}
                  </button>
                </div>
                {shareUrl ? <p className="mt-3 break-all rounded-xl bg-white px-3 py-2 text-xs text-wine/60">{shareUrl}</p> : null}
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  <button type="button" onClick={() => go("handOver")} className="text-sm text-wine/60 underline underline-offset-4 hover:text-wine">
                    {copy.shareByHand}
                  </button>
                  <button type="button" onClick={() => go("closed")} className="text-sm text-wine/60 hover:text-wine">
                    {copy.keep}
                  </button>
                </div>
              </>
            ) : view === "handOver" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  start(async () => {
                    setError(null);
                    const result = await handOverSeatAction(token, { name, email });
                    if (result.ok) setView("handedOver");
                    else setError(copy.errors[(result.error ?? "failed") as keyof SeatFixedCopy["errors"]] ?? copy.errors.failed);
                  });
                }}
              >
                <p className="font-serif text-2xl text-wine">{copy.handOverTitle}</p>
                <p className="mt-2 text-sm leading-relaxed text-wine/70">{copy.handOverBody}</p>
                <label className="mt-4 block text-xs font-semibold text-wine/70">
                  {copy.name}
                  <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" className={seatField} />
                </label>
                <label className="mt-3 block text-xs font-semibold text-wine/70">
                  {copy.email}
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" className={seatField} />
                  <EmailTypoHint email={email} onFix={setEmail} locale={pageLocale} className="mt-1.5 font-normal" />
                </label>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button type="submit" disabled={pending} className={solid}>
                    {copy.handOver}
                  </button>
                  <button type="button" disabled={pending} onClick={() => go("share")} className="text-sm text-wine/60 hover:text-wine">
                    {copy.back}
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  start(async () => {
                    setError(null);
                    if (!kind) return;
                    const result = await cancelLateAction(token, kind === "other" ? reason : undefined, kind);
                    if (result.ok) router.refresh();
                    else setError(copy.errors.failed);
                  });
                }}
              >
                <p className="font-serif text-2xl text-wine">{copy.messageTitle}</p>
                <p className="mt-2 text-sm leading-relaxed text-wine/70">{copy.messageBody}</p>
                <div role="radiogroup" aria-label={copy.messageTitle} className="mt-4 space-y-2">
                  {CANCEL_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={kind === r}
                      onClick={() => setKind(r)}
                      className={`block w-full rounded-xl border px-4 py-2.5 text-left text-sm transition ${
                        kind === r ? "border-burgundy bg-burgundy/5 font-semibold text-burgundy" : "border-gold/40 bg-white text-wine hover:border-burgundy/50"
                      }`}
                    >
                      {copy.reasons[r]}
                    </button>
                  ))}
                </div>
                {kind === "other" ? (
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                    minLength={3}
                    maxLength={1000}
                    rows={3}
                    autoFocus
                    placeholder={copy.messagePlaceholder}
                    className={seatField}
                  />
                ) : null}
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button type="submit" disabled={pending || !kind} className={solid}>
                    {copy.send}
                  </button>
                  <button type="button" disabled={pending} onClick={() => go("main")} className="text-sm text-wine/60 hover:text-wine">
                    {copy.back}
                  </button>
                </div>
              </form>
            )}
            {error ? <p className="mt-3 text-sm text-red-800">{error}</p> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
