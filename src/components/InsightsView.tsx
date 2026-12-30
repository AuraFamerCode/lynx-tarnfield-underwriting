"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BarChart3, Clock, Scale, ShieldAlert, Timer, TriangleAlert } from "lucide-react";
import { useApp } from "@/lib/store";
import { USER_BY_ID } from "@/lib/users";
import { AUTHORITY_LABEL, RULE_BY_ID } from "@/lib/appetite";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { Avatar, Card, Chip, EmptyState, SectionLabel, cn } from "./ui";

const STATUS_COLORS: Record<string, { label: string; color: string }> = {
  new: { label: "New", color: "#2b5c8a" },
  needs_info: { label: "Awaiting broker", color: "#9a6414" },
  ready: { label: "Ready for decision", color: "#1e4d3f" },
  referred: { label: "Referred", color: "#5b3a8c" },
  decided: { label: "Decided", color: "#8a8578" },
};

const REC_LABELS: Record<string, { label: string; color: string }> = {
  quote: { label: "Quote", color: "#1f6f54" },
  refer: { label: "Refer", color: "#c98a1e" },
  decline: { label: "Decline", color: "#a33a2a" },
  request_info: { label: "Request info", color: "#2b5c8a" },
};

export function InsightsView() {
  const { submissions, hydrated } = useApp();
  const [tab, setTab] = useState<"overview" | "adoption">("overview");

  const data = useMemo(() => {
    const byStatus = Object.keys(STATUS_COLORS).map((k) => ({ key: k, ...STATUS_COLORS[k], count: submissions.filter((s) => s.status === k).length }));
    const recSubs = submissions.filter((s) => s.recommendation);
    const byRec = Object.keys(REC_LABELS).map((k) => ({ key: k, ...REC_LABELS[k], count: recSubs.filter((s) => s.recommendation!.outcome === k).length }));
    const decisions = submissions.flatMap((s) => s.decisions.map((d) => ({ s, d })));
    const byDecision = ["quote", "refer", "decline"].map((k) => ({ key: k, label: k === "quote" ? "Quoted" : k === "refer" ? "Referred" : "Declined", count: decisions.filter((x) => x.d.outcome === k).length, color: k === "quote" ? "#1f6f54" : k === "refer" ? "#5b3a8c" : "#a33a2a" }));
    const agreed = decisions.filter((x) => x.d.agreedWithRecommendation).length;
    const overrides = decisions.filter((x) => !x.d.agreedWithRecommendation);
    const times = decisions.map((x) => (new Date(x.d.decidedAt).getTime() - new Date(x.s.receivedAt).getTime()) / (24 * 3600 * 1000));
    const avgDays = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
    const triggerCounts = new Map<string, number>();
    for (const s of submissions) {
      for (const r of s.risk?.rule_results || []) {
        if (r.triggered) triggerCounts.set(r.ruleId, (triggerCounts.get(r.ruleId) || 0) + 1);
      }
    }
    const triggers = [...triggerCounts.entries()]
      .map(([id, count]) => ({ id, count, title: RULE_BY_ID[id]?.title || id, category: RULE_BY_ID[id]?.category || "flag" }))
      .sort((a, b) => b.count - a.count);
    const owners = new Map<string, number>();
    for (const s of submissions) {
      if (s.status === "decided" || !s.assigneeId) continue;
      owners.set(s.assigneeId, (owners.get(s.assigneeId) || 0) + 1);
    }
    const ownerRows = [...owners.entries()].map(([id, count]) => ({ user: USER_BY_ID[id], count })).filter((x) => x.user).sort((a, b) => b.count - a.count);
    const needsInfo = submissions.filter((s) => s.status === "needs_info").length;
    const ready = submissions.filter((s) => s.status === "ready").length;
    return { byStatus, byRec, byDecision, decisions, agreed, overrides, avgDays, triggers, ownerRows, needsInfo, ready };
  }, [submissions]);

  if (!hydrated) return null;
  if (!submissions.length) {
    return <EmptyState icon={<BarChart3 size={26} />} title="No data yet" detail="Run the seed script to generate the sample book of business." />;
  }

  const total = submissions.length;
  const maxTrigger = Math.max(1, ...data.triggers.map((t) => t.count));

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">Desk performance</div>
          <h1 className="mt-2 font-serif text-[32px] leading-none tracking-[-0.01em] text-ink">Insights</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            Live from the queue: how submissions move, what the first read finds, and where people and agents agree. Updated as every decision is recorded.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-line bg-surface p-1">
          {(["overview", "adoption"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn("focus-ring rounded-md px-3 py-1.5 text-[12px] font-medium capitalize", tab === t ? "bg-forest text-white" : "text-muted hover:text-ink")}
            >
              {t === "overview" ? "Queue overview" : "Control & adoption"}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" ? (
        <>
          <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Submissions in sample" value={String(total)} detail={`${data.ready} ready · ${data.needsInfo} awaiting broker`} />
            <StatCard label="Avg time to decision" value={data.avgDays !== null ? `${data.avgDays.toFixed(1)} days` : "—"} detail="vs 3-working-day first response target" tone={data.avgDays !== null && data.avgDays <= 3 ? "good" : "warn"} />
            <StatCard label="Agreement with first read" value={data.decisions.length ? `${Math.round((data.agreed / data.decisions.length) * 100)}%` : "—"} detail={`${data.agreed} of ${data.decisions.length} decisions agreed`} />
            <StatCard label="Overrides recorded" value={String(data.overrides.length)} detail="Each carries a written rationale and authority check" tone={data.overrides.length ? "warn" : undefined} />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
            {/* Pipeline */}
            <Card className="px-5 py-4">
              <SectionLabel>Where submissions sit right now</SectionLabel>
              <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-paper-2">
                {data.byStatus.filter((s) => s.count > 0).map((s) => (
                  <div key={s.key} style={{ width: `${(s.count / total) * 100}%`, backgroundColor: s.color }} title={`${s.label}: ${s.count}`} />
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {data.byStatus.map((s) => (
                  <div key={s.key} className="flex items-center justify-between rounded-lg border border-line bg-paper/40 px-3 py-2">
                    <span className="flex items-center gap-2 text-[12px] text-ink-2">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                      {s.label}
                    </span>
                    <span className="text-[13px] font-semibold tabular-nums text-ink">{s.count}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
                Files that clear the first read without gaps are routed to an underwriter by authority level. Anything missing or conflicting goes back to the intake desk with a
                drafted broker request.
              </p>
            </Card>

            {/* Recommendation mix */}
            <Card className="px-5 py-4">
              <SectionLabel>First-read recommendation mix</SectionLabel>
              <div className="mt-4 space-y-3">
                {data.byRec.map((r) => (
                  <div key={r.key}>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium text-ink-2">{r.label}</span>
                      <span className="tabular-nums text-muted">{r.count} · {Math.round((r.count / Math.max(1, total)) * 100)}%</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-paper-2">
                      <div className="h-full rounded-full" style={{ width: `${(r.count / Math.max(1, total)) * 100}%`, backgroundColor: r.color }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[11.5px] leading-relaxed text-muted">Recommendations are derived from Appetite Guide v3.2 rules and computed in code where the rule is numeric. They never bind the underwriter.</p>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr]">
            {/* Triggers */}
            <Card className="px-5 py-4">
              <div className="flex items-center justify-between">
                <SectionLabel>Most common rule triggers across the sample</SectionLabel>
                <Chip tone="outline"><Scale size={10} /> Guide v3.2</Chip>
              </div>
              <div className="mt-3 space-y-2.5">
                {data.triggers.length === 0 ? <div className="text-[12.5px] text-muted">No rules triggered in the current sample.</div> : null}
                {data.triggers.map((t) => (
                  <div key={t.id}>
                    <div className="flex items-center justify-between gap-3 text-[12px]">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 rounded border border-line bg-paper px-1.5 py-0.5 font-mono text-[10px] text-muted">{t.id}</span>
                        <span className="truncate font-medium text-ink-2">{t.title}</span>
                        <Chip tone={t.category === "decline" ? "red" : t.category === "refer" ? "amber" : "neutral"} className="hidden sm:inline-flex">{t.category}</Chip>
                      </span>
                      <span className="tabular-nums text-muted">{t.count}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-paper-2">
                      <div className={cn("h-full rounded-full", t.category === "decline" ? "bg-red" : t.category === "refer" ? "bg-amber" : "bg-line-2")} style={{ width: `${(t.count / maxTrigger) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* Decisions + overrides */}
            <div className="space-y-4">
              <Card className="px-5 py-4">
                <SectionLabel>Decisions recorded</SectionLabel>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {data.byDecision.map((d) => (
                    <div key={d.key} className="rounded-lg border border-line bg-paper/40 px-3 py-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{d.label}</div>
                      <div className="mt-1 font-serif text-[26px] leading-none text-ink tabular-nums">{d.count}</div>
                    </div>
                  ))}
                </div>
                {data.overrides.length > 0 ? (
                  <div className="mt-4">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-amber">
                      <TriangleAlert size={12} /> Overrides — human judgement on record
                    </div>
                    <div className="mt-2 space-y-2">
                      {data.overrides.map(({ s, d }) => (
                        <Link key={d.id} href={`/submissions/${s.id}/record`} className="focus-ring block rounded-lg border border-amber/25 bg-amber-soft/40 px-3 py-2.5 transition-colors hover:border-amber/50">
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span className="font-semibold text-ink">{s.insuredName}</span>
                            <span className="text-[11px] text-amber">
                              {d.decidedByName} · {d.outcome === "quote" ? "Quoted" : d.outcome === "decline" ? "Declined" : "Referred"} vs {d.recommendationOutcome}
                            </span>
                          </div>
                          <div className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-ink-2">{d.rationale}</div>
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}
              </Card>

              <Card className="px-5 py-4">
                <SectionLabel>Open files by owner</SectionLabel>
                <div className="mt-3 space-y-2">
                  {data.ownerRows.length === 0 ? <div className="text-[12.5px] text-muted">No open files.</div> : null}
                  {data.ownerRows.map(({ user, count }) => (
                    <div key={user.id} className="flex items-center gap-2.5 text-[12.5px]">
                      <Avatar user={user} size={24} />
                      <span className="flex-1 text-ink-2">{user.name}</span>
                      <span className="text-muted">{user.title}</span>
                      <span className="w-6 text-right font-semibold tabular-nums text-ink">{count}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </div>
        </>
      ) : (
        <div className="mt-7 space-y-4">
          <div className="grid gap-3 lg:grid-cols-3">
            <ControlCard icon={<Scale size={16} />} title="A person makes every decision" body="Agents can recommend, flag and draft. Only a persona with underwriter authority can record a decision, and the UI blocks decisions above the authority held." />
            <ControlCard icon={<ShieldAlert size={16} />} title="Overrides are visible, not hidden" body="When a human decides differently from the first read, the record stores both, the written rationale, the authority held and the authority required." />
            <ControlCard icon={<Clock size={16} />} title="Every step is logged" body={`${submissions.reduce((a, s) => a + s.events.length, 0)} hash-chained events across the sample: broker receipt, each agent run, each decision, each broker email.`} />
          </div>
          <Card className="overflow-hidden">
            <div className="border-b border-line px-5 py-3.5">
              <div className="text-[13px] font-semibold text-ink">Decision log — agreement, authority and time to decision</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-paper/60 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <th className="px-4 py-2.5">Decided</th>
                    <th className="px-4 py-2.5">Insured</th>
                    <th className="px-4 py-2.5">Decision</th>
                    <th className="px-4 py-2.5">Decider</th>
                    <th className="px-4 py-2.5">Authority</th>
                    <th className="px-4 py-2.5">First read</th>
                    <th className="px-4 py-2.5 text-right">Time to decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/80">
                  {data.decisions.map(({ s, d }) => {
                    const days = (new Date(d.decidedAt).getTime() - new Date(s.receivedAt).getTime()) / (24 * 3600 * 1000);
                    return (
                      <tr key={d.id} className="hover:bg-paper/40">
                        <td className="whitespace-nowrap px-4 py-3 text-[12px] text-muted">{fmtDateTime(d.decidedAt)}</td>
                        <td className="px-4 py-3">
                          <Link href={`/submissions/${s.id}/record`} className="focus-ring text-[12.5px] font-semibold text-ink hover:text-forest hover:underline">
                            {s.insuredName}
                          </Link>
                          <div className="font-mono text-[10.5px] text-muted">{s.ref}</div>
                        </td>
                        <td className="px-4 py-3">
                          <Chip tone={d.outcome === "quote" ? "emerald" : d.outcome === "decline" ? "red" : "violet"}>{d.outcome === "quote" ? "Quote" : d.outcome === "decline" ? "Decline" : "Refer"}</Chip>
                        </td>
                        <td className="px-4 py-3 text-[12px] text-ink-2">{d.decidedByName}</td>
                        <td className="px-4 py-3 text-[11.5px] text-muted">
                          {AUTHORITY_LABEL[d.userAuthority]} <span className="text-line-2">/ required</span> {AUTHORITY_LABEL[d.requiredAuthority]}
                        </td>
                        <td className="px-4 py-3">
                          {d.agreedWithRecommendation ? <Chip tone="emerald">Agreed</Chip> : <Chip tone="amber">Override</Chip>}
                        </td>
                        <td className={cn("px-4 py-3 text-right text-[12px] tabular-nums", days <= 3 ? "text-emerald" : "text-amber")}>{days.toFixed(1)}d</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="text-[11.5px] leading-relaxed text-muted">
            Sample size is {total} fictional submissions — numbers illustrate the workflow and will update live as you record decisions in the demo.
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: "good" | "warn" }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</div>
      <div className={cn("mt-2 font-serif text-[30px] leading-none tabular-nums", tone === "good" ? "text-emerald" : tone === "warn" ? "text-amber" : "text-ink")}>{value}</div>
      <div className="mt-1.5 text-[11.5px] leading-snug text-muted">{detail}</div>
    </Card>
  );
}

function ControlCard({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <Card className="px-5 py-4">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-forest/20 bg-forest-soft text-forest">{icon}</div>
      <div className="mt-3 text-[13.5px] font-semibold text-ink">{title}</div>
      <div className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{body}</div>
    </Card>
  );
}
