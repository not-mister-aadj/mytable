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
