import type { ScoreBadgeData } from "@/lib/guest-score/logic";

/** "1105 · 4/5": the guest score, and picked by 4 of the 5 tablemates who rated them. Grey
 * while under 5 raters, a dash before their first Sunday, a red flag for a
 * melding, gold for an anchor. Admin only. */
export function ScoreBadge({ score, className = "" }: { score: ScoreBadgeData | null; className?: string }) {
  if (!score) return <span className={`tabular-nums text-wine/30 ${className}`}>–</span>;
  const sure = score.raters >= 5;
  const title = `Score ${score.score}, gekozen door ${score.picks} van ${score.raters}${score.reports ? `, ${score.reports} ${score.reports === 1 ? "melding" : "meldingen"}` : ""}${score.anchor ? ", anker" : ""}`;
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${className}`} title={title}>
      <span className={score.anchor ? "font-semibold text-gold" : sure ? "font-semibold text-wine" : "text-wine/45"}>{score.score}</span>
      <span className="text-wine/35">
        · {score.picks}/{score.raters}
      </span>
      {score.reports ? <span className="text-red-700" aria-label={`${score.reports} melding`}>⚑</span> : null}
    </span>
  );
}

/** The last column in Tafelindeling: "nieuw", or "2e keer · 943" with the
 * score in a colour that says how it went (gold anchor, green above average,
 * grey about average, light red below). Admin only. */
export function SeatingScore({ score, times, className = "" }: { score: ScoreBadgeData | null; times: number; className?: string }) {
  if (times <= 1 && !score) return <span className={`text-wine/35 ${className}`}>nieuw</span>;
  const tone = !score
    ? ""
    : score.anchor
      ? "font-semibold text-gold"
      : score.score > 1025
        ? "font-semibold text-emerald-700"
        : score.score < 975
          ? "text-red-600/75"
          : "text-wine/45";
  const title = score ? `Score ${score.score}${score.anchor ? ", anker" : ""}${score.reports ? `, ${score.reports} ${score.reports === 1 ? "melding" : "meldingen"}` : ""}` : undefined;
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${className}`} title={title}>
      <span className="text-wine/55">{times > 1 ? `${times}e keer` : "1e keer"}</span>
      {score ? <span className={tone}>· {score.score}</span> : null}
      {score?.reports ? <span className="text-red-700" aria-label={`${score.reports} melding`}>⚑</span> : null}
    </span>
  );
}
