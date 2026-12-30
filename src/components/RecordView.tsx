"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  Printer,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useApp } from "@/lib/store";
import { APPETITE_VERSION, AUTHORITY_LABEL } from "@/lib/appetite";
import { fmtDate, fmtDateTime, fmtMoney, recommendationLabel, timeAgo } from "@/lib/format";
import { verifyChain } from "@/lib/hash";
import { USER_BY_ID } from "@/lib/users";
import type { Submission } from "@/lib/types";
import { Avatar, Button, Card, Chip, EmptyState, cn } from "./ui";

export function RecordView({ submissionId }: { submissionId: string }) {
  const { submissions, hydrated, currentUser, toast } = useApp();
  const [chain, setChain] = useState<{ valid: boolean; brokenAt?: number } | null>(null);

  const submission = submissions.find((s) => s.id === submissionId);
  const events = submission?.events || [];

  useEffect(() => {
    let cancelled = false;
    verifyChain(events).then((r) => {
      if (!cancelled) setChain(r);
    });
    return () => {
      cancelled = true;
    };
  }, [events]);

  if (!hydrated) return null;
  if (!submission) {
    return (
      <EmptyState
        title="Record not found"
        action={
          <Link href="/queue">
            <Button variant="outline">Back to queue</Button>
          </Link>
        }
      />
    );
  }
  const s = submission;

  const downloadJson = () => {
    const payload = {
      recordType: "Tarnfield Commercial Insurance — Underwriting Decision Record",
      exportedAt: new Date().toISOString(),
      exportedBy: currentUser ? { name: currentUser.name, role: currentUser.title } : null,
      auditChainVerified: chain?.valid ?? null,
      submission: s,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${s.ref}-decision-record.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast("success", "Record exported", `${s.ref}-decision-record.json downloaded.`);
  };

  const rec = s.recommendation;
  const ex = s.extracted;
  const latestDecision = s.decisions.length ? s.decisions[s.decisions.length - 1] : null;

  return (
    <div className="animate-fade-up">
      {/* Controls */}
      <div className="print-hidden mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/submissions/${s.id}`} className="focus-ring inline-flex items-center gap-1.5 rounded text-[12.5px] text-muted hover:text-ink">
          <ArrowLeft size={14} /> Back to {s.insuredName}
        </Link>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={downloadJson}>
            <Download size={14} /> Download JSON
          </Button>
          <Button variant="primary" size="sm" onClick={() => window.print()}>
            <Printer size={14} /> Print / Save PDF
          </Button>
        </div>
      </div>

      {/* Printable record */}
      <div className="print-page mx-auto max-w-4xl rounded-2xl border border-line bg-surface p-6 shadow-[0_2px_16px_rgba(23,35,31,0.05)] sm:p-10 print-full">
        {/* Record header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-6">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-copper">Tarnfield Commercial Insurance</div>
            <h1 className="mt-2 font-serif text-[32px] leading-none text-ink">Underwriting Decision Record</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
              <span className="font-mono text-[12px] text-ink-2">{s.ref}</span>
              <span>·</span>
              <span>{s.insuredName}</span>
              <span>·</span>
              <span>Exported {fmtDateTime(new Date().toISOString())}</span>
            </div>
          </div>
          <div className={cn("rounded-xl border px-3.5 py-2.5 text-[11.5px]", chain?.valid ? "border-emerald/25 bg-emerald-soft/60 text-emerald" : chain ? "border-red/25 bg-red-soft text-red" : "border-line bg-paper text-muted")}>
            <div className="flex items-center gap-1.5 font-semibold">
              {chain?.valid ? <ShieldCheck size={14} /> : chain ? <AlertTriangle size={14} /> : null}
              {chain?.valid ? "Audit chain verified" : chain ? `Chain broken at event ${(chain.brokenAt ?? 0) + 1}` : "Verifying audit chain…"}
            </div>
            <div className="mt-0.5 opacity-80">{s.events.length} events · SHA-256 hash-chained</div>
          </div>
        </div>

        {/* Summary */}
        <section className="mt-6">
          <SectionHeading n="01" title="Submission summary" />
          <div className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-3">
            <Field label="Named insured" value={s.insuredName} />
            <Field label="Broker" value={`${s.broker.agency} · ${s.broker.contactName}`} />
            <Field label="Coverage requested" value={s.lineOfBusiness} />
            <Field label="Total insured value" value={fmtMoney(s.tiv)} />
            <Field label="Requested effective date" value={ex?.application.request.effective_date || "—"} />
            <Field label="Received" value={fmtDateTime(s.receivedAt)} />
            <Field label="First read recommendation" value={rec ? recommendationLabel(rec.outcome, rec.authority) : "Not prepared"} />
            <Field label="Required authority" value={rec ? AUTHORITY_LABEL[rec.authority] : "—"} />
            <Field label="Record status" value={latestDecision ? latestDecision.outcome.toUpperCase() + (latestDecision.outcome === "refer" ? " (referred)" : "") : s.status === "referred" ? "Referred" : s.status === "ready" ? "Ready for decision" : s.status === "needs_info" ? "Awaiting broker" : "New"} />
          </div>
        </section>

        {/* Information used */}
        <section className="mt-8 print-break-avoid">
          <SectionHeading n="02" title="Information used" />
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            The agents worked only from the documents below. Every extracted fact and rule finding is cited to a source document and quote; citations are stored with the
            first read and used throughout the underwriter workspace.
          </p>
          <div className="mt-3 overflow-hidden rounded-lg border border-line">
            <table className="w-full border-collapse text-left text-[11.5px]">
              <thead>
                <tr className="border-b border-line bg-paper/70 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <th className="px-3 py-2">Document</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Received</th>
                  <th className="px-3 py-2">SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/80">
                {s.documents.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2 font-medium text-ink">{d.filename}</td>
                    <td className="px-3 py-2 text-ink-2">{d.docType.replace(/_/g, " ")}</td>
                    <td className="px-3 py-2 text-muted">{fmtDate(d.receivedAt)}</td>
                    <td className="px-3 py-2 font-mono text-[10px] text-muted">{d.sha256 ? `${d.sha256.slice(0, 16)}…` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Agent preparation */}
        <section className="mt-8 print-break-avoid">
          <SectionHeading n="03" title="Agent preparation" />
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            Agents indexed, extracted, reconciled and assessed the submission against Appetite Guide v{APPETITE_VERSION}. Agents make recommendations only — no agent can
            record a decision.
          </p>
          {s.agentRuns.length === 0 ? (
            <div className="mt-3 rounded-lg border border-line bg-paper/50 px-3.5 py-3 text-[12px] text-muted">The first read has not been run for this submission.</div>
          ) : (
            <div className="mt-3 overflow-hidden rounded-lg border border-line">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead>
                  <tr className="border-b border-line bg-paper/70 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <th className="px-3 py-2">Agent</th>
                    <th className="px-3 py-2">Model</th>
                    <th className="px-3 py-2">Completed</th>
                    <th className="px-3 py-2 text-right">Tokens</th>
                    <th className="px-3 py-2">Output summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/80">
                  {s.agentRuns.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="px-3 py-2 font-medium text-ink">{r.name}</td>
                      <td className="px-3 py-2 font-mono text-[10px] text-muted">{r.model}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted">{fmtDateTime(r.finishedAt)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted">{(r.tokensIn + r.tokensOut).toLocaleString()}</td>
                      <td className="px-3 py-2 text-ink-2">{r.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recommendation */}
        <section className="mt-8 print-break-avoid">
          <SectionHeading n="04" title="Recommendation presented to the underwriter" />
          {rec ? (
            <div className="mt-3 rounded-lg border border-line bg-paper/40 px-4 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={rec.outcome === "quote" ? "emerald" : rec.outcome === "decline" ? "red" : rec.outcome === "refer" ? "amber" : "sky"}>{recommendationLabel(rec.outcome, rec.authority)}</Chip>
                <span className="text-[11.5px] text-muted">Guide v{rec.guideVersion}</span>
                <span className="text-[11.5px] text-muted">· generated {fmtDateTime(rec.generatedAt)}</span>
                <span className="text-[11.5px] text-muted">· required authority {AUTHORITY_LABEL[rec.authority]}</span>
              </div>
              <div className="mt-2 text-[13.5px] font-semibold leading-snug text-ink">{rec.headline}</div>
              {rec.summary ? <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">{rec.summary}</p> : null}
              {rec.reasons.length > 0 ? (
                <div className="mt-3 space-y-1.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Rules and gaps behind the recommendation</div>
                  {rec.reasons.map((r, i) => (
                    <div key={i} className="flex items-start gap-2 text-[12px] leading-snug text-ink-2">
                      <span className="mt-0.5 font-mono text-[10px] text-muted">{r.ruleId}</span>
                      <span>
                        <strong className="font-semibold text-ink">{r.ruleTitle}:</strong> {r.detail}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {rec.conditions.length > 0 ? (
                <div className="mt-3">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Suggested conditions</div>
                  <ul className="mt-1 space-y-1">
                    {rec.conditions.map((c) => (
                      <li key={c} className="flex items-start gap-1.5 text-[12px] leading-snug text-ink-2">
                        <Check size={12} className="mt-0.5 shrink-0 text-emerald" /> {c}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="mt-3 border-t border-line pt-2.5 text-[11.5px] text-muted">
                Indicative annual premium {fmtMoney(rec.premium.total)} (range {fmtMoney(rec.premium.low)} – {fmtMoney(rec.premium.high)}) — indicative only, not a quote.
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-line bg-paper/50 px-3.5 py-3 text-[12px] text-muted">No recommendation has been generated yet.</div>
          )}
        </section>

        {/* Human decisions */}
        <section className="mt-8 print-break-avoid">
          <SectionHeading n="05" title="Human decision" />
          {s.decisions.length === 0 ? (
            <div className="mt-3 rounded-lg border border-amber/25 bg-amber-soft/40 px-3.5 py-3 text-[12.5px] leading-relaxed text-amber-900">
              No decision has been recorded yet. {s.status === "needs_info" ? "The file is awaiting information from the broker." : s.status === "referred" ? "The file has been referred and is awaiting a decision from a higher authority." : "The file is awaiting an underwriter's decision."}
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {s.decisions.map((d, i) => {
                const user = USER_BY_ID[d.decidedById];
                return (
                  <div key={d.id} className="rounded-lg border border-line bg-surface px-4 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone={d.outcome === "quote" ? "emerald" : d.outcome === "decline" ? "red" : "violet"}>
                        {d.outcome === "quote" ? "Quoted" : d.outcome === "decline" ? "Declined" : `Referred to ${AUTHORITY_LABEL[d.referredToRole || "senior"]}`}
                      </Chip>
                      {d.agreedWithRecommendation ? (
                        <Chip tone="emerald">
                          <Check size={10} /> Agreed with first read
                        </Chip>
                      ) : (
                        <Chip tone="amber">
                          <AlertTriangle size={10} /> Override recorded
                        </Chip>
                      )}
                      <span className="ml-auto text-[11px] text-muted">
                        Decision {i + 1} of {s.decisions.length} · {fmtDateTime(d.decidedAt)}
                      </span>
                    </div>
                    <div className="mt-3 flex items-start gap-3">
                      {user ? <Avatar user={user} size={32} /> : null}
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-ink">
                          {d.decidedByName} <span className="font-normal text-muted">· {d.decidedByTitle}</span>
                        </div>
                        <div className="text-[11px] text-muted">
                          {d.outcome === "refer"
                            ? `Authority held: ${AUTHORITY_LABEL[d.userAuthority]} · Referred to ${AUTHORITY_LABEL[d.requiredAuthority]}`
                            : `Authority held: ${AUTHORITY_LABEL[d.userAuthority]} · Required: ${AUTHORITY_LABEL[d.requiredAuthority]} · ${d.withinAuthority ? "within authority" : "outside authority"}`}
                          {d.quotedPremium ? ` · Quoted premium ${fmtMoney(d.quotedPremium)}` : ""}
                        </div>
                        <div className="mt-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">Rationale recorded by the decider</div>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-ink">{d.rationale}</p>
                        {d.conditions.length > 0 ? (
                          <>
                            <div className="mt-2.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">Conditions</div>
                            <ul className="mt-1 space-y-0.5">
                              {d.conditions.map((c) => (
                                <li key={c} className="text-[12px] leading-snug text-ink-2">
                                  • {c}
                                </li>
                              ))}
                            </ul>
                          </>
                        ) : null}
                        {d.brokerEmail ? (
                          <div className="mt-2.5 rounded-lg border border-line bg-paper/50 px-3 py-2 text-[11.5px] text-muted">
                            Broker email: <span className="font-medium text-ink-2">{d.brokerEmail.subject}</span> · {d.brokerEmail.status === "sent" ? `sent ${d.brokerEmail.sentAt ? fmtDateTime(d.brokerEmail.sentAt) : ""}` : "draft — not sent"}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Broker communications */}
        {s.followup ? (
          <section className="mt-8 print-break-avoid">
            <SectionHeading n="06" title="Broker communications" />
            <div className="mt-3 rounded-lg border border-line bg-paper/40 px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={s.followup.status === "sent" ? "emerald" : "amber"}>{s.followup.status === "sent" ? "Information request sent" : "Information request draft — not sent"}</Chip>
                {s.followup.sentAt ? (
                  <span className="text-[11.5px] text-muted">
                    {fmtDateTime(s.followup.sentAt)} · {s.followup.sentBy}
                  </span>
                ) : null}
              </div>
              <div className="mt-2 text-[12.5px] font-semibold text-ink">{s.followup.subject}</div>
              <pre className="mt-1.5 whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-ink-2">{s.followup.body}</pre>
            </div>
          </section>
        ) : null}

        {/* Audit trail */}
        <section className="mt-8">
          <SectionHeading n={s.followup ? "07" : "06"} title="Audit trail — immutable event log" />
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            Every event is appended in order and hash-chained: each entry&rsquo;s SHA-256 hash covers its own content and the previous entry&rsquo;s hash. Altering any earlier entry
            breaks the chain.
          </p>
          <div className="mt-3 overflow-hidden rounded-lg border border-line">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="border-b border-line bg-paper/70 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <th className="px-2.5 py-2">#</th>
                  <th className="px-2.5 py-2">Timestamp</th>
                  <th className="px-2.5 py-2">Actor</th>
                  <th className="px-2.5 py-2">Action</th>
                  <th className="px-2.5 py-2">Summary</th>
                  <th className="px-2.5 py-2">Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/80">
                {s.events.map((e, i) => (
                  <tr key={e.id} className="align-top print-break-avoid">
                    <td className="px-2.5 py-2 font-mono text-[10px] text-muted">{String(i + 1).padStart(2, "0")}</td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-muted">{fmtDateTime(e.at)}</td>
                    <td className="px-2.5 py-2">
                      <div className="font-medium text-ink">{e.actor.name}</div>
                      <div className="text-[10px] text-muted">
                        {e.actor.kind}
                        {e.actor.role ? ` · ${e.actor.role}` : ""}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[10px] text-ink-2">{e.action}</td>
                    <td className="px-2.5 py-2 leading-snug text-ink-2">
                      {e.summary}
                      {e.detail ? <div className="mt-0.5 text-[10.5px] text-muted">{e.detail.length > 220 ? e.detail.slice(0, 220) + "…" : e.detail}</div> : null}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[9.5px] text-muted" title={e.hash}>
                      {e.hash ? `${e.hash.slice(0, 10)}…` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-[10.5px] text-muted">
          <span>Tarnfield Commercial Insurance · Underwriting Decision Record · Generated by Lynx</span>
          <span>Fictional sample data · Appetite Guide v{APPETITE_VERSION}</span>
        </div>
      </div>
    </div>
  );
}

function SectionHeading({ n, title }: { n: string; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="font-mono text-[10.5px] font-medium text-copper">{n}</span>
      <h2 className="font-serif text-[19px] leading-none text-ink">{title}</h2>
      <div className="ml-2 h-px flex-1 bg-line" />
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</div>
      <div className="mt-0.5 text-[12.5px] leading-snug text-ink">{value}</div>
    </div>
  );
}
