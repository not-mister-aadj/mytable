import assert from "node:assert/strict";
import { test } from "node:test";
import { emailKind } from "./email-kind";
import { quizReminderMail } from "./send-quiz-reminder-emails";

const url = "https://www.mytable.club/jouw-tafel/start";

test("quiz reminder: Dutch with a name", () => {
  const mail = quizReminderMail({ locale: "nl", firstName: "Paul", url });
  assert.equal(mail.subject, "Je bent bijna klaar, Paul");
  assert.match(mail.text, /^Hoi Paul,/);
  assert.match(mail.html, /Maak je aanmelding af/);
  assert.ok(mail.html.includes(`href="${url}"`));
  assert.equal(emailKind(mail.subject), "Quiz afmaken");
});

test("quiz reminder: English without a name", () => {
  const mail = quizReminderMail({ locale: "en", url });
  assert.equal(mail.subject, "You're almost done");
  assert.match(mail.text, /^Hi,/);
  assert.match(mail.html, /Finish signing up/);
  assert.equal(emailKind(mail.subject), "Quiz afmaken");
  assert.ok(!/—/.test(mail.text));
});
