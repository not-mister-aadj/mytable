import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { jouwTafelStartPath, type Locale } from "@/i18n/config";
import { buttonMail, sendSundayMail } from "@/lib/admin/sunday-mails";
import { mailLoginUrl } from "@/lib/auth/mail-login";
import { getSiteUrl } from "@/lib/env";
import { resolveEmailLocale } from "@/lib/email/resolve-email-locale";
import { amsterdamParts } from "@/lib/invites/logic";
import { QUIZ_METADATA_KEY, firstNameFromMetadata, isQuizComplete, sanitizeQuizState } from "@/lib/jouw-tafel/quiz-logic";

/** The mail's kind in the catalog and the mail log; also how a second send is prevented. */
export const QUIZ_REMINDER_KIND = "Quiz afmaken";
const FROM = "MyTable <hallo@tafels.mytable.club>";
const DELAY_MS = 24 * 60 * 60 * 1000;
/** Quizzes left before this day get no reminder (the October ones were too long ago). */
const SINCE = Date.parse("2026-11-25T00:00:00+01:00");
/** Only in the day (Amsterdam, minutes since midnight); a night attempt waits for 10:00. */
const FROM_MIN = 10 * 60;
const UNTIL_MIN = 20 * 60;

export type QuizReminderResult = { email: string; ok: boolean };

export function quizReminderMail(input: { locale: Locale; firstName?: string; url: string }) {
  const { locale, firstName, url } = input;
  const en = locale === "en";
  const subject = en
    ? `You're almost done${firstName ? `, ${firstName}` : ""}`
    : `Je bent bijna klaar${firstName ? `, ${firstName}` : ""}`;
  const text = (
    en
      ? [
          firstName ? `Hi ${firstName},` : "Hi,",
          "",
          "You started signing up for MyTable, but you haven't finished yet. Finish it and you'll hear when there's a Sunday in your city.",
          "",
          "It takes a few minutes and you'll pick up where you left off.",
          "",
          url,
          "",
          "See you soon,",
          "MyTable",
        ]
      : [
          firstName ? `Hoi ${firstName},` : "Hoi,",
          "",
          "Je bent begonnen met je aanmelding bij MyTable, maar die is nog niet af. Maak hem af, dan hoor je wanneer er een zondag in jouw stad is.",
          "",
          "Het duurt een paar minuten en je gaat verder waar je was.",
          "",
          url,
          "",
          "Tot snel,",
          "MyTable",
        ]
  ).join("\n");
  return { subject, from: FROM, ...buttonMail(text, url, en ? "Finish signing up" : "Maak je aanmelding af") };
}

/**
 * Once per account: 24 hours after the last answer of a quiz that isn't
 * finished, when there is no paid booking (buyers skip the quiz on purpose).
 * The mail log is the claim: an address that has this mail never gets it again.
 */
export async function sendQuizReminderEmails(now: Date = new Date()): Promise<QuizReminderResult[]> {
  const { minutes } = amsterdamParts(now);
  if (minutes < FROM_MIN || minutes >= UNTIL_MIN) return [];
  const db = getDb();
  const due = now.getTime() - DELAY_MS;

  const candidates = (await db.execute(sql`
    select u.id, lower(trim(u.email)) as email, u.raw_user_meta_data as meta
    from auth.users u
    where u.email is not null
      -- Our own accounts (testing the quiz) never get it.
      and lower(u.email) !~ '@mytable\\.club$'
      and (u.raw_user_meta_data -> ${QUIZ_METADATA_KEY} ->> 'updatedAt') ~ '^[0-9]+$'
      and (u.raw_user_meta_data -> ${QUIZ_METADATA_KEY} ->> 'updatedAt')::bigint between ${SINCE} and ${due}
      and coalesce(u.raw_user_meta_data -> ${QUIZ_METADATA_KEY} ->> 'completedAt', '') = ''
      and not exists (select 1 from bookings b where lower(b.email) = lower(trim(u.email)) and b.payment_status = 'paid')
      and not exists (select 1 from email_log l left join customers c on c.id = l.customer_id
        where (l.email_normalized = lower(trim(u.email)) or c.email_normalized = lower(trim(u.email))) and l.template = ${QUIZ_REMINDER_KIND})
    order by 2
    limit 20
  `)) as unknown as Array<{ id: string; email: string; meta: Record<string, unknown> | null }>;

  const site = getSiteUrl().replace(/\/$/, "");
  const results: QuizReminderResult[] = [];
  for (const user of candidates) {
    const meta = user.meta ?? {};
    const state = sanitizeQuizState(meta[QUIZ_METADATA_KEY]);
    if (isQuizComplete(state.answers)) continue;
    const locale = await resolveEmailLocale({ email: user.email, userId: user.id });
    const firstName = state.answers.name?.trim().split(/\s+/)[0] || firstNameFromMetadata(meta) || undefined;
    // Signs them in (mail-login.ts), then the quiz picks up where they stopped.
    const url = await mailLoginUrl(user.email, jouwTafelStartPath(locale), site);
    const mail = quizReminderMail({ locale, firstName, url });
    const id = await sendSundayMail(user.email, { ...mail, meta: { template: QUIZ_REMINDER_KIND, vars: { locale, firstName: firstName ?? null } } }).catch(
      () => null,
    );
    results.push({ email: user.email, ok: Boolean(id) });
  }
  return results;
}
