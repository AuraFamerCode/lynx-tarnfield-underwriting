"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Mail, Send } from "lucide-react";
import { useApp } from "@/lib/store";
import { fmtDateTime } from "@/lib/format";
import type { Decision, Submission } from "@/lib/types";
import { Button, Chip, Modal, cn } from "../ui";

export function BrokerEmailDialog({
  open,
  submission,
  decision,
  onClose,
}: {
  open: boolean;
  submission: Submission;
  decision: Decision | null;
  onClose: () => void;
}) {
  const { setBrokerEmail, sendBrokerEmail, toast } = useApp();
  const email = decision?.brokerEmail;
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && email) {
      setSubject(email.subject);
      setBody(email.body);
      setCopied(false);
      setBusy(false);
    }
  }, [open, email?.subject, email?.body]);

  if (!decision || !email) return null;
  const sent = email.status === "sent";

  const saveDraft = () => {
    setBrokerEmail(submission.id, decision.id, { ...email, subject, body });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("error", "Could not copy to clipboard");
    }
  };

  const markSent = async () => {
    setBusy(true);
    try {
      setBrokerEmail(submission.id, decision.id, { ...email, subject, body });
      await sendBrokerEmail(submission.id, decision.id);
      toast("success", "Broker email recorded as sent", `Logged in the decision record for ${submission.insuredName}.`);
      onClose();
    } catch (e) {
      toast("error", "Could not mark as sent", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={sent ? "Broker email — sent" : "Broker email — draft"}
      subtitle={`${submission.insuredName} · to ${submission.broker.contactName} (${submission.broker.agency})`}
      wide
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-[11.5px] leading-snug text-muted">
            Demo stand-in for Tarnfield&rsquo;s broker email: sending records the email in the audit trail; it does not leave the app.
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
            </Button>
            {sent ? (
              <Button variant="primary" onClick={onClose}>
                Close
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={saveDraft} disabled={busy}>
                  Save draft
                </Button>
                <Button variant="primary" onClick={markSent} disabled={busy || !subject.trim() || !body.trim()}>
                  <Send size={14} /> {busy ? "Recording…" : "Mark as sent"}
                </Button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {sent ? (
          <div className="flex items-center gap-2 rounded-lg border border-emerald/20 bg-emerald-soft/60 px-3.5 py-2.5 text-[12.5px] text-emerald">
            <Check size={15} /> Sent {email.sentAt ? fmtDateTime(email.sentAt) : ""} — logged to the decision record.
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-paper/60 px-3.5 py-2.5 text-[12px] text-muted">
            <Mail size={14} /> Draft written from the recorded decision and conditions. Edit before sending if needed.
          </div>
        )}

        <div>
          <label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Subject</label>
          <input
            value={subject}
            disabled={sent}
            onChange={(e) => setSubject(e.target.value)}
            className={cn("focus-ring mt-1 w-full rounded-lg border border-line-2 bg-surface px-3 py-2 text-[13px] font-medium text-ink outline-none focus:border-forest", sent && "bg-paper/50 text-ink-2")}
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Body</label>
          <textarea
            value={body}
            disabled={sent}
            onChange={(e) => setBody(e.target.value)}
            rows={16}
            className={cn(
              "focus-ring mt-1 w-full resize-y rounded-lg border border-line-2 bg-surface px-3.5 py-3 text-[13px] leading-relaxed text-ink outline-none focus:border-forest",
              sent && "bg-paper/50 text-ink-2"
            )}
          />
        </div>
        {!sent ? <Chip tone="outline">Attachments: none · sent from underwriting desk</Chip> : null}
      </div>
    </Modal>
  );
}
