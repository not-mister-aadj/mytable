/** How a coming Sunday is selling: its pace over the last 14 days against what is still needed per day. */
export type PaceRisk = "full" | "ok" | "tight" | "behind";

export const PACE_DAYS = 14;

/** Red only in the last three weeks (before that a slow week is normal) and not for a table that is nearly full. */
export function paceRisk(open: number, capacity: number, needed: number, pace: number, daysLeft: number): PaceRisk {
  if (open === 0) return "full";
  if (pace >= needed) return "ok";
  // A seat or two open on a nearly full table is no alarm.
  if (pace >= needed * 0.5 || daysLeft > 21 || open <= 2 || open <= capacity * 0.1) return "tight";
  return "behind";
}

/** The risk for a Sunday from its seats, seats sold in the last PACE_DAYS days and days to go. */
export function sundayPace(s: { capacity: number; sold: number; recent: number; daysLeft: number }) {
  const open = Math.max(0, s.capacity - s.sold);
  const needed = open / Math.max(1, s.daysLeft);
  const pace = s.recent / PACE_DAYS;
  return { open, needed, pace, risk: paceRisk(open, s.capacity, needed, pace, s.daysLeft) };
}

export const PACE_STYLE: Record<PaceRisk, { dot: string; text: string; label: string }> = {
  full: { dot: "bg-emerald-600", text: "text-emerald-700", label: "vol" },
  ok: { dot: "bg-emerald-600", text: "text-wine", label: "op koers" },
  tight: { dot: "bg-amber-500", text: "text-wine", label: "krap" },
  behind: { dot: "bg-red-700", text: "font-semibold text-red-700", label: "achter" },
};
