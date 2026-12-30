"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock,
  FileCheck2,
  FileText,
  Info,
  Mail,
  MapPin,
  Percent,
  Scale,
  ScrollText,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { useApp } from "@/lib/store";
import { AUTHORITY_LABEL, AUTHORITY_ORDER, roleAuthority } from "@/lib/appetite";
import {
  OUTCOME_META,
  STATUS_META,
  fmtDateTime,
  fmtMoney,
  recommendationLabel,
  slaInfo,
  timeAgo,
  truncate,
} from "@/lib/format";
import { USER_BY_ID } from "@/lib/users";
import { buildFactLedger, computeLossStats } from "@/lib/agents/checks";
import type {
  Decision,
  DecisionOutcome,
  EvidenceRef,
  RecommendationReason,
  Submission,
  SubmissionDocument,
} from "@/lib/types";
import { Avatar, Button, Card, Chip, EmptyState, SectionLabel, cn } from "../ui";
import { DocViewer, EvidenceButton, type EvidenceHighlight } from "./DocViewer";
import { DecisionDialog } from "./DecisionDialog";
import { BrokerEmailDialog } from "./BrokerEmailDialog";
import { RunFirstRead } from "./RunFirstRead";

export function Workspace({ submissionId }: { submissionId: string }) {
  const { submissions, hydrated, currentUser } = useApp();
  if (!hydrated) return null;
  const found = submissions.find((s) => s.id === submissionId);
  if (!found) {
    return (
      <EmptyState
        title="Submission not found"
        detail="It may have been cleared when the demo data was reset."
        action={
          <Link href="/queue">
            <Button variant="outline">Back to queue</Button>
          </Link>
        }
      />
    );
  }
  if (!currentUser) return null;
  return <WorkspaceInner key={found.id} submissionId={submissionId} />;
}

function WorkspaceInner({ submissionId }: { submissionId: string }) {
  const { submissions, currentUser, sendFollowup, setBrokerEmail, toast } = useApp();
  const router = useRouter();
  const s = submissions.find((x) => x.id === submissionId)!;
  const [selectedDocId, setSelectedDocId] = useState<string | null>(s.documents[0]?.id ?? null);
  const [highlight, setHighlight] = useState<EvidenceHighlight>(null);
  const [decisionDialog, setDecisionDialog] = useState<DecisionOutcome | null>(null);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const followupRef = useRef<HTMLDivElement>(null);

  const ledger = useMemo(() => {
    if (!s.extracted || !s.reconcile || !s.recommendation) return {};
    const lossStats = computeLossStats(s.extracted.loss_runs, s.receivedAt);
    return buildFactLedger(s.extracted, s.reconcile, lossStats, s.recommendation.premium, s.documents);
  }, [s.extracted, s.reconcile, s.recommendation, s.receivedAt, s.documents]);

  if (!currentUser) return null;

  const needsFirstRead = s.status === "new" || s.agentRuns.length === 0;
  const rec = s.recommendation;
  const latestDecision = s.decisions.length ? s.decisions[s.decisions.length - 1] : null;
  const sla = slaInfo(s.receivedAt);
  const statusMeta = STATUS_META[s.status];

  const openEvidence = (ev: EvidenceRef) => {
    setHighlight({ docId: ev.docId, quote: ev.quote, locator: ev.locator });
    setSelectedDocId(ev.docId);
    if (typeof window !== "undefined" && window.innerWidth < 1280) {
      setTimeout(() => asideRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    }
  };

  const evidenceForPaths = (paths?: string[]): EvidenceRef[] => {
    if (!paths?.length) return [];
    const seen = new Set<string>();
    const out: EvidenceRef[] = [];
    for (const p of paths) {
      const entry = (ledger as Record<string, { evidence?: EvidenceRef[] }>)[p];
      if (!entry) continue;
      for (const ev of entry.evidence || []) {
        const key = `${ev.docId}|${ev.quote}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(ev);
        }
      }
    }
    return out.slice(0, 3);
  };

  const onDecisionRecorded = async (decision: Decision, nextStep?: "broker_email") => {
    setDecisionDialog(null);
    if (nextStep === "broker_email" && (decision.outcome === "quote" || decision.outcome === "decline")) {
      try {
        const res = await fetch("/api/broker-reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            insuredName: s.insuredName,
            ref: s.ref,
            brokerContact: s.broker.contactName,
            brokerAgency: s.broker.agency,
            outcome: decision.outcome,
            rationale: decision.rationale,
            conditions: decision.conditions,
            quotedPremium: decision.quotedPremium ?? null,
            effectiveDate: s.extracted?.application.request.effective_date ?? null,
            lines: s.extracted?.application.request.lines_of_business ?? [],
            underwriterName: decision.decidedByName,
            underwriterTitle: decision.decidedByTitle,
          }),
        });
        if (!res.ok) throw new Error("draft failed");
        const draft = await res.json();
        setBrokerEmail(s.id, decision.id, { subject: draft.subject, body: draft.body, status: "draft" });
        setEmailDialogOpen(true);
      } catch {
        toast("info", "Decision recorded", "The broker email draft could not be generated — you can open the decision panel to see the record.");
      }
    }
  };

  return (
    <div className="animate-fade-up">
      {/* Header */}
      <div className="border-b border-line pb-5">
        <div className="flex items-center gap-1.5 text-[12px] text-muted">
          <Link href="/queue" className="focus-ring inline-flex items-center gap-1 rounded hover:text-ink">
            <ArrowLeft size={13} /> Queue
          </Link>
          <span className="text-line-2">/</span>
          <span className="font-mono text-[11.5px]">{s.ref}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-serif text-[30px] leading-tight tracking-[-0.01em] text-ink">{s.insuredName}</h1>
              <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium", statusMeta.className)}>
                <span className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dot)} />
                {statusMeta.label}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted">
              <span>{s.lineOfBusiness}</span>
              <span className="text-line-2">·</span>
              <span>
                {s.brokerName} · {s.broker.contactName}
              </span>
              <span className="text-line-2">·</span>
              <span>TIV {fmtMoney(s.tiv)}</span>
              <span className="text-line-2">·</span>
              <span>Received {fmtDateTime(s.receivedAt)}</span>
              <span className="text-line-2">·</span>
              {s.status === "decided" && latestDecision ? (
                <span className={cn("inline-flex items-center gap-1", (new Date(latestDecision.decidedAt).getTime() - new Date(s.receivedAt).getTime()) / 86400000 <= 3 ? "text-emerald" : "text-amber")}>
                  <CheckCircle2 size={11} /> Decided {fmtDateTime(latestDecision.decidedAt)} · {((new Date(latestDecision.decidedAt).getTime() - new Date(s.receivedAt).getTime()) / 86400000).toFixed(1)}d from receipt
                </span>
              ) : (
                <span className={cn("inline-flex items-center gap-1", sla.tone === "late" ? "text-red" : sla.tone === "warn" ? "text-amber" : "text-muted")}>
                  <Clock size={11} /> {sla.dayOf} · {sla.label}
                </span>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link href={`/submissions/${s.id}/record`}>
              <Button variant="outline" size="sm">
                <ScrollText size={14} /> Decision record
              </Button>
            </Link>
            {!needsFirstRead && latestDecision && (latestDecision.outcome === "quote" || latestDecision.outcome === "decline") ? (
              <Button variant="outline" size="sm" onClick={() => setEmailDialogOpen(true)}>
                <Mail size={14} /> Broker email
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {needsFirstRead ? (
        <div className="mt-6">
          <RunFirstRead submission={s} />
        </div>
      ) : (
        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_404px]">
          {/* ── Main column ─────────────────────────────────────────────── */}
          <div className="min-w-0 space-y-5">
            {rec ? (
              latestDecision ? (
                <DecisionHero submission={s} decision={latestDecision} rec={rec} setDecisionDialog={(o) => setDecisionDialog(o)} />
              ) : (
                <RecommendationHero submission={s} evidenceForPaths={evidenceForPaths} openEvidence={openEvidence} onOpenDecision={(o) => setDecisionDialog(o)} onScrollFollowup={() => followupRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })} />
              )
            ) : null}

            {/* Broker follow-up */}
            {s.followup ? (
              <div ref={followupRef}>
                <FollowupCard submission={s} />
              </div>
            ) : null}

            {/* Risk highlights */}
            {s.risk && s.risk.risk_highlights.length > 0 ? (
              <Card className="px-5 py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles size={14} className="text-copper" />
                    <div className="text-[13px] font-semibold text-ink">What the first read noticed</div>
                  </div>
                  <span className="text-[11px] text-muted">Grounded in the fact ledger</span>
                </div>
                <div className="mt-3 grid gap-2.5">
                  {s.risk.risk_highlights.map((h, i) => (
                    <div key={i} className="flex items-start gap-3 rounded-lg border border-line bg-paper/40 px-3.5 py-2.5">
                      <span
                        className={cn(
                          "mt-1 h-2 w-2 shrink-0 rounded-full",
                          h.severity === "high" ? "bg-red" : h.severity === "medium" ? "bg-amber" : "bg-sky"
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-ink">{h.title}</div>
                        <div className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{h.detail}</div>
                      </div>
                      <EvidenceButton evidence={evidenceForPaths(h.evidencePaths)} onOpen={openEvidence} />
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {/* Appetite check */}
            {s.risk && s.recommendation ? <AppetiteCheck submission={s} evidenceForPaths={evidenceForPaths} onOpenEvidence={openEvidence} /> : null}

            {/* Key facts */}
            {s.facts.length > 0 ? <KeyFacts submission={s} onOpenEvidence={openEvidence} /> : null}

            {/* Locations */}
            {s.extracted && s.extracted.locations.length > 0 ? <LocationsCard submission={s} onOpenEvidence={openEvidence} /> : null}

            {/* Loss history */}
            {s.extracted ? <LossHistoryCard submission={s} onOpenEvidence={openEvidence} /> : null}

            {/* Reconciliation */}
            {s.reconcile ? <ReconcileCard submission={s} onOpenEvidence={openEvidence} /> : null}

            {/* Indicative pricing */}
            {rec ? <PricingCard submission={s} /> : null}

            {/* Agent runs */}
            {s.agentRuns.length > 0 ? <AgentRunsCard submission={s} /> : null}
          </div>

          {/* ── Right column ────────────────────────────────────────────── */}
          <aside ref={asideRef} className="min-w-0 space-y-4 xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:self-start xl:overflow-y-auto xl:pb-2 xl:pr-1">
            <DocViewer documents={s.documents} selectedDocId={selectedDocId} onSelectDoc={setSelectedDocId} highlight={highlight} onClearHighlight={() => setHighlight(null)} />
            <DecisionPanel
              submission={s}
              onPick={(o) => setDecisionDialog(o)}
              onOpenEmail={() => setEmailDialogOpen(true)}
              latestDecision={latestDecision}
            />
            <ActivityCard submission={s} onOpenEvidence={openEvidence} />
          </aside>
        </div>
      )}

      {/* Dialogs */}
      {rec && decisionDialog ? (
        <DecisionDialog
          open={!!decisionDialog}
          outcome={decisionDialog}
          submission={s}
          onClose={() => setDecisionDialog(null)}
          onRecorded={onDecisionRecorded}
        />
      ) : null}
      {latestDecision ? (
        <BrokerEmailDialog open={emailDialogOpen} submission={s} decision={latestDecision} onClose={() => setEmailDialogOpen(false)} />
      ) : null}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Hero cards
// ────────────────────────────────────────────────────────────────────────────

const MERITS_META: Record<string, { label: string; tone: "emerald" | "amber" | "red" | "sky" }> = {
  in_appetite: { label: "In appetite", tone: "emerald" },
  refer: { label: "Referral triggers", tone: "amber" },
  decline: { label: "Decline triggers", tone: "red" },
  insufficient_info: { label: "Information missing", tone: "sky" },
};

const OUTCOME_BIG: Record<string, string> = {
  quote: "border-emerald/25 bg-emerald-soft text-emerald",
  refer: "border-amber/30 bg-amber-soft text-amber",
  decline: "border-red/25 bg-red-soft text-red",
  request_info: "border-sky/25 bg-sky-soft text-sky",
};

const OUTCOME_BAR: Record<string, string> = {
  quote: "bg-emerald",
  refer: "bg-amber",
  decline: "bg-red",
  request_info: "bg-sky",
};

function outcomeIcon(outcome: string) {
  if (outcome === "quote") return <CheckCircle2 size={17} />;
  if (outcome === "decline") return <XCircle size={17} />;
  if (outcome === "refer") return <ArrowUpRight size={17} />;
  return <Info size={17} />;
}

function ReasonRow({ r, evidenceForPaths, onOpenEvidence }: { r: RecommendationReason; evidenceForPaths: (p?: string[]) => EvidenceRef[]; onOpenEvidence: (e: EvidenceRef) => void }) {
  const tone =
    r.kind === "decline" ? "red" : r.kind === "refer" ? "amber" : r.kind === "authority" ? "violet" : r.kind === "gap" ? "sky" : "neutral";
  const label = r.kind === "decline" ? "Decline" : r.kind === "refer" ? "Refer" : r.kind === "authority" ? "Authority" : r.kind === "gap" ? "Info gap" : "Flag";
  return (
    <div className="flex items-start gap-2.5 px-3.5 py-2.5">
      <span className="mt-0.5 w-[64px] shrink-0">
        <Chip tone={tone as any} className="w-full justify-center">
          {label}
        </Chip>
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-semibold leading-snug text-ink">{r.ruleTitle}</div>
        <div className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{r.detail}</div>
      </div>
      <EvidenceButton evidence={evidenceForPaths(r.evidencePaths)} onOpen={onOpenEvidence} />
    </div>
  );
}

function RecommendationHero({
  submission,
  evidenceForPaths,
  openEvidence,
  onOpenDecision,
  onScrollFollowup,
}: {
  submission: Submission;
  evidenceForPaths: (p?: string[]) => EvidenceRef[];
  openEvidence: (e: EvidenceRef) => void;
  onOpenDecision: (o: DecisionOutcome) => void;
  onScrollFollowup: () => void;
}) {
  const { currentUser } = useApp();
  const s = submission;
  const rec = s.recommendation!;
  const merits = MERITS_META[rec.merits];
  const userAuth = currentUser ? roleAuthority(currentUser.role) : null;
  const canDecide = !!userAuth && ["underwriter", "senior", "cuo"].includes(currentUser!.role);
  const requiredFor = (o: DecisionOutcome) => (o === "quote" && rec.merits === "decline" ? "senior" : rec.authority);

  return (
    <Card className="overflow-hidden">
      <div className={cn("h-[3px] w-full", OUTCOME_BAR[rec.outcome])} />
      <div className="px-5 pb-5 pt-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>Agent recommendation · Appetite Guide v{rec.guideVersion}</SectionLabel>
          <div className="flex items-center gap-1.5 text-[11px] text-muted">
            <Clock size={11} /> Prepared {timeAgo(s.preparedAt)} · {s.agentRuns.length} agent steps logged
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <span className={cn("inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[14px] font-semibold", OUTCOME_BIG[rec.outcome])}>
            {outcomeIcon(rec.outcome)}
            {recommendationLabel(rec.outcome, rec.authority)}
          </span>
          <Chip tone="outline">
            <Scale size={11} /> {AUTHORITY_LABEL[rec.authority]} authority
          </Chip>
          <Chip tone={merits.tone}>{merits.label}</Chip>
        </div>

        <h2 className="mt-4 font-serif text-[23px] leading-[1.22] tracking-[-0.005em] text-ink">{rec.headline}</h2>
        {rec.summary ? <p className="mt-2 max-w-[68ch] text-[13.5px] leading-relaxed text-ink-2">{rec.summary}</p> : null}

        {rec.reasons.length > 0 ? (
          <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper/40">
            {rec.reasons.map((r, i) => (
              <ReasonRow key={`${r.ruleId}-${i}`} r={r} evidenceForPaths={evidenceForPaths} onOpenEvidence={openEvidence} />
            ))}
          </div>
        ) : null}

        {rec.conditions.length > 0 ? (
          <div className="mt-4">
            <SectionLabel>{rec.outcome === "request_info" ? "Also needed" : "Suggested conditions"}</SectionLabel>
            <ul className="mt-2 space-y-1.5">
              {rec.conditions.map((c) => (
                <li key={c} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-2">
                  <Check size={13} className="mt-0.5 shrink-0 text-emerald" />
                  {c}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {rec.outcome === "request_info" && s.followup && (currentUser?.role === "assistant" || currentUser?.role === "ops") ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Button variant="primary" size="sm" onClick={onScrollFollowup}>
              <Send size={13} /> Review &amp; send broker request
            </Button>
            <span className="text-[11.5px] text-muted">The follow-up agent has drafted the email below.</span>
          </div>
        ) : null}

        {s.status === "referred" && canDecide && currentUser?.id === s.assigneeId ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <span className="text-[12px] text-muted">This file is with you. Record your decision:</span>
            <DecisionButtons rec={rec} userAuth={userAuth!} onPick={onOpenDecision} compact />
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function DecisionHero({ submission, decision, rec, setDecisionDialog }: { submission: Submission; decision: Decision; rec: NonNullable<Submission["recommendation"]>; setDecisionDialog: (o: DecisionOutcome) => void }) {
  const { currentUser } = useApp();
  const user = currentUser ? USER_BY_ID[decision.decidedById] : null;
  const isQuote = decision.outcome === "quote";
  const isRefer = decision.outcome === "refer";
  const cuAuth = currentUser ? roleAuthority(currentUser.role) : null;
  const canActOnReferral = isRefer && !!currentUser && currentUser.id === submission.assigneeId && !!cuAuth && ["underwriter", "senior", "cuo"].includes(currentUser.role);
  const outcomeLabel = isQuote ? "Quoted" : isRefer ? "Referred" : "Declined";
  const tone = isQuote ? "emerald" : isRefer ? "violet" : "red";
  return (
    <Card className="overflow-hidden">
      <div className={cn("h-[3px] w-full", isQuote ? "bg-emerald" : isRefer ? "bg-violet" : "bg-red")} />
      <div className="px-5 pb-5 pt-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>Human decision on record</SectionLabel>
          <span className="text-[11px] text-muted">Recorded {fmtDateTime(decision.decidedAt)}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={cn("inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[15px] font-semibold", OUTCOME_BIG[decision.outcome])}>
            {outcomeIcon(decision.outcome)} {outcomeLabel}
          </span>
          {decision.outcome === "quote" && decision.quotedPremium ? <Chip tone="emerald">Quoted premium {fmtMoney(decision.quotedPremium)}</Chip> : null}
          {decision.agreedWithRecommendation ? (
            <Chip tone="emerald">
              <Check size={11} /> Agreed with first read
            </Chip>
          ) : (
            <Chip tone="amber">
              <AlertTriangle size={11} /> Override — rationale recorded
            </Chip>
          )}
          {isRefer && decision.referredToRole ? <Chip tone="violet">Referred to {AUTHORITY_LABEL[decision.referredToRole]}</Chip> : null}
        </div>

        <div className="mt-4 flex items-start gap-3 rounded-xl border border-line bg-paper/40 px-4 py-3">
          {user ? <Avatar user={user} size={34} /> : null}
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-ink">
              {decision.decidedByName} <span className="font-normal text-muted">· {decision.decidedByTitle}</span>
            </div>
            <div className="text-[11.5px] text-muted">
              {decision.outcome === "refer" ? (
                <>Authority held: {AUTHORITY_LABEL[decision.userAuthority]} · Referred to {AUTHORITY_LABEL[decision.requiredAuthority]}</>
              ) : (
                <>
                  Authority held: {AUTHORITY_LABEL[decision.userAuthority]} · Required: {AUTHORITY_LABEL[decision.requiredAuthority]}
                  {decision.withinAuthority ? " · within authority" : " · outside authority"}
                </>
              )}
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-ink">{decision.rationale}</p>
            {decision.conditions.length > 0 ? (
              <div className="mt-3">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">Conditions</div>
                <ul className="mt-1.5 space-y-1">
                  {decision.conditions.map((c) => (
                    <li key={c} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-2">
                      <Check size={13} className="mt-0.5 shrink-0 text-forest" /> {c}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>

        {canActOnReferral && cuAuth ? (
          <div className="mt-4 rounded-xl border border-violet/25 bg-violet-soft/40 px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[12.5px] font-semibold text-ink">This referral is with you</div>
                <div className="text-[11.5px] text-muted">
                  You hold {AUTHORITY_LABEL[cuAuth]} authority · required for this file: {AUTHORITY_LABEL[rec.authority]}
                </div>
              </div>
              <DecisionButtons rec={rec} userAuth={cuAuth} onPick={(o) => setDecisionDialog(o)} compact />
            </div>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-[12px] text-muted">
          <span>
            First read presented: <strong className="font-medium text-ink-2">{recommendationLabel(rec.outcome, rec.authority)}</strong> — {rec.headline}
          </span>
        </div>
      </div>
    </Card>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Decision panel + buttons
// ────────────────────────────────────────────────────────────────────────────

function DecisionButtons({
  rec,
  userAuth,
  onPick,
  compact,
}: {
  rec: NonNullable<Submission["recommendation"]>;
  userAuth: "underwriter" | "senior" | "cuo";
  onPick: (o: DecisionOutcome) => void;
  compact?: boolean;
}) {
  const canQuote = rec.merits === "decline" ? AUTHORITY_ORDER[userAuth] >= 2 : AUTHORITY_ORDER[userAuth] >= AUTHORITY_ORDER[rec.authority];
  const canDecline = AUTHORITY_ORDER[userAuth] >= AUTHORITY_ORDER[rec.authority];
  const size = compact ? "sm" : "md";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size={size}
        onClick={() => onPick("quote")}
        disabled={!canQuote}
        title={!canQuote ? `Quoting this file requires ${AUTHORITY_LABEL[rec.merits === "decline" ? "senior" : rec.authority]} authority — refer it instead` : undefined}
        className="!bg-emerald !text-white hover:!bg-emerald/90"
      >
        <CheckCircle2 size={14} /> Quote
      </Button>
      <Button
        size={size}
        onClick={() => onPick("decline")}
        disabled={!canDecline}
        title={!canDecline ? `Declining requires ${AUTHORITY_LABEL[rec.authority]} authority — refer it instead` : undefined}
        variant="outline"
        className="!border-red/30 !text-red hover:!bg-red-soft"
      >
        <XCircle size={14} /> Decline
      </Button>
      <Button size={size} variant="outline" onClick={() => onPick("refer")} className="!border-violet/30 !text-violet hover:!bg-violet-soft">
        <ArrowUpRight size={14} /> Refer
      </Button>
    </div>
  );
}

function DecisionPanel({
  submission,
  onPick,
  onOpenEmail,
  latestDecision,
}: {
  submission: Submission;
  onPick: (o: DecisionOutcome) => void;
  onOpenEmail: () => void;
  latestDecision: Decision | null;
}) {
  const { currentUser } = useApp();
  const s = submission;
  const rec = s.recommendation!;
  const userAuth = currentUser ? roleAuthority(currentUser.role) : null;
  const canDecideRole = !!userAuth && ["underwriter", "senior", "cuo"].includes(currentUser!.role);
  const rawOwner = s.assigneeId ? USER_BY_ID[s.assigneeId] : null;
  const owner = rawOwner && ["underwriter", "senior", "cuo"].includes(rawOwner.role) ? rawOwner : null;
  const awaitingMe = s.assigneeId === currentUser?.id;

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Scale size={14} className="text-forest" />
          <div className="text-[13px] font-semibold text-ink">Underwriter decision</div>
        </div>
        {latestDecision ? (
          <Chip tone={latestDecision.outcome === "quote" ? "emerald" : latestDecision.outcome === "refer" ? "violet" : "red"}>
            {latestDecision.outcome === "quote" ? "Quoted" : latestDecision.outcome === "refer" ? "Referred" : "Declined"}
          </Chip>
        ) : (
          <Chip tone="outline">Awaiting decision</Chip>
        )}
      </div>

      <div className="px-4 py-3.5">
        {latestDecision ? (
          <div className="space-y-3">
            <div className="text-[12.5px] leading-relaxed text-ink-2">
              <strong className="font-semibold text-ink">{latestDecision.decidedByName}</strong> {latestDecision.outcome === "refer" ? "referred this file" : latestDecision.outcome === "quote" ? "quoted this risk" : "declined this risk"}{" "}
              on {fmtDateTime(latestDecision.decidedAt)}.
              {latestDecision.outcome === "quote" && latestDecision.quotedPremium ? ` Quoted premium ${fmtMoney(latestDecision.quotedPremium)}.` : ""}
            </div>
            {latestDecision.outcome === "refer" ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-violet/20 bg-violet-soft/50 px-3 py-2 text-[12px] leading-snug text-violet">
                  With <strong>{owner ? `${owner.name}, ${owner.title}` : AUTHORITY_LABEL[latestDecision.referredToRole || "senior"]}</strong> for decision.
                </div>
                {canDecideRole && awaitingMe && userAuth ? (
                  <div>
                    <div className="mb-2 text-[12px] leading-snug text-ink-2">Record your decision as the referral underwriter:</div>
                    <DecisionButtons rec={rec} userAuth={userAuth} onPick={onPick} />
                  </div>
                ) : null}
              </div>
            ) : (
              <button
                onClick={onOpenEmail}
                className="focus-ring flex w-full items-center justify-between rounded-lg border border-line bg-paper/50 px-3 py-2 text-left text-[12px] hover:border-forest/30"
              >
                <span className="flex items-center gap-2 text-ink-2">
                  <Mail size={13} /> Broker email
                  {latestDecision.brokerEmail ? (
                    <Chip tone={latestDecision.brokerEmail.status === "sent" ? "emerald" : "amber"}>{latestDecision.brokerEmail.status === "sent" ? "Sent" : "Draft"}</Chip>
                  ) : (
                    <Chip tone="outline">Not drafted</Chip>
                  )}
                </span>
                <span className="text-[11px] font-medium text-forest">{latestDecision.brokerEmail?.status === "sent" ? "View" : "Open"}</span>
              </button>
            )}
          </div>
        ) : !canDecideRole ? (
          <div className="space-y-2.5">
            <div className="rounded-lg border border-line bg-paper/50 px-3 py-2.5 text-[12px] leading-relaxed text-ink-2">
              The decision is made by an underwriter. {owner ? (
                <>
                  With <strong className="text-ink">{owner.name}</strong>, {owner.title}.
                </>
              ) : (
                <>Awaiting the {AUTHORITY_LABEL[rec.authority]}{(s.status === "needs_info") ? " once the broker responds" : ""}.</>
              )}
            </div>
            <div className="text-[11.5px] leading-snug text-muted">
              Required authority: <strong className="text-ink-2">{AUTHORITY_LABEL[rec.merits === "decline" ? rec.authority : rec.authority]}</strong>. Your role prepares and records the file; you can still send the broker request.
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {!awaitingMe && s.status === "referred" ? (
              <div className="rounded-lg border border-line bg-paper/50 px-3 py-2 text-[12px] leading-snug text-ink-2">
                Referred to <strong className="text-ink">{owner?.name || "Senior Underwriting"}</strong>. Only the assignee can record the decision.
              </div>
            ) : (
              <>
                <div className="text-[12px] leading-relaxed text-ink-2">
                  You hold <strong className="text-ink">{AUTHORITY_LABEL[userAuth!]}</strong> authority. This file requires{" "}
                  <strong className={AUTHORITY_ORDER[userAuth!] >= AUTHORITY_ORDER[rec.authority] ? "text-emerald" : "text-amber"}>{AUTHORITY_LABEL[rec.authority]}</strong>.
                </div>
                <DecisionButtons rec={rec} userAuth={userAuth!} onPick={onPick} />
                {AUTHORITY_ORDER[userAuth!] < AUTHORITY_ORDER[rec.authority] ? (
                  <div className="text-[11px] leading-snug text-amber">
                    Above your authority to quote or decline — refer it to {AUTHORITY_LABEL[rec.authority]}, or record your referral with a note.
                  </div>
                ) : (
                  <div className="text-[11px] leading-snug text-muted">
                    Quote, decline or refer. Every decision records your name, authority and rationale — and whether it agrees with the first read.
                  </div>
                )}
                {rec.outcome === "request_info" ? (
                  <div className="rounded-lg border border-sky/20 bg-sky-soft/50 px-3 py-2 text-[11.5px] leading-snug text-sky">
                    Information gaps are highlighted. You can still record a decision if you have enough to proceed; it will show as a decision with open gaps.
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Follow-up card
// ────────────────────────────────────────────────────────────────────────────

function FollowupCard({ submission }: { submission: Submission }) {
  const { currentUser, sendFollowup, toast } = useApp();
  const s = submission;
  const f = s.followup!;
  const [subject, setSubject] = useState(f.subject);
  const [body, setBody] = useState(f.body);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const canSend = currentUser && ["assistant", "ops"].includes(currentUser.role);
  const sent = f.status === "sent";

  const send = async () => {
    setBusy(true);
    try {
      await sendFollowup(s.id, { subject, body });
      toast("success", "Information request sent", `${s.broker.contactName} at ${s.broker.agency} — logged to the record.`);
    } catch (e) {
      toast("error", "Could not send the request", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast("error", "Could not copy");
    }
  };

  return (
    <Card className="overflow-hidden border-sky/25">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-gradient-to-r from-sky-soft/60 to-surface px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Mail size={15} className="text-sky" />
          <div className="text-[13px] font-semibold text-ink">Broker follow-up</div>
          {sent ? <Chip tone="emerald">Sent</Chip> : <Chip tone="amber">Draft ready — not sent</Chip>}
        </div>
        <div className="text-[11px] text-muted">
          {sent ? `Sent ${fmtDateTime(f.sentAt)} by ${f.sentBy}` : `To ${s.broker.contactName} (${s.broker.agency}) · ${f.items.length} item(s)`}
        </div>
      </div>
      <div className="px-5 py-4">
        {sent ? (
          <>
            <div className="rounded-lg border border-line bg-paper/40 px-4 py-3">
              <div className="text-[12.5px] font-semibold text-ink">{f.subject}</div>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-ink-2">{f.body}</pre>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
              <CheckCircle2 size={13} className="text-emerald" /> Request logged. Waiting on the broker — re-run the first read when the documents arrive.
              <button onClick={copy} className="focus-ring ml-auto rounded font-medium text-forest hover:underline">
                {copied ? "Copied" : "Copy email"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-3">
              <div>
                <label className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Subject</label>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  disabled={!canSend}
                  className="focus-ring mt-1 w-full rounded-lg border border-line-2 bg-surface px-3 py-2 text-[13px] font-medium text-ink outline-none focus:border-forest disabled:bg-paper/50"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Email body</label>
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  disabled={!canSend}
                  rows={11}
                  className="focus-ring mt-1 w-full resize-y rounded-lg border border-line-2 bg-surface px-3.5 py-3 text-[12.5px] leading-relaxed text-ink outline-none focus:border-forest disabled:bg-paper/50"
                />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {canSend ? (
                <Button variant="primary" size="sm" onClick={send} disabled={busy || !subject.trim() || !body.trim()}>
                  <Send size={13} /> {busy ? "Sending…" : "Send request to broker"}
                </Button>
              ) : (
                <span className="text-[11.5px] text-muted">Maya Chen (Underwriting Assistant) reviews and sends broker requests.</span>
              )}
              <Button variant="ghost" size="sm" onClick={copy}>
                {copied ? "Copied" : "Copy email"}
              </Button>
              <span className="ml-auto text-[11px] text-muted">Demo stand-in for broker email — sending records it in the audit trail.</span>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Appetite check / facts / locations / losses / reconciliation / pricing
// ────────────────────────────────────────────────────────────────────────────

function AppetiteCheck({
  submission,
  evidenceForPaths,
  onOpenEvidence,
}: {
  submission: Submission;
  evidenceForPaths: (p?: string[]) => EvidenceRef[];
  onOpenEvidence: (e: EvidenceRef) => void;
}) {
  const s = submission;
  const results = s.risk?.rule_results || [];
  const triggered = results.filter((r) => r.triggered);
  const passed = results.filter((r) => !r.triggered);
  const ruleTitle = (id: string) => {
    const map: Record<string, string> = {};
    // derive titles from recommendation reasons where possible
    return map[id];
  };
  const titles: Record<string, { title: string; category: string }> = {
    D1: { title: "Out-of-appetite class", category: "decline" },
    D2: { title: "Severe GL loss history", category: "decline" },
    D3: { title: "Severe property loss history", category: "decline" },
    R1: { title: "TIV above Underwriter authority", category: "refer" },
    R2: { title: "Coastal wind exposure", category: "refer" },
    R3: { title: "Frame construction in a wind zone", category: "refer" },
    R4: { title: "GL loss frequency", category: "refer" },
    R5: { title: "Property loss frequency", category: "refer" },
    R6: { title: "Liquor exposure", category: "refer" },
    R7: { title: "New venture", category: "refer" },
    R8: { title: "Prior adverse action", category: "refer" },
    R9: { title: "Vacant or unoccupied property", category: "refer" },
    R10: { title: "Hospitality or high-occupancy assembly", category: "refer" },
    R11: { title: "Large or complex risk", category: "refer" },
    F1: { title: "Value concentration", category: "flag" },
    F2: { title: "Business interruption concentration", category: "flag" },
    F3: { title: "Aging construction", category: "flag" },
    F4: { title: "Open reserves", category: "flag" },
    F5: { title: "Low deductibles", category: "flag" },
  };
  const catTone = (c: string) => (c === "decline" ? "red" : c === "refer" ? "amber" : "neutral");
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Scale size={15} className="text-forest" />
          <div className="text-[13px] font-semibold text-ink">Appetite check — every rule evaluated</div>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <span className="font-medium text-ink-2">{results.length} rules</span> · <span className="text-amber">{triggered.length} triggered</span> · {passed.length} passed · Guide v{s.recommendation?.guideVersion}
        </div>
      </div>
      <div className="px-5 py-4">
        {triggered.length > 0 ? (
          <div className="space-y-2">
            {triggered.map((r) => {
              const meta = titles[r.ruleId] || { title: r.ruleId, category: "flag" };
              return (
                <div key={r.ruleId} className="flex items-start gap-3 rounded-lg border border-line bg-paper/40 px-3.5 py-2.5">
                  <span className="mt-0.5 rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted">{r.ruleId}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">{meta.title}</span>
                      <Chip tone={catTone(meta.category) as any}>{meta.category === "decline" ? "Decline rule" : meta.category === "refer" ? "Referral rule" : "Attention flag"}</Chip>
                    </div>
                    <div className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{r.finding}</div>
                  </div>
                  <EvidenceButton evidence={evidenceForPaths(r.evidencePaths)} onOpen={onOpenEvidence} />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-emerald/20 bg-emerald-soft/50 px-3.5 py-2.5 text-[12.5px] text-emerald">
            <CheckCircle2 size={15} /> No decline or referral rules triggered. All {passed.length} rules with triggers evaluated clean.
          </div>
        )}

        <details className="group mt-3">
          <summary className="focus-ring flex cursor-pointer list-none items-center gap-1.5 rounded text-[12px] font-medium text-muted hover:text-ink">
            <ChevronDown size={14} className="transition-transform group-open:rotate-180" /> Show {passed.length} passed rules and their findings
          </summary>
          <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
            {passed.map((r) => {
              const meta = titles[r.ruleId] || { title: r.ruleId, category: "flag" };
              return (
                <div key={r.ruleId} className="rounded-lg border border-line/80 bg-paper/30 px-3 py-2">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-2">
                    <Check size={12} className="text-emerald" />
                    <span className="font-mono text-[10px] text-muted">{r.ruleId}</span> {meta.title}
                  </div>
                  <div className="mt-0.5 pl-[18px] text-[11px] leading-snug text-muted">{truncate(r.finding, 160)}</div>
                </div>
              );
            })}
          </div>
        </details>
      </div>
    </Card>
  );
}

function KeyFacts({ submission, onOpenEvidence }: { submission: Submission; onOpenEvidence: (e: EvidenceRef) => void }) {
  const s = submission;
  const insuredFacts = s.facts.filter((f) => f.group === "insured" && f.path !== "insured.prior_actions");
  const requestFacts = s.facts.filter((f) => f.group === "request");
  const finFacts = s.facts.filter((f) => f.group === "financials" && (f.value !== null || f.evidence.length > 0));
  const renderGroup = (title: string, facts: typeof s.facts) => (
    <div>
      <SectionLabel>{title}</SectionLabel>
      <dl className="mt-2 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {facts.map((f) => (
          <div key={f.path} className={cn("min-w-0", f.path === "insured.operations_description" || f.path === "request.reason_for_change" ? "sm:col-span-2" : "")}>
            <dt className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted">
              {f.label}
              <EvidenceButton evidence={f.evidence} onOpen={onOpenEvidence} label="Source" />
            </dt>
            <dd className={cn("mt-0.5 break-words text-[12.8px] leading-relaxed", f.value === null || f.value === "" ? "text-muted italic" : "text-ink")}>{f.display && f.display !== "—" ? f.display : "Not provided"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  return (
    <Card className="px-5 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileCheck2 size={15} className="text-muted" />
          <div className="text-[13px] font-semibold text-ink">Information used — extracted facts</div>
        </div>
        <span className="text-[11px] text-muted">Every fact is cited to its source document</span>
      </div>
      <div className="mt-4 space-y-5">
        {renderGroup("Insured & operations", insuredFacts)}
        {renderGroup("Coverage requested", requestFacts)}
        {finFacts.length > 0 ? renderGroup("Financial summary", finFacts) : null}
      </div>
    </Card>
  );
}

function LocationsCard({ submission, onOpenEvidence }: { submission: Submission; onOpenEvidence: (e: EvidenceRef) => void }) {
  const s = submission;
  const ex = s.extracted!;
  const locs = ex.locations;
  const totals = ex.schedule_totals;
  const appLimit = ex.application.request.property_limit;
  const scheduleTotal = totals.total ?? 0;
  const conflict = !!appLimit && scheduleTotal > 0 && Math.abs(appLimit - scheduleTotal) / Math.max(appLimit, scheduleTotal) > 0.02;
  const agg = (key: "building_value" | "contents_value" | "bi_value") => locs.reduce((a, l) => a + (l[key] ?? 0), 0);
  const rowMissing = (v: number | null) => v === null || v === undefined;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <MapPin size={15} className="text-muted" />
          <div className="text-[13px] font-semibold text-ink">Locations &amp; values</div>
          <Chip tone="outline">{locs.length} location{locs.length === 1 ? "" : "s"}</Chip>
        </div>
        <span className="text-[11px] text-muted">Statement of values · schedule total {fmtMoney(scheduleTotal)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line bg-paper/60 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
              <th className="px-4 py-2">Location</th>
              <th className="px-3 py-2">Occupancy</th>
              <th className="px-3 py-2">Construction · built</th>
              <th className="px-3 py-2 text-right">Building</th>
              <th className="px-3 py-2 text-right">Contents</th>
              <th className="px-3 py-2 text-right">BI</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-4 py-2">Exposure</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/80">
            {locs.map((l, i) => {
              const total = (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0);
              return (
                <tr key={l.id} className="align-top hover:bg-paper/40">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-muted">
                      {l.id}
                      <EvidenceButton evidence={l.evidence} onOpen={onOpenEvidence} label="Row" />
                    </div>
                    <div className="mt-0.5 text-[12.5px] font-medium leading-snug text-ink">{l.address}</div>
                    <div className="text-[11.5px] text-muted">
                      {l.city}, {l.state} {l.zip || ""}
                    </div>
                  </td>
                  <td className="max-w-[190px] px-3 py-3 text-[12px] leading-snug text-ink-2">{l.occupancy}</td>
                  <td className="px-3 py-3 text-[12px] leading-snug text-ink-2">
                    {l.construction || <span className="text-muted">—</span>}
                    <div className="text-[11px] text-muted">{l.year_built ? `Built ${l.year_built}` : "Year not stated"}</div>
                  </td>
                  <td className="px-3 py-3 text-right text-[12px] tabular-nums text-ink">
                    {rowMissing(l.building_value) ? <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[10.5px] text-amber">Not provided</span> : fmtMoney(l.building_value)}
                  </td>
                  <td className="px-3 py-3 text-right text-[12px] tabular-nums text-ink">
                    {rowMissing(l.contents_value) ? <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[10.5px] text-amber">Not provided</span> : fmtMoney(l.contents_value)}
                  </td>
                  <td className="px-3 py-3 text-right text-[12px] tabular-nums text-ink">{rowMissing(l.bi_value) ? "—" : fmtMoney(l.bi_value)}</td>
                  <td className="px-3 py-3 text-right text-[12px] font-semibold tabular-nums text-ink">{fmtMoney(total)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      {l.wind_zone ? (
                        <Chip tone="sky">
                          <ShieldAlert size={10} /> Coastal wind zone
                        </Chip>
                      ) : null}
                      {/frame|wood/i.test(l.construction || "") ? <Chip tone="amber">Frame</Chip> : null}
                      {l.notes ? <span className="text-[10.5px] leading-snug text-muted">{truncate(l.notes, 70)}</span> : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-2 bg-paper/60 text-[12px] font-semibold text-ink">
              <td className="px-4 py-2.5" colSpan={3}>
                Schedule totals
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.building ?? agg("building_value"))}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.contents ?? agg("contents_value"))}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.bi ?? agg("bi_value"))}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(totals.total)}</td>
              <td className="px-4 py-2.5" />
            </tr>
          </tfoot>
        </table>
      </div>
      {appLimit ? (
        <div className={cn("flex items-start gap-2 border-t border-line px-5 py-3 text-[11.5px] leading-snug", conflict ? "bg-amber-soft/60 text-amber-900" : "bg-paper/40 text-muted")}>
          {conflict ? <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber" /> : <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald" />}
          {conflict ? (
            <span>
              <strong>Total insured value differs:</strong> the application states {fmtMoney(appLimit)} while the schedule totals {fmtMoney(scheduleTotal)} (difference{" "}
              {fmtMoney(Math.abs(appLimit - scheduleTotal))}). See Reconciliation below — this affects authority and rating.
            </span>
          ) : (
            <span>Reconciled: application stated TIV ({fmtMoney(appLimit)}) agrees with the statement of values ({fmtMoney(scheduleTotal)}).</span>
          )}
        </div>
      ) : null}
    </Card>
  );
}

function LossHistoryCard({ submission, onOpenEvidence }: { submission: Submission; onOpenEvidence: (e: EvidenceRef) => void }) {
  const s = submission;
  const stats = useMemo(() => computeLossStats(s.extracted?.loss_runs ?? null, s.receivedAt), [s.extracted?.loss_runs, s.receivedAt]);
  const lr = s.extracted?.loss_runs;
  const lossDoc = s.documents.find((d) => d.docType === "loss_runs");
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <TrendingDown size={15} className="text-muted" />
          <div className="text-[13px] font-semibold text-ink">Loss history</div>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted">
          {lr?.carrier ? <span>{lr.carrier}</span> : null}
          {lr?.as_of ? <span>· valued {lr.as_of}</span> : null}
          {lossDoc ? <EvidenceButton evidence={[{ docId: lossDoc.id, quote: lr?.as_of ? `Valuation date: ${lr.as_of}` : lossDoc.title }]} onOpen={onOpenEvidence} label="Loss run" /> : null}
        </div>
      </div>

      {!lr ? (
        <div className="flex items-start gap-2.5 px-5 py-4 text-[12.5px] leading-relaxed text-amber-900">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber" />
          No loss runs were included in the package. Claim frequency and loss ratios cannot be verified — the first read cannot be completed without them.
        </div>
      ) : (
        <div className="px-5 py-4">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <LossTile label="GL claims · 36 months" value={String(stats.glCount36m)} detail={fmtMoney(stats.glTotal36m)} warn={stats.glCount36m >= 2} />
            <LossTile label="Property claims > $25k · 60 mo" value={String(stats.propertyCount60mOver25k)} detail={fmtMoney(stats.propertyTotal60mOver25k)} warn={stats.propertyCount60mOver25k >= 2} />
            <LossTile label="Largest GL claim" value={fmtMoney(stats.glLargest, { compact: true })} detail={stats.glLargest > 100000 ? "Above $100k" : "Below $100k"} warn={stats.glLargest > 100000} />
            <LossTile label="Open reserves" value={fmtMoney(stats.openReserves, { compact: true })} detail={stats.openReserves > 0 ? "Open claims in history" : "None open"} warn={stats.openReserves > 0} />
          </div>

          {stats.totalClaims === 0 ? (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald/20 bg-emerald-soft/50 px-3.5 py-2.5 text-[12.5px] text-emerald">
              <CheckCircle2 size={15} /> No losses reported in the five-year loss run{lr.as_of ? ` (valued ${lr.as_of})` : ""}.
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-paper/60 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <th className="px-3 py-2">Date of loss</th>
                    <th className="px-3 py-2">Line</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Paid</th>
                    <th className="px-3 py-2 text-right">Reserved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/80">
                  {lr.claims.map((c, i) => (
                    <tr key={i} className="hover:bg-paper/40">
                      <td className="whitespace-nowrap px-3 py-2 text-[12px] tabular-nums text-ink-2">{c.date || "—"}</td>
                      <td className="px-3 py-2">
                        <Chip tone={c.line === "GL" ? "sky" : c.line === "Property" ? "amber" : "neutral"}>{c.line}</Chip>
                      </td>
                      <td className="px-3 py-2 text-[12px] leading-snug text-ink">{c.description}</td>
                      <td className="px-3 py-2 text-[11.5px] text-muted">{c.status || "—"}</td>
                      <td className="px-3 py-2 text-right text-[12px] tabular-nums text-ink">{fmtMoney(c.paid)}</td>
                      <td className="px-3 py-2 text-right text-[12px] tabular-nums text-ink">{fmtMoney(c.reserved)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function LossTile({ label, value, detail, warn }: { label: string; value: string; detail: string; warn?: boolean }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2.5", warn ? "border-amber/30 bg-amber-soft/50" : "border-line bg-paper/40")}>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</div>
      <div className={cn("mt-1 font-serif text-[22px] leading-none tabular-nums", warn ? "text-amber-900" : "text-ink")}>{value}</div>
      <div className="mt-1 text-[11px] text-muted">{detail}</div>
    </div>
  );
}

function ReconcileCard({ submission, onOpenEvidence }: { submission: Submission; onOpenEvidence: (e: EvidenceRef) => void }) {
  const s = submission;
  const rec = s.reconcile!;
  const pass = rec.checks.filter((c) => c.status === "pass").length;
  const warn = rec.checks.filter((c) => c.status === "warn").length;
  const fail = rec.checks.filter((c) => c.status === "fail").length;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <FileText size={15} className="text-muted" />
          <div className="text-[13px] font-semibold text-ink">Reconciliation — conflicts &amp; missing information</div>
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <Chip tone="emerald">{pass} checks passed</Chip>
          {warn > 0 ? <Chip tone="amber">{warn} warning{warn === 1 ? "" : "s"}</Chip> : null}
          {fail > 0 ? <Chip tone="red">{fail} failed</Chip> : null}
        </div>
      </div>
      <div className="px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="text-[11px] font-medium text-muted">Data quality</div>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
            <div className={cn("h-full rounded-full", rec.dataQuality >= 85 ? "bg-emerald" : rec.dataQuality >= 65 ? "bg-amber" : "bg-red")} style={{ width: `${rec.dataQuality}%` }} />
          </div>
          <div className="w-9 text-right text-[12px] font-semibold tabular-nums text-ink">{rec.dataQuality}%</div>
        </div>
        {rec.notes ? <p className="mt-2.5 text-[12.5px] leading-relaxed text-ink-2">{rec.notes}</p> : null}

        {rec.conflicts.length === 0 && rec.gaps.length === 0 ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald/20 bg-emerald-soft/50 px-3.5 py-2.5 text-[12.5px] text-emerald">
            <CheckCircle2 size={15} /> No conflicts or missing information. The package is complete and internally consistent.
          </div>
        ) : null}

        {rec.conflicts.length > 0 ? (
          <div className="mt-4 space-y-3">
            {rec.conflicts.map((c) => (
              <div key={c.id} className="rounded-xl border border-amber/30 bg-amber-soft/30 px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={c.severity === "high" ? "red" : "amber"}>
                    <AlertTriangle size={10} /> {c.severity === "high" ? "High" : c.severity === "medium" ? "Medium" : "Low"} conflict
                  </Chip>
                  <div className="text-[13px] font-semibold text-ink">{c.title}</div>
                </div>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">{c.detail}</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {c.sides.map((side, i) => (
                    <div key={i} className="rounded-lg border border-line bg-surface px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{side.source}</div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold tabular-nums text-ink">{side.value}</span>
                        <EvidenceButton evidence={side.evidence} onOpen={onOpenEvidence} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-2.5 flex items-start gap-2 text-[12px] leading-relaxed text-ink-2">
                  <Info size={13} className="mt-0.5 shrink-0 text-amber" />
                  <span>
                    <strong className="font-semibold text-ink">Resolution:</strong> {c.resolution}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {rec.gaps.length > 0 ? (
          <div className="mt-4 space-y-2">
            <SectionLabel>Information gaps</SectionLabel>
            {rec.gaps.map((g) => (
              <div key={g.id} className="flex items-start gap-3 rounded-lg border border-line bg-paper/40 px-3.5 py-2.5">
                <Chip tone={g.blocking ? "red" : "amber"}>{g.blocking ? "Blocking" : g.severity === "high" ? "High" : "Request"}</Chip>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-semibold text-ink">{g.title}</div>
                  <div className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{g.detail}</div>
                  <div className="mt-1 text-[11.5px] leading-snug text-muted">
                    <span className="font-medium text-ink-2">Request:</span> {g.whatToRequest}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <details className="group mt-3">
          <summary className="focus-ring flex cursor-pointer list-none items-center gap-1.5 rounded text-[12px] font-medium text-muted hover:text-ink">
            <ChevronDown size={14} className="transition-transform group-open:rotate-180" /> Show all {rec.checks.length} deterministic checks
          </summary>
          <div className="mt-2 space-y-1">
            {rec.checks.map((c) => (
              <div key={c.id} className="flex items-start gap-2 rounded-md px-2 py-1.5 text-[11.5px] leading-snug hover:bg-paper/60">
                {c.status === "pass" ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald" /> : c.status === "warn" ? <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber" /> : <XCircle size={13} className="mt-0.5 shrink-0 text-red" />}
                <span className="font-medium text-ink-2">{c.label}:</span>
                <span className="text-muted">{c.detail}</span>
              </div>
            ))}
          </div>
        </details>
      </div>
    </Card>
  );
}

function PricingCard({ submission }: { submission: Submission }) {
  const rec = submission.recommendation!;
  const p = rec.premium;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Banknote size={15} className="text-muted" />
          <div className="text-[13px] font-semibold text-ink">Indicative pricing</div>
        </div>
        <Chip tone="outline">
          <Percent size={10} /> Indicative only — not a quote
        </Chip>
      </div>
      <div className="px-5 py-4">
        <div className="space-y-2">
          {p.lines.map((l, i) => (
            <div key={i} className="flex items-start justify-between gap-4 border-b border-line/70 pb-2">
              <div>
                <div className="text-[12.5px] font-medium text-ink">{l.label}</div>
                <div className="text-[11.5px] leading-snug text-muted">{l.basis}</div>
              </div>
              <div className="shrink-0 text-[13px] font-semibold tabular-nums text-ink">{fmtMoney(l.amount)}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Indicative annual premium</div>
            <div className="mt-1 font-serif text-[28px] leading-none text-ink tabular-nums">{fmtMoney(p.total)}</div>
          </div>
          <div className="text-right text-[12px] text-muted">
            Range {fmtMoney(p.low)} – {fmtMoney(p.high)}
            <div className="text-[11px]">±15% around class rate guide</div>
          </div>
        </div>
        {p.notes.length > 0 ? (
          <ul className="mt-3 space-y-1 border-t border-line pt-3">
            {p.notes.map((n, i) => (
              <li key={i} className="flex items-start gap-1.5 text-[11px] leading-snug text-muted">
                <Info size={11} className="mt-0.5 shrink-0" /> {n}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}

function AgentRunsCard({ submission }: { submission: Submission }) {
  const s = submission;
  const [open, setOpen] = useState(false);
  const totalMs = s.agentRuns.reduce((a, r) => a + r.durationMs, 0);
  const totalIn = s.agentRuns.reduce((a, r) => a + r.tokensIn, 0);
  const totalOut = s.agentRuns.reduce((a, r) => a + r.tokensOut, 0);
  return (
    <Card className="overflow-hidden">
      <button onClick={() => setOpen((v) => !v)} className="focus-ring flex w-full items-center justify-between px-5 py-3.5 text-left hover:bg-paper/40">
        <div className="flex items-center gap-2">
          <Sparkles size={15} className="text-copper" />
          <div>
            <div className="text-[13px] font-semibold text-ink">How this file was prepared</div>
            <div className="text-[11.5px] text-muted">
              {s.agentRuns.length} agent steps · {(totalMs / 1000).toFixed(1)}s total · {totalIn.toLocaleString()} in / {totalOut.toLocaleString()} out tokens · models logged per step
            </div>
          </div>
        </div>
        <ChevronDown size={16} className={cn("text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="divide-y divide-line border-t border-line">
          {s.agentRuns.map((r) => (
            <div key={r.id} className="flex items-start gap-3 px-5 py-3">
              <div className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", r.status === "done" ? "bg-emerald" : "bg-red")} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] font-semibold text-ink">{r.name}</span>
                  <span className="font-mono text-[10px] text-muted">{r.model}</span>
                  <span className="text-[10.5px] text-muted">{(r.durationMs / 1000).toFixed(1)}s</span>
                </div>
                <div className="mt-0.5 text-[11.5px] leading-snug text-ink-2">{r.summary}</div>
                <div className="mt-0.5 text-[10.5px] text-muted">{r.role}</div>
              </div>
              <div className="shrink-0 text-right text-[10.5px] text-muted tabular-nums">
                {r.tokensIn + r.tokensOut > 0 ? `${(r.tokensIn + r.tokensOut).toLocaleString()} tok` : "no call"}
                <div>{fmtDateTime(r.startedAt).split(" · ")[1]}</div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function ActivityCard({ submission, onOpenEvidence }: { submission: Submission; onOpenEvidence: (e: EvidenceRef) => void }) {
  const s = submission;
  const events = [...s.events].reverse().slice(0, 6);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <ScrollText size={14} className="text-muted" />
          <div className="text-[13px] font-semibold text-ink">Activity</div>
        </div>
        <Link href={`/submissions/${s.id}/record`} className="focus-ring text-[11.5px] font-medium text-forest hover:underline">
          Full record →
        </Link>
      </div>
      <div className="px-4 py-3">
        <ol className="relative space-y-3 border-l border-line pl-4">
          {events.map((e) => (
            <li key={e.id} className="relative">
              <span className={cn("absolute -left-[21px] top-1 h-2 w-2 rounded-full border-2 border-surface", e.actor.kind === "human" ? "bg-forest" : e.actor.kind === "agent" ? "bg-copper" : "bg-line-2")} />
              <div className="text-[11.5px] leading-snug text-ink-2">
                <span className="font-medium text-ink">{e.actor.name}</span> — {e.summary}
              </div>
              <div className="mt-0.5 text-[10.5px] text-muted">{fmtDateTime(e.at)}</div>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

