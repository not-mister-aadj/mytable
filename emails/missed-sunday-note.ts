/** The rule for a seat in one short paragraph, for the confirmation and
 * location mails (src/lib/missed-sundays/logic.ts). `fixed`: moving has
 * closed already (the location mail goes out 7 days before). */
/** The location mail's version, with "your account" as a link to the log-in page. */
export function missedSundayFixedParts(locale: "nl" | "en"): { title: string; before: string; link: string; after: string } {
  return locale === "en"
    ? {
        title: "Can't make it after all?",
        before: "Give your seat to someone else through ",
        link: "your account",
        after: ".",
      }
    : {
        title: "Kun je toch niet?",
        before: "Geef je plek dan aan iemand anders via je ",
        link: "account",
        after: ".",
      };
}

export function missedSundayNote(locale: "nl" | "en", fixed = false): { title: string; body: string } {
  return locale === "en"
    ? {
        title: "Can't make it after all?",
        body: fixed
          ? "Give your seat to someone else through your account."
          : "Until 7 days before, you can move your seat to another Sunday for free. After that, you can give your seat to someone else.",
      }
    : {
        title: "Kun je toch niet?",
        body: fixed
          ? "Geef je plek dan aan iemand anders via je account."
          : "Tot 7 dagen vooraf verzet je je plek gratis naar een andere zondag. Daarna kun je je plek aan iemand anders geven.",
      };
}
