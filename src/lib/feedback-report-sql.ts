/**
 * A report that counts: not withdrawn, and about someone or something (a
 * tablemate, the bar or "iemand anders"). One sent without either, like
 * "nvt" to get past the page, is not a report. `r` is feedback_reports.
 */
export const REAL_REPORT_SQL =
  "(r.withdrawn_at is null and (jsonb_array_length(r.about) > 0 or r.about_venue or r.about_other))";
