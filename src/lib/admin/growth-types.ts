/** Shared by the growth query and the chart (no database code here). */

/** New per day: accounts made, people paying for the first time or a second time, people churning. */
export type GrowthDay = { day: string; accounts: number; firstPaid: number; secondPaid: number; churned: number };
export type Growth = {
  days: GrowthDay[];
  /** Churn already certain for the coming CHURN_AHEAD days (unless they pay again), per day from tomorrow. */
  churnAhead: number[];
};

/** Paid before, then nothing for this many days: churned, on the day the period runs out. */
export const CHURN_DAYS = 180;
export const CHURN_AHEAD = 30;

