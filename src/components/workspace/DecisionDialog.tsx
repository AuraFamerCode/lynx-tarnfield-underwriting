"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileSignature, Info, Scale } from "lucide-react";
import { useApp } from "@/lib/store";
import { AUTHORITY_LABEL, AUTHORITY_ORDER, roleAuthority } from "@/lib/appetite";
import { OUTCOME_META, fmtMoney, recommendationLabel } from "@/lib/format";
import type { Decision, DecisionOutcome, Submission } from "@/lib/types";
import { Button, Chip, Modal, cn } from "../ui";

export function DecisionDialog({
  open,
  outcome,
  submission,
  onClose,
  onRecorded,
}: {
  open: boolean;
  outcome: DecisionOutcome;
  submission: Submission;
  onClose: () => void;
  onRecorded: (decision: Decision, nextStep?: "broker_email") => void;
}) {
  const { currentUser, recordDecision, toast } = useApp();
  const rec = submission.recommendation!;
  const userAuth = currentUser ? roleAuthority(currentUser.role) : null;
  const isDeclineOverride = outcome === "quote" && rec.merits === "decline";
  const requiredAuthority = isDeclineOverride ? "senior" : rec.authority;
  const withinAuthority = !!userAuth && (outcome === "refer" || AUTHORITY_ORDER[userAuth] >= AUTHORITY_ORDER[requiredAuthority]);
  const authorityOk = withinAuthority;
  const agreed =
    (outcome === "refer" && rec.outcome === "refer") || (!!rec.expectedIfAccepted && outcome === rec.expectedIfAccepted && withinAuthority);

  const [rationale, setRationale] = useState("");
  const [conditions, setConditions] = useState("");
  const [quotedPremium, setQuotedPremium] = useState<string>(String(rec.premium.total));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setRationale("");
      setConditions(rec.conditions.join("\n"));
      setQuotedPremium(String(rec.premium.total));
      setBusy(false);
    }
  }, [open, outcome, rec.id]);

  if (!currentUser) return null;

  const titles: Record<DecisionOutcome, string> = {
    quote: "Record decision — Quote",
    decline: "Record decision — Decline",
    refer: "Refer to higher authority",
  };

  let referTarget: "senior" | "cuo" = "senior";
  if (outcome === "refer" && userAuth) {
    if (AUTHORITY_ORDER[requiredAuthority] > AUTHORITY_ORDER[userAuth]) referTarget = requiredAuthority === "cuo" ? "cuo" : "senior";
    else if (userAuth === "underwriter") referTarget = "senior";
    else referTarget = "cuo";
  }

  const insertPreparedRationale = () => {
    const points = rec.reasons
      .filter((r) => r.kind !== "flag")
      .slice(0, 3)
      .map((r) => r.detail)
      .join(" ");
    setRationale(`${rec.headline}. ${rec.summary}${points ? ` Key points: ${points}` : ""}`.trim());
  };

  const submit = async () => {
    setBusy(true);
    try {
      const premiumNum = outcome === "quote" ? Number(quotedPremium.replace(/[^0-9.]/g, "")) : null;
      const decision = await recordDecision(submission.id, {
        outcome,
        rationale,
        conditions: conditions.split("\n").map((c) => c.trim()).filter(Boolean),
        quotedPremium: outcome === "quote" ? (Number.isFinite(premiumNum) ? premiumNum : rec.premium.total) : null,
      });
      toast(
        "success",
        outcome === "quote" ? "Quote recorded" : outcome === "decline" ? "Decline recorded" : `Referred to ${AUTHORITY_LABEL[referTarget]}`,
        agreed ? "Decision recorded as agreeing with the first read." : "Recorded as an override with your rationale."
      );
      onRecorded(decision, outcome === "refer" ? undefined : "broker_email");
    } catch (e) {
      toast("error", "Could not record the decision", e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const canSubmit = rationale.trim().length >= 12 && !busy && withinAuthority;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titles[outcome]}
      subtitle={`${submission.insuredName} · ${submission.ref}`}
      wide
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-[11.5px] text-muted">
            <Scale size={13} />
            Authority held: <strong className="text-ink">{userAuth ? AUTHORITY_LABEL[userAuth] : "None"}</strong> · {outcome === "refer" ? "Referred to:" : "Required:"}{" "}
            <strong className={outcome === "refer" ? "text-violet" : authorityOk ? "text-emerald" : "text-red"}>{AUTHORITY_LABEL[requiredAuthority]}</strong>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submit} disabled={!canSubmit}>
              {busy ? "Recording…" : outcome === "refer" ? `Refer to ${AUTHORITY_LABEL[referTarget]}` : outcome === "quote" ? "Record quote" : "Record decline"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* First read summary */}
        <div className="rounded-xl border border-line bg-paper/60 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">First read presented</span>
            <Chip tone={OUTCOME_META[rec.outcome].tone as any}>{recommendationLabel(rec.outcome, rec.authority)}</Chip>
            <span className="text-[11px] text-muted">{AUTHORITY_LABEL[rec.authority]} authority</span>
          </div>
          <div className="mt-1.5 text-[13px] font-medium leading-snug text-ink">{rec.headline}</div>
          {rec.summary ? <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{rec.summary}</p> : null}
        </div>

        {/* Override / agreement notice */}
        {!agreed ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber/30 bg-amber-soft/70 px-4 py-3 text-[12.5px] leading-relaxed text-amber-900">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber" />
            <div>
              {isDeclineOverride ? (
                <>
                  <strong>Appetite exception.</strong> The first read recommends declining this risk. Quoting it is recorded as an override and requires Senior Underwriter
                  authority. Your rationale is shown alongside the recommendation in the decision record.
                </>
              ) : outcome === "refer" && rec.outcome !== "refer" ? (
                <>
                  <strong>Referral.</strong> The first read did not call for a referral, but you are referring the file to {AUTHORITY_LABEL[referTarget]}. The record shows the
                  first read and the referral side by side.
                </>
              ) : (
                <>
                  <strong>Override of first read.</strong> Your decision differs from the first read&rsquo;s expected outcome ({rec.expectedIfAccepted === "decline" ? "Decline" : "Quote"}). The
                  decision record will show the recommendation, your decision and this rationale.
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald/20 bg-emerald-soft/60 px-4 py-2.5 text-[12.5px] text-emerald">
            <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
            <div>
              {outcome === "refer" && rec.outcome === "refer"
                ? "Following the first read's referral recommendation. The file moves to the higher authority's queue."
                : "Agrees with the first read. The record will show the recommendation and your decision side by side."}
            </div>
          </div>
        )}

        {outcome === "refer" ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-violet/20 bg-violet-soft/60 px-4 py-3 text-[12.5px] leading-relaxed text-violet">
            <Info size={15} className="mt-0.5 shrink-0" />
            <div>
              This file will be referred to <strong>{referTarget === "cuo" ? "Elena Vasquez, Chief Underwriting Officer" : "Priya Nair, Senior Underwriter"}</strong> and appear in
              their queue. No broker email is sent automatically for a referral.
            </div>
          </div>
        ) : null}

        {outcome === "quote" ? (
          <div>
            <label className="text-[11.5px] font-semibold text-ink">Quoted annual premium</label>
            <div className="mt-1 flex items-center gap-3">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">$</span>
                <input
                  value={quotedPremium}
                  onChange={(e) => setQuotedPremium(e.target.value.replace(/[^0-9]/g, ""))}
                  inputMode="numeric"
                  className="focus-ring w-full rounded-lg border border-line-2 bg-surface py-2 pl-7 pr-3 text-[14px] font-medium tabular-nums text-ink outline-none focus:border-forest"
                />
              </div>
              <div className="text-[11.5px] leading-snug text-muted">
                Indicative: {fmtMoney(rec.premium.total)} <span className="text-muted/70">({fmtMoney(rec.premium.low)} – {fmtMoney(rec.premium.high)})</span>
              </div>
            </div>
          </div>
        ) : null}

        <div>
          <div className="flex items-center justify-between">
            <label className="text-[11.5px] font-semibold text-ink">
              Rationale <span className="font-normal text-red">*</span>
            </label>
            <button type="button" onClick={insertPreparedRationale} className="focus-ring inline-flex items-center gap-1 rounded text-[11px] font-medium text-forest hover:underline">
              <FileSignature size={11} /> Insert first-read summary
            </button>
          </div>
          <textarea
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            rows={4}
            placeholder="Why are you deciding this way? This is the reason regulators and internal audit will read alongside the recommendation."
            className="focus-ring mt-1 w-full resize-y rounded-lg border border-line-2 bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-muted/60 focus:border-forest"
          />
          <div className="mt-1 text-[11px] text-muted">Required. Stored in the hash-chained audit record with your name, role, authority and timestamp.</div>
        </div>

        {outcome !== "decline" ? (
          <div>
            <label className="text-[11.5px] font-semibold text-ink">{outcome === "refer" ? "Notes for the senior underwriter (optional)" : "Conditions on the quote (optional)"}</label>
            <textarea
              value={conditions}
              onChange={(e) => setConditions(e.target.value)}
              rows={3}
              placeholder="One condition per line"
              className="focus-ring mt-1 w-full resize-y rounded-lg border border-line-2 bg-surface px-3 py-2 text-[12.5px] leading-relaxed text-ink outline-none placeholder:text-muted/60 focus:border-forest"
            />
            <div className="mt-1 text-[11px] text-muted">
              {outcome === "refer" ? "Recorded with the referral." : "One per line. Included in the decision record and in the broker email draft."}
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

export function outcomeTone(outcome: DecisionOutcome): string {
  return outcome === "quote" ? "emerald" : outcome === "decline" ? "red" : "violet";
}
