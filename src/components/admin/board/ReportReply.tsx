"use client";

import { useState, useTransition } from "react";
import { saveFeedbackReplyAction, saveReportReplyAction } from "@/app/admin/(dashboard)/analytics/report-actions";
import type { FeedbackReportItem } from "@/lib/admin/feedback-overview";

const when = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" }).format(new Date(iso));

const EVENT: Record<string, string> = { delivered: "bezorgd", opened: "geopend", clicked: "geklikt", bounced: "teruggekomen", complained: "spam" };

type Reply = { note: string | null; at: string } | null;

/** Under a melding: the mail we wrote after it, our reaction added by hand, or "nog niet gereageerd". */
export function ReportReply({ m }: { m: FeedbackReportItem }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 space-y-1.5 text-xs">
      {m.mail ? (
        <div>
          <button type="button" onClick={() => setOpen((o) => !o)} className="text-left text-wine hover:text-burgundy">
            <span className="font-semibold text-emerald-700">Gereageerd</span> {when(m.mail.at)} · {m.mail.subject}
            {m.mail.event ? <span className="text-wine/50"> · {EVENT[m.mail.event] ?? m.mail.event}</span> : null}
            <span className="text-wine/40"> {open ? "▾" : "▸"}</span>
          </button>
          {open ? <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-white/70 px-3 py-2 text-[13px] leading-relaxed text-wine">{m.mail.text}</p> : null}
        </div>
      ) : null}
      <ManualReply reply={m.reply} missing={!m.mail} save={(note, clear) => saveReportReplyAction(m.id, note, clear)} />
    </div>
  );
}

/** Under a guest's written feedback: our reaction added by hand. */
export function FeedbackReply({ bookingId, reply }: { bookingId: string; reply: Reply }) {
  return (
    <div className="space-y-1.5 text-xs">
      <ManualReply reply={reply} missing={false} save={(note, clear) => saveFeedbackReplyAction(bookingId, note, clear)} />
    </div>
  );
}

function ManualReply({ reply, missing, save: saveAction }: { reply: Reply; missing: boolean; save: (note: string, clear: boolean) => Promise<unknown> }) {
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState(reply?.note ?? "");
  const [pending, start] = useTransition();
  const save = (clear = false) =>
    start(async () => {
      await saveAction(note, clear);
      setAdding(false);
    });

  return (
    <>
      {reply && !adding ? <ReplyNote reply={reply} onEdit={() => setAdding(true)} /> : null}
      {missing && !reply && !adding ? <p className="font-semibold text-red-700">Nog niet gereageerd</p> : null}
      {adding ? (
        <div className="space-y-1.5">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Wat we zeiden of stuurden"
            className="w-full rounded-lg border border-wine/15 bg-white px-3 py-2 text-[13px] text-wine focus:border-burgundy/40 focus:outline-none"
          />
          <div className="flex gap-3">
            <button type="button" disabled={pending} onClick={() => save()} className="font-semibold text-burgundy hover:underline disabled:opacity-50">
              {pending ? "Opslaan…" : "Opslaan"}
            </button>
            {reply ? (
              <button type="button" disabled={pending} onClick={() => save(true)} className="text-wine/50 hover:underline">
                Weghalen
              </button>
            ) : null}
            <button type="button" onClick={() => setAdding(false)} className="text-wine/50 hover:underline">
              Annuleer
            </button>
          </div>
        </div>
      ) : !reply ? (
        <button type="button" onClick={() => setAdding(true)} className="text-wine/55 hover:text-burgundy hover:underline">
          + Reactie toevoegen
        </button>
      ) : null}
    </>
  );
}

/** "Gereageerd {date} · first line", the rest of a longer note folds out. */
function ReplyNote({ reply, onEdit }: { reply: NonNullable<Reply>; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const note = reply.note?.trim() ?? "";
  const [first, ...more] = note.split(/\r?\n/);
  const rest = more.join("\n").trim();
  return (
    <div className="text-wine">
      <p>
        {rest ? (
          <button type="button" onClick={() => setOpen((o) => !o)} className="text-left hover:text-burgundy">
            <span className="font-semibold text-emerald-700">Gereageerd</span> {when(reply.at)} · {first}
            <span className="text-wine/40"> {open ? "▾" : "▸"}</span>
          </button>
        ) : (
          <>
            <span className="font-semibold text-emerald-700">Gereageerd</span> {when(reply.at)}
            {first ? <span> · {first}</span> : null}
          </>
        )}
        <button type="button" onClick={onEdit} className="ml-2 text-wine/45 hover:text-burgundy hover:underline">
          wijzig
        </button>
      </p>
      {open && rest ? <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-white/70 px-3 py-2 text-[13px] leading-relaxed text-wine">{rest}</p> : null}
    </div>
  );
}
