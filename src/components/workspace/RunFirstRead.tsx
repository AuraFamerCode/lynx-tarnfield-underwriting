"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  FileText,
  Loader2,
  Mail,
  Play,
  ShieldCheck,
  Sparkles,
  Timer,
} from "lucide-react";
import { useApp } from "@/lib/store";
import { fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import type { AgentRun, PipelineEvent, Submission } from "@/lib/types";
import { Button, Card, Chip, SectionLabel, cn } from "../ui";
import { DocViewer, docTypeIcon } from "./DocViewer";

const STAGES = [
  { key: "index", name: "Intake Index", agents: ["index"], desc: "Reads the broker email, classifies every document and checks the package." },
  { key: "extract", name: "Document Extraction", agents: ["extract_application", "extract_schedule", "extract_losses"], desc: "Pulls insured, coverage, locations and loss history with exact source citations (three extractors in parallel)." },
  { key: "reconcile", name: "Reconciliation", agents: ["reconcile"], desc: "Recomputes schedule totals, cross-checks documents and identifies conflicts or missing information." },
  { key: "risk", name: "Appetite & Risk Review", agents: ["risk"], desc: "Applies Appetite Guide v3.2 rule by rule and writes the underwriter brief. It makes no decision." },
  { key: "draft", name: "Broker Follow-up Draft", agents: ["draft"], desc: "If anything is missing or conflicting, drafts the broker request for the assistant to review." },
];

type StageState = { status: "idle" | "running" | "done" | "error" | "skipped"; summary?: string; runs?: AgentRun[] };

export function RunFirstRead({ submission }: { submission: Submission }) {
  const { addSubmission, toast } = useApp();
  const [stageStates, setStageStates] = useState<Record<string, StageState>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(submission.documents[0]?.id || null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const doc = submission.documents.find((d) => d.id === selectedDocId) || submission.documents[0];

  React.useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  const run = async () => {
    setRunning(true);
    setError(null);
    setStageStates({});
    setElapsed(0);
    setStartedAt(Date.now());
    try {
      const res = await fetch("/api/agents/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: submission.id,
          ref: submission.ref,
          receivedAt: submission.receivedAt,
          email: {
            fromName: submission.email.fromName,
            fromEmail: submission.email.fromEmail,
            to: submission.email.to,
            subject: submission.email.subject,
            body: submission.email.body,
          },
          broker: submission.broker,
          documents: submission.documents,
        }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({ error: "The agent run could not start." }));
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line) continue;
          const event = JSON.parse(line) as PipelineEvent;
          if (event.type === "stage") {
            if (event.status === "start") {
              setStageStates((prev) => {
                const next = { ...prev };
                for (const st of STAGES) {
                  if (st.agents.includes(event.stage as any) || st.key === event.stage) next[st.key] = { ...(next[st.key] || {}), status: "running" };
                }
                return next;
              });
            } else if (event.status === "done" && event.run) {
              const runAgent = event.run.agent;
              setStageStates((prev) => {
                const next = { ...prev };
                for (const st of STAGES) {
                  if (st.agents.includes(runAgent)) {
                    const existing = next[st.key]?.runs || [];
                    next[st.key] = { status: "done", runs: [...existing, event.run!], summary: st.name };
                  }
                }
                return next;
              });
            } else if (event.status === "error") {
              setStageStates((prev) => ({ ...prev, [event.stage]: { status: "error", summary: event.message } }));
            }
          } else if (event.type === "done") {
            finished = true;
            addSubmission(event.submission);
            const rec = event.submission.recommendation;
            toast("success", "First read prepared", rec ? `${rec.headline}. Ready for an underwriter.` : "The file is ready for an underwriter.");
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }
      if (!finished) throw new Error("The agent run ended before the first read was completed.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      toast("error", "The first read could not be completed", msg);
      setRunning(false);
    }
  };

  const completedStages = useMemo(() => STAGES.filter((s) => stageStates[s.key]?.status === "done").length, [stageStates]);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      {/* Left: what arrived */}
      <div className="min-w-0 space-y-5">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Mail size={15} className="text-muted" />
              <div className="text-[13px] font-semibold text-ink">Broker email</div>
            </div>
            <div className="text-[11.5px] text-muted">{timeAgo(submission.receivedAt)} · {fmtDateTime(submission.receivedAt)}</div>
          </div>
          <div className="px-5 py-4">
            <div className="grid gap-1.5 text-[12.5px] sm:grid-cols-2">
              <div>
                <span className="text-muted">From: </span>
                <span className="font-medium text-ink">
                  {submission.broker.contactName} &lt;{submission.broker.email}&gt;
                </span>
              </div>
              <div>
                <span className="text-muted">Agency: </span>
                <span className="font-medium text-ink">{submission.broker.agency}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-muted">To: </span>
                <span className="text-ink-2">{submission.email.to}</span>
              </div>
            </div>
            <div className="mt-3 border-t border-line pt-3">
              <div className="text-[13.5px] font-semibold text-ink">{submission.email.subject}</div>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-ink-2">{submission.email.body}</pre>
            </div>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <div className="flex items-center gap-2">
              <FileText size={15} className="text-muted" />
              <div className="text-[13px] font-semibold text-ink">Documents received</div>
            </div>
            <Chip tone="outline">{submission.documents.length} files parsed</Chip>
          </div>
          <div className="divide-y divide-line">
            {submission.documents.map((d) => (
              <button
                key={d.id}
                onClick={() => setSelectedDocId(d.id)}
                className={cn("flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-paper/60", doc?.id === d.id && "bg-forest-soft/40")}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-paper text-ink-2">{docTypeIcon(d.docType)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-ink">{d.title}</div>
                  <div className="truncate text-[11.5px] text-muted">
                    {d.filename}
                    {d.pageCount ? ` · ${d.pageCount} page${d.pageCount > 1 ? "s" : ""}` : ""}
                    {d.sha256 ? ` · sha256 ${d.sha256.slice(0, 8)}…` : ""}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-forest">View</span>
              </button>
            ))}
          </div>
        </Card>

        <DocViewer documents={submission.documents} selectedDocId={selectedDocId} onSelectDoc={setSelectedDocId} highlight={null} onClearHighlight={() => {}} />
      </div>

      {/* Right: the first read */}
      <aside className="min-w-0">
        <Card className="overflow-hidden border-forest/25">
          <div className="border-b border-line bg-gradient-to-br from-forest-soft/80 to-surface px-5 py-4">
            <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-forest">
              <Sparkles size={13} /> First read not yet run
            </div>
            <h2 className="mt-1.5 font-serif text-[24px] leading-tight text-ink">Prepare this submission for an underwriter</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">
              Five agents will read the package, extract the facts with citations, check them against each other and apply Appetite Guide v3.2. No decision is made here —
              the file is prepared so a person can decide.
            </p>
          </div>

          <div className="divide-y divide-line">
            {STAGES.map((st, i) => {
              const state = stageStates[st.key] || { status: "idle" as const };
              return (
                <div key={st.key} className="flex gap-3 px-5 py-3.5">
                  <div className="mt-0.5 shrink-0">
                    {state.status === "running" ? (
                      <Loader2 size={17} className="animate-spin-slow text-forest" />
                    ) : state.status === "done" ? (
                      <CheckCircle2 size={17} className="text-emerald" />
                    ) : state.status === "error" ? (
                      <AlertCircle size={17} className="text-red" />
                    ) : (
                      <Circle size={17} className="text-line-2" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className={cn("text-[13px] font-semibold", state.status === "idle" ? "text-muted" : "text-ink")}>
                        <span className="mr-1.5 font-mono text-[10.5px] text-muted">{String(i + 1).padStart(2, "0")}</span>
                        {st.name}
                      </div>
                      {state.runs && st.key === "extract" ? (
                        <span className="text-[10.5px] text-muted">{state.runs.length}/3 extractors</span>
                      ) : state.runs?.[0] ? (
                        <span className="text-[10.5px] text-muted">{(state.runs[0].durationMs / 1000).toFixed(1)}s</span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{st.desc}</div>
                    {state.runs && state.runs.length > 0 ? (
                      <div className="mt-1.5 space-y-0.5">
                        {state.runs.map((r) => (
                          <div key={r.id} className="text-[11px] leading-snug text-emerald">
                            {r.name}: {r.summary}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {state.status === "error" ? <div className="mt-1 text-[11px] text-red">{state.summary}</div> : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-line bg-paper/50 px-5 py-4">
            {error ? (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-red/20 bg-red-soft px-3 py-2 text-[12px] leading-snug text-red">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium">The agents could not finish.</div>
                  <div className="mt-0.5 text-red/80">{error}</div>
                </div>
              </div>
            ) : null}
            <Button onClick={run} disabled={running} variant="primary" size="lg" className="w-full">
              {running ? (
                <>
                  <Loader2 size={16} className="animate-spin-slow" /> Reading the package… {elapsed}s
                </>
              ) : (
                <>
                  <Play size={15} /> {error ? "Retry the first read" : "Run the agents"}
                </>
              )}
            </Button>
            <div className="mt-2.5 flex items-start gap-1.5 text-[11px] leading-snug text-muted">
              <ShieldCheck size={12} className="mt-0.5 shrink-0" />
              Every agent step, model call and token count is written to the hash-chained decision record. The recommendation never binds the underwriter.
            </div>
            {running ? (
              <div className="mt-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-forest transition-all duration-700" style={{ width: `${Math.max(8, (completedStages / STAGES.length) * 100)}%` }} />
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <Timer size={11} /> Live agent run · {completedStages} of {STAGES.length} stages complete
                </div>
              </div>
            ) : null}
          </div>
        </Card>

        <div className="mt-4 rounded-xl border border-line bg-surface/60 px-4 py-3 text-[11.5px] leading-relaxed text-muted">
          <span className="font-semibold text-ink-2">What happens next:</span> if the package is complete and in appetite, the file moves to an underwriter&rsquo;s queue. If something is
          missing or conflicts, the follow-up agent drafts the broker request for an assistant to review and send.
        </div>
      </aside>
    </div>
  );
}
