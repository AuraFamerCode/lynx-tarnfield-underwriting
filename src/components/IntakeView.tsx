"use client";

import React, { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Circle,
  FilePlus2,
  FileText,
  Loader2,
  Play,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import samplePackages from "@/data/sample-packages.json";
import { useApp } from "@/lib/store";
import type { AgentRun, PipelineEvent, Submission } from "@/lib/types";
import { Button, Card, Chip, SectionLabel, cn } from "./ui";

const STAGES = [
  { key: "index", name: "Intake Index", agents: ["index"], desc: "Reads the broker email and classifies the package." },
  { key: "extract", name: "Document Extraction", agents: ["extract_application", "extract_schedule", "extract_losses"], desc: "Extracts facts, locations and loss history with source citations." },
  { key: "reconcile", name: "Reconciliation", agents: ["reconcile"], desc: "Cross-checks totals and finds conflicts or gaps." },
  { key: "risk", name: "Appetite & Risk Review", agents: ["risk"], desc: "Applies Appetite Guide v3.2 rule by rule." },
  { key: "draft", name: "Broker Follow-up Draft", agents: ["draft"], desc: "Drafts any missing-information request." },
];

const SAMPLE_LABELS: Record<string, string> = {
  "TS-26-0150": "Brightwater Dental Group — fresh intake",
  "TS-26-0144": "Bayside Terrace Apartments — coastal wind",
  "TS-26-0148": "Brookfield Event Center — liquor & assembly",
  "TS-26-0149": "Copperline Brewing — out-of-appetite class",
  "TS-26-0143": "Sierra Pacific Roofing — decline class",
  "TS-26-0145": "Cedar & Stone Cabinetry — missing loss runs",
  "TS-26-0141": "Harbor Point Retail — clean retail",
};

type StageState = { status: "idle" | "running" | "done" | "error"; runs?: AgentRun[]; summary?: string };

export function IntakeView() {
  const { submissions, currentUser, hydrated, addSubmission, toast } = useApp();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const nextRef = useMemo(() => {
    const nums = submissions
      .map((s) => /TS-\d+-(\d+)/.exec(s.ref)?.[1])
      .filter(Boolean)
      .map((n) => Number(n));
    const max = nums.length ? Math.max(...nums) : 150;
    return `TS-26-${String(max + 1).padStart(4, "0")}`;
  }, [submissions]);

  const [ref, setRef] = useState(nextRef);
  const [broker, setBroker] = useState({ agency: "", contactName: "", email: "", phone: "" });
  const [email, setEmail] = useState({ fromName: "", fromEmail: "", subject: "", body: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [stageStates, setStageStates] = useState<Record<string, StageState>>({});
  const [error, setError] = useState<string | null>(null);
  const [sampleLoading, setSampleLoading] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  React.useEffect(() => {
    setRef(nextRef);
  }, [nextRef]);

  React.useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  if (!hydrated) return null;
  if (currentUser && !["assistant", "ops", "underwriter", "senior", "cuo"].includes(currentUser.role)) {
    return (
      <div className="mx-auto max-w-xl">
        <Card className="px-6 py-8 text-center">
          <div className="font-serif text-xl text-ink">Read-only persona</div>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            {currentUser.name} has read-only access. Switch to Maya Chen (Underwriting Assistant) or an underwriter to start a new submission.
          </p>
          <Link href="/?switch=1" className="mt-4 inline-block">
            <Button variant="outline">Switch persona</Button>
          </Link>
        </Card>
      </div>
    );
  }

  const addFiles = (list: FileList | File[]) => {
    const incoming = Array.from(list).filter((f) => f.size > 0);
    if (!incoming.length) return;
    setFiles((prev) => {
      const names = new Set(prev.map((f) => `${f.name}|${f.size}`));
      return [...prev, ...incoming.filter((f) => !names.has(`${f.name}|${f.size}`))];
    });
    setError(null);
  };

  const removeFile = (idx: number) => setFiles((prev) => prev.filter((_, i) => i !== idx));

  const loadSample = async (pkg: any) => {
    setSampleLoading(pkg.ref);
    setError(null);
    try {
      const loaded: File[] = [];
      for (const d of pkg.documents) {
        const res = await fetch(d.path);
        if (!res.ok) throw new Error(`Could not load ${d.filename}`);
        const blob = await res.blob();
        loaded.push(new File([blob], d.filename, { type: d.mime }));
      }
      setFiles(loaded);
      setBroker(pkg.broker);
      setEmail({
        fromName: pkg.email.fromName,
        fromEmail: pkg.email.fromEmail,
        subject: pkg.email.subject,
        body: pkg.email.body,
      });
      toast("info", "Sample package loaded", `${pkg.ref} · ${loaded.length} documents attached. Review and run the agents.`);
    } catch (e) {
      toast("error", "Could not load the sample package", e instanceof Error ? e.message : String(e));
    } finally {
      setSampleLoading(null);
    }
  };

  const canSubmit = files.length > 0 && broker.agency.trim() && broker.contactName.trim() && email.subject.trim() && email.body.trim() && !running;

  const run = async () => {
    if (!canSubmit) return;
    setRunning(true);
    setError(null);
    setStageStates({});
    setElapsed(0);
    try {
      const form = new FormData();
      const receivedAt = new Date().toISOString();
      const meta = {
        ref,
        receivedAt,
        email: { ...email, fromName: email.fromName || broker.contactName, fromEmail: email.fromEmail || broker.email, to: "submissions@tarnfield.example" },
        broker,
      };
      form.append("meta", JSON.stringify(meta));
      for (const f of files) form.append("files", f, f.name);

      const res = await fetch("/api/agents/run", { method: "POST", body: form });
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
            const submission = event.submission as Submission;
            addSubmission(submission);
            toast("success", "First read prepared", `${submission.insuredName} is ready — ${submission.recommendation?.headline || "prepared for an underwriter"}.`);
            router.push(`/submissions/${submission.id}`);
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }
      if (!finished) throw new Error("The agent run ended before the first read was completed.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setRunning(false);
      toast("error", "The agents could not finish", msg);
    }
  };

  const completedStages = STAGES.filter((s) => stageStates[s.key]?.status === "done").length;

  return (
    <div className="animate-fade-up">
      <div className="border-b border-line pb-5">
        <Link href="/queue" className="focus-ring inline-flex items-center gap-1 rounded text-[12px] text-muted hover:text-ink">
          <ArrowLeft size={13} /> Queue
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">Broker intake</div>
            <h1 className="mt-2 font-serif text-[32px] leading-none tracking-[-0.01em] text-ink">New submission</h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
              Paste the broker&rsquo;s email and attach the package. The agents will run the first read, cite every fact to its source document, and prepare the file for an
              underwriter — nothing is decided here.
            </p>
          </div>
          <Chip tone="outline" className="font-mono">
            Ref {ref}
          </Chip>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Form */}
        <div className="min-w-0 space-y-5">
          <Card className="px-5 py-5">
            <SectionLabel>1 · Broker</SectionLabel>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <FieldInput label="Agency *" value={broker.agency} onChange={(v) => setBroker({ ...broker, agency: v })} placeholder="Meridian Risk Partners" />
              <FieldInput label="Broker contact *" value={broker.contactName} onChange={(v) => setBroker({ ...broker, contactName: v })} placeholder="Alicia Grant" />
              <FieldInput label="Email" value={broker.email} onChange={(v) => setBroker({ ...broker, email: v })} placeholder="agrant@agency.example" />
              <FieldInput label="Phone" value={broker.phone} onChange={(v) => setBroker({ ...broker, phone: v })} placeholder="(214) 555-0142" />
            </div>
          </Card>

          <Card className="px-5 py-5">
            <SectionLabel>2 · Broker email</SectionLabel>
            <div className="mt-3 grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldInput label="From name" value={email.fromName} onChange={(v) => setEmail({ ...email, fromName: v })} placeholder={broker.contactName || "Alicia Grant"} />
                <FieldInput label="From email" value={email.fromEmail} onChange={(v) => setEmail({ ...email, fromEmail: v })} placeholder={broker.email || "agrant@agency.example"} />
              </div>
              <FieldInput label="Subject *" value={email.subject} onChange={(v) => setEmail({ ...email, subject: v })} placeholder="New business submission — Insured name — Property & GL — eff. 02/01/2027" />
              <div>
                <label className="text-[11px] font-semibold text-ink">Message body *</label>
                <textarea
                  value={email.body}
                  onChange={(e) => setEmail({ ...email, body: e.target.value })}
                  rows={5}
                  placeholder="Paste the broker's covering note here — deadlines, context, what is attached or still to follow."
                  className="focus-ring mt-1 w-full resize-y rounded-lg border border-line-2 bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-muted/60 focus:border-forest"
                />
              </div>
            </div>
          </Card>

          <Card className="px-5 py-5">
            <div className="flex items-center justify-between">
              <SectionLabel>3 · Documents</SectionLabel>
              <span className="text-[11px] text-muted">PDF, XLSX, CSV, TXT · {files.length} attached</span>
            </div>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
              }}
              className={cn("mt-3 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-7 text-center transition-colors", dragging ? "border-forest bg-forest-soft/50" : "border-line-2 bg-paper/40")}
            >
              <Upload size={20} className="text-muted" />
              <div className="mt-2 text-[13px] font-medium text-ink">Drop the submission package here</div>
              <div className="mt-0.5 text-[11.5px] text-muted">Application, statement of values, loss runs, financials, covering note</div>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => fileInputRef.current?.click()} type="button">
                <FilePlus2 size={13} /> Choose files
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.xlsx,.xls,.csv,.txt,.eml"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
            {files.length > 0 ? (
              <div className="mt-3 space-y-1.5">
                {files.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="flex items-center gap-2.5 rounded-lg border border-line bg-paper/40 px-3 py-2">
                    <FileText size={14} className="shrink-0 text-muted" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-ink">{f.name}</div>
                      <div className="text-[10.5px] text-muted">{(f.size / 1024).toFixed(0)} KB</div>
                    </div>
                    <button onClick={() => removeFile(i)} disabled={running} className="focus-ring rounded p-1 text-muted hover:bg-paper-2 hover:text-ink" aria-label="Remove file">
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </Card>

          {error ? (
            <div className="flex items-start gap-2 rounded-xl border border-red/20 bg-red-soft px-4 py-3 text-[12.5px] leading-relaxed text-red">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <div>
                <div className="font-medium">The agents could not finish.</div>
                <div className="mt-0.5 text-red/80">{error}</div>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg" onClick={run} disabled={!canSubmit}>
              {running ? (
                <>
                  <Loader2 size={16} className="animate-spin-slow" /> Running the first read… {elapsed}s
                </>
              ) : (
                <>
                  <Play size={15} /> Run the agents
                </>
              )}
            </Button>
            <span className="text-[11.5px] text-muted">Nothing is sent to the broker and no decision is made until a person reviews the file.</span>
          </div>
        </div>

        {/* Side */}
        <aside className="min-w-0 space-y-4">
          <Card className="overflow-hidden border-forest/25">
            <div className="border-b border-line bg-gradient-to-br from-forest-soft/70 to-surface px-5 py-4">
              <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-forest">
                <Sparkles size={13} /> First read pipeline
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">
                Five agents run in sequence. Extraction runs three extractors in parallel. Every call is logged with model, duration and tokens.
              </p>
            </div>
            <div className="divide-y divide-line">
              {STAGES.map((st, i) => {
                const state = stageStates[st.key] || { status: "idle" as const };
                return (
                  <div key={st.key} className="flex gap-3 px-5 py-3">
                    <div className="mt-0.5 shrink-0">
                      {state.status === "running" ? (
                        <Loader2 size={16} className="animate-spin-slow text-forest" />
                      ) : state.status === "done" ? (
                        <CheckCircle2 size={16} className="text-emerald" />
                      ) : state.status === "error" ? (
                        <AlertCircle size={16} className="text-red" />
                      ) : (
                        <Circle size={16} className="text-line-2" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={cn("text-[12.5px] font-semibold", state.status === "idle" ? "text-muted" : "text-ink")}>
                        <span className="mr-1.5 font-mono text-[10px] text-muted">{String(i + 1).padStart(2, "0")}</span>
                        {st.name}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-muted">{st.desc}</div>
                      {state.runs?.map((r) => (
                        <div key={r.id} className="mt-1 text-[10.5px] leading-snug text-emerald">
                          {r.name}: {r.summary} · {(r.durationMs / 1000).toFixed(1)}s
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            {running ? (
              <div className="border-t border-line px-5 py-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-forest transition-all duration-700" style={{ width: `${Math.max(8, (completedStages / STAGES.length) * 100)}%` }} />
                </div>
                <div className="mt-1.5 text-[11px] text-muted">
                  Live agent run · {completedStages} of {STAGES.length} stages complete · {elapsed}s
                </div>
              </div>
            ) : null}
          </Card>

          <Card className="px-5 py-4">
            <div className="text-[13px] font-semibold text-ink">Try a sample package</div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
              Load one of the fictional broker packages from the demo book. Documents are attached and the email is filled in — press Run the agents to see the real pipeline
              work.
            </p>
            <div className="mt-3 space-y-1.5">
              {(samplePackages as any).submissions
                .filter((p: any) => SAMPLE_LABELS[p.ref])
                .map((p: any) => (
                  <button
                    key={p.ref}
                    onClick={() => loadSample(p)}
                    disabled={running || sampleLoading !== null}
                    className="focus-ring flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-paper/40 px-3 py-2 text-left text-[11.5px] transition-colors hover:border-forest/30 hover:bg-forest-soft/40 disabled:opacity-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{SAMPLE_LABELS[p.ref]}</span>
                      <span className="block font-mono text-[10px] text-muted">
                        {p.ref} · {p.documents.length} docs
                      </span>
                    </span>
                    <span className="shrink-0 text-[10.5px] font-medium text-forest">{sampleLoading === p.ref ? "Loading…" : "Load"}</span>
                  </button>
                ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function FieldInput({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <label className="text-[11px] font-semibold text-ink">{label}</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="focus-ring mt-1 w-full rounded-lg border border-line-2 bg-surface px-3 py-2 text-[13px] text-ink outline-none placeholder:text-muted/55 focus:border-forest"
      />
    </div>
  );
}
