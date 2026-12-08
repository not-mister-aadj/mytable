/**
 * Typos in the domain of an email address ("gmsil.com", "hotmail.coma").
 *
 * `suggestEmailFix` gives the address the guest most likely meant, for a
 * "Bedoel je ...?" hint under the field. It runs @zootools/email-spell-checker
 * (the maintained rewrite of mailcheck.js) with its default thresholds and the
 * domains our guests use, and only offers a known mail provider: the library
 * alone also "corrects" real domains (gmx.net -> cox.net, neto.pt -> neto.it).
 *
 * `blockedEmailTypo` is the hard stop on the server: a fixed list of typo
 * domains of the big providers that are never someone's real address. Some
 * (gmsil.com, gmai.com, uahoo.com) are taken by parties that accept every
 * mail, so a mail to them looks delivered, even opened, and never arrives.
 */
import spellChecker, { POPULAR_DOMAINS, POPULAR_TLDS } from "@zootools/email-spell-checker";

/** Providers our guests use (checked against every domain in the database, Dec 2026). */
const OUR_DOMAINS = [
  "gmail.com",
  "hotmail.com",
  "hotmail.nl",
  "live.nl",
  "live.com",
  "outlook.com",
  "icloud.com",
  "yahoo.com",
  "ziggo.nl",
  "kpnmail.nl",
  "kpnplanet.nl",
  "planet.nl",
  "xs4all.nl",
  "home.nl",
  "hetnet.nl",
  "upcmail.nl",
  "telfort.nl",
  "casema.nl",
  "chello.nl",
  "hslnet.nl",
  "solcon.nl",
  "zeelandnet.nl",
  "caiway.nl",
  "caiway.net",
  "online.nl",
  "quicknet.nl",
  "gmx.net",
  "gmx.de",
  "mail.ru",
  "yandex.ru",
  "web.de",
  "t-online.de",
  "telenet.be",
  "skynet.be",
];

const DOMAINS = [...new Set([...OUR_DOMAINS, ...POPULAR_DOMAINS])];

/** The address the guest most likely meant, or null when it looks fine. */
export function suggestEmailFix(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (!email.includes("@")) return null;
  const blocked = blockedEmailTypo(email);
  if (blocked) return blocked;
  const suggestion = spellChecker.run({ email, domains: DOMAINS, topLevelDomains: POPULAR_TLDS });
  return suggestion && DOMAINS.includes(suggestion.domain) ? suggestion.full : null;
}

/** Typo domains of the big providers, never a real address: refused on the server. */
const BLOCKED: Record<string, string> = {
  "gmsil.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "gmail.nl": "gmail.com",
  "gmi.co": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmai.com": "hotmail.com",
  "hotamil.com": "hotmail.com",
  "homail.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "hotmail.co": "hotmail.com",
  "hotmail.coma": "hotmail.com",
  "hotmial.nl": "hotmail.nl",
  "hotmal.nl": "hotmail.nl",
  "hotmail.nll": "hotmail.nl",
  "outlok.com": "outlook.com",
  "outllok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "icloud.con": "icloud.com",
  "iclod.com": "icloud.com",
  "uahoo.com": "yahoo.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
};

/** The right address when the domain is a known typo of a big provider, else null. */
export function blockedEmailTypo(value: string): string | null {
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  const fix = BLOCKED[email.slice(at + 1)];
  return fix ? `${email.slice(0, at)}@${fix}` : null;
}
