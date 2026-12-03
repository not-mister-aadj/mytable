"use client";
import { QuizChoose } from "@/components/jouw-tafel/quiz/QuizChoose";
import { getQuizCopy } from "@/lib/jouw-tafel/quiz-copy";
import type { QuizEvent } from "@/lib/jouw-tafel/logic";

/** Local preview only: "Kies je zondag" with fixed answers. Not committed. */
export function PreviewKies({ events, now }: { events: QuizEvent[]; now: number }) {
  const noop = () => {};
  return (
    <div className="w-[390px] overflow-x-hidden px-4 pt-6">
      <QuizChoose
        locale="nl"
        copy={getQuizCopy("nl")}
        answers={{ birthDate: "1991-03-01", ageMatters: "yes", companion: "alone", language: "dutch", cities: ["Amsterdam", "Rotterdam", "Den Haag", "Utrecht", "Eindhoven"], city: "Amsterdam" } as never}
        events={events}
        now={now}
        notified={new Set()}
        handlers={{ onViewed: noop, onOpen: noop, onNotify: noop, onShare: noop, onInfo: noop }}
        tablePath={() => "#"}
        onAnswers={noop}
      />
    </div>
  );
}
