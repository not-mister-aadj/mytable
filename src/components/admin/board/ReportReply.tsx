"use client";

import { useState, useTransition } from "react";
import { saveReportReplyAction } from "@/app/admin/(dashboard)/analytics/report-actions";
import type { FeedbackReportItem } from "@/lib/admin/feedback-overview";

const when = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" }).format(new Date(iso));

const EVENT: Record<string, string> = { delivered: "bezorgd", opened: "geopend", clicked: "geklikt", bounced: "teruggekomen", complained: "spam" };

/** Under a melding: the mail we wrote after it, our reaction added by hand, or "nog niet gereageerd". */
export function ReportReply({ m }: { m: FeedbackReportItem }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState(m.reply?.note ?? "");
  const [pending, start] = useTransition();
  const save = (clear = false) =>
    start(async () => {
      await saveReportReplyAction(m.id, note, clear);
      setAdding(false);
    });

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
      {m.reply && !adding ? (
        <p className="text-wine">
          <span className="font-semibold text-emerald-700">Gereageerd</span> {when(m.reply.at)}
          {m.reply.note ? <span className="whitespace-pre-wrap"> · {m.reply.note}</span> : null}
          <button type="button" onClick={() => setAdding(true)} className="ml-2 text-wine/45 hover:text-burgundy hover:underline">
            wijzig
          </button>
        </p>
      ) : null}
      {!m.mail && !m.reply && !adding ? <p className="font-semibold text-red-700">Nog niet gereageerd</p> : null}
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
            {m.reply ? (
              <button type="button" disabled={pending} onClick={() => save(true)} className="text-wine/50 hover:underline">
                Weghalen
              </button>
            ) : null}
            <button type="button" onClick={() => setAdding(false)} className="text-wine/50 hover:underline">
              Annuleer
            </button>
          </div>
        </div>
      ) : !m.reply ? (
        <button type="button" onClick={() => setAdding(true)} className="text-wine/55 hover:text-burgundy hover:underline">
          + Reactie toevoegen
        </button>
      ) : null}
    </div>
  );
}
