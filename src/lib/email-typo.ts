/**
 * Typos in the domain of an email address ("gmsil.com", "hotmail.coma").
 * `suggestEmailFix` gives the address the guest most likely meant, for a
 * "Bedoel je ...?" hint under the field. `isBlockedEmailTypo` is the hard
 * stop on the server: a typo of one of the big providers. Domains like
 * gmsil.com and gmai.com are taken by parties that accept every mail, so a
 * mail to them looks delivered (and even opened) while the guest never gets it.
 * Shared by client and server: no imports.
 */

/** Provider name (first label of the domain) and the endings it really uses. */
const PROVIDERS: Record<string, string[] | "any"> = {
  gmail: ["com"],
  googlemail: ["com"],
  hotmail: "any",
  outlook: "any",
  live: "any",
  msn: ["com"],
  icloud: ["com"],
  me: ["com"],
  mac: ["com"],
  yahoo: "any",
  ymail: ["com"],
  aol: "any",
  gmx: "any",
  mail: ["com"],
  email: ["com"],
  proton: ["me"],
  protonmail: ["com", "ch"],
  ziggo: ["nl"],
  kpnmail: ["nl"],
  kpnplanet: ["nl"],
  planet: ["nl"],
  xs4all: ["nl"],
  home: ["nl"],
  upcmail: ["nl"],
  telfort: ["nl"],
  hetnet: ["nl"],
  casema: ["nl"],
  chello: ["nl"],
};

/** Real endings for the providers that run one per country. */
const COUNTRY_ENDINGS = new Set(["com", "nl", "be", "de", "fr", "co.uk", "it", "es", "net", "org", "ch", "at", "eu", "dk", "se", "ie", "pt", "pl"]);

/** Names a typo is matched against (short ones like "me" or "live" would match too much). */
const FUZZY = ["gmail", "hotmail", "outlook", "icloud", "yahoo", "ziggo", "kpnmail", "xs4all", "upcmail", "telfort", "hetnet", "casema"];

/** Typos of these are refused on the server, not only hinted. */
const BLOCK = new Set(["gmail", "hotmail", "outlook", "live", "icloud", "yahoo"]);

const COM_TYPOS = new Set(["coma", "con", "cmo", "comm", "cpm", "xom", "vom", "om", "cm", "co", "c", "cim", "ocm", "cok", "comn", "com.", "coom"]);
const NL_TYPOS = new Set(["nll", "n", "nk", "ml", "bl", "nl.", "nkl", "lnl"]);

/** Damerau-Levenshtein (optimal string alignment): swapped letters count as one. */
function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

function okEnding(name: string, ending: string): boolean {
  const allowed = PROVIDERS[name];
  if (!allowed) return false;
  return allowed === "any" ? COUNTRY_ENDINGS.has(ending) : allowed.includes(ending);
}

/** The ending `name` most likely needs when `ending` is not one it uses. */
function fixEnding(name: string, ending: string): string | null {
  const allowed = PROVIDERS[name];
  if (!allowed) return null;
  if (allowed !== "any") return allowed[0];
  if (COM_TYPOS.has(ending)) return "com";
  if (NL_TYPOS.has(ending)) return "nl";
  return null;
}

type Fix = { email: string; provider: string };

function fix(value: string): Fix | null {
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!domain) return null;

  // "gmailcom", "hotmail-nl"
  if (!domain.includes(".")) {
    const glued = domain.match(/^(gmail|hotmail|outlook|icloud|yahoo|ziggo|kpnmail|live)[-_,]?(com|nl)$/);
    if (!glued) return null;
    const ending = okEnding(glued[1], glued[2]) ? glued[2] : fixEnding(glued[1], glued[2]);
    return ending ? { email: `${local}@${glued[1]}.${ending}`, provider: glued[1] } : null;
  }

  const dot = domain.indexOf(".");
  const name = domain.slice(0, dot).replace(/,/g, "");
  const ending = domain.slice(dot + 1).replace(/,/g, ".");

  if (PROVIDERS[name]) {
    if (okEnding(name, ending) && domain === `${name}.${ending}`) return null;
    const better = okEnding(name, ending) ? ending : fixEnding(name, ending);
    return better ? { email: `${local}@${name}.${better}`, provider: name } : null;
  }

  let best: string | null = null;
  let bestDistance = Infinity;
  for (const candidate of FUZZY) {
    const d = distance(name, candidate);
    const limit = candidate.length <= 5 ? 1 : 2;
    if (d <= limit && d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  if (!best) return null;
  const better = okEnding(best, ending) ? ending : fixEnding(best, ending) ?? (PROVIDERS[best] === "any" ? "com" : null);
  return better ? { email: `${local}@${best}.${better}`, provider: best } : null;
}

/** The address the guest most likely meant, or null when it looks fine. */
export function suggestEmailFix(value: string): string | null {
  return fix(value)?.email ?? null;
}

/** A typo of a big provider: refuse it, and offer the fix. */
export function blockedEmailTypo(value: string): string | null {
  const f = fix(value);
  return f && BLOCK.has(f.provider) ? f.email : null;
}
