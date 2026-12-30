"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Download, ShieldCheck, ScrollText } from "lucide-react";
import { useApp } from "@/lib/store";
import { AUTHORITY_LABEL, AUTHORITY_ORDER } from "@/lib/appetite";
import { fmtDateTime } from "@/lib/format";
import { USER_BY_ID } from "@/lib/users";
import { Button, Card, Chip, EmptyState, cn } from "./ui";

export function AuditRegister() {
  const { submissions, hydrated, toast, currentUser } = useApp();
  const [filter, setFilter] = useState<"all" | "agreed" | "override">("all");

  const rows = useMemo(() => {
    const all = submissions.flatMap((s) => s.decisions.map((d) => ({ s, d })));
    all.sort((a, b) => (b.d.decidedAt || "").localeCompare(a.d.decidedAt || ""));
    return all;
  }, [submissions]);

  if (!hydrated) return null;
  if (!rows.length) {
    return <EmptyState icon={<ScrollText size={26} />} title="No decisions recorded yet" detail="When an underwriter records a quote, decline or referral it appears here with the rationale and authority check." />;
  }

  const agreed = rows.filter((r) => r.d.agreedWithRecommendation).length;
  const overrides = rows.length - agreed;
  const referrals = rows.filter((r) => r.d.outcome === "refer").length;
  const filtered = rows.filter((r) => (filter === "all" ? true : filter === "agreed" ? r.d.agreedWithRecommendation : !r.d.agreedWithRecommendation));

  const exportCsv = () => {
    const header = ["Ref", "Insured", "Decided at", "Decision", "Decider", "Role", "Authority held", "Authority required", "Within authority", "Agreement", "First read outcome", "Quoted premium", "Rationale", "Conditions", "Broker email status"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/\n/g, " ")}"`;
    const lines = [header.join(",")];
    for (const { s, d } of filtered) {
      lines.push(
        [
          s.ref,
          s.insuredName,
          d.decidedAt,
          d.outcome,
          d.decidedByName,
          d.decidedByTitle,
          AUTHORITY_LABEL[d.userAuthority],
          AUTHORITY_LABEL[d.requiredAuthority],
          d.withinAuthority ? "yes" : "no",
          d.agreedWithRecommendation ? "agreed" : "override",
          d.recommendationOutcome ?? "",
          d.quotedPremium ?? "",
          d.rationale,
          d.conditions.join(" | "),
          d.brokerEmail?.status ?? "",
        ]
          .map(esc)
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "tarnfield-decision-register.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast("success", "Decision register exported", `${filtered.length} decision(s) written to CSV.`);
  };

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">Compliance & internal audit</div>
          <h1 className="mt-2 font-serif text-[32px] leading-none tracking-[-0.01em] text-ink">Decision register</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            Every decision recorded in the desk: who decided, the authority they held, the recommendation they saw, and why they decided. Each link opens the full
            hash-chained record for that submission.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} className="shrink-0">
          <Download size={14} /> Export CSV
        </Button>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Decisions recorded" value={String(rows.length)} detail="All submissions in the sample" />
        <MiniStat label="Agreed with first read" value={`${Math.round((agreed / rows.length) * 100)}%`} detail={`${agreed} of ${rows.length} decisions`} />
        <MiniStat label="Overrides" value={String(overrides)} detail="Human rationale recorded and visible" tone={overrides ? "warn" : undefined} />
        <MiniStat label="Referrals" value={String(referrals)} detail="Moved to a higher authority" />
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: "all", label: `All decisions (${rows.length})` },
              { id: "agreed", label: `Agreed (${agreed})` },
              { id: "override", label: `Overrides (${overrides})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "focus-ring rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors",
                filter === f.id ? "border-forest bg-forest text-white" : "border-line bg-surface text-muted hover:text-ink"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
          <ShieldCheck size={13} className="text-emerald" /> Each submission&rsquo;s event log is hash-chained and verified on its record page
        </div>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-paper/70 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                <th className="px-4 py-2.5">Decided</th>
                <th className="px-4 py-2.5">Submission</th>
                <th className="px-4 py-2.5">Decision</th>
                <th className="px-4 py-2.5">Decider</th>
                <th className="px-4 py-2.5">Authority</th>
                <th className="px-4 py-2.5">vs first read</th>
                <th className="px-4 py-2.5">Rationale</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line/80">
              {filtered.map(({ s, d }) => {
                const user = USER_BY_ID[d.decidedById];
                return (
                  <tr key={d.id} className="align-top hover:bg-paper/40">
                    <td className="whitespace-nowrap px-4 py-3 text-[11.5px] text-muted">{fmtDateTime(d.decidedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="text-[12.5px] font-semibold text-ink">{s.insuredName}</div>
                      <div className="font-mono text-[10.5px] text-muted">{s.ref}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Chip tone={d.outcome === "quote" ? "emerald" : d.outcome === "decline" ? "red" : "violet"}>
                        {d.outcome === "quote" ? "Quote" : d.outcome === "decline" ? "Decline" : "Refer"}
                      </Chip>
                      {d.outcome === "quote" && d.quotedPremium ? <div className="mt-1 text-[11px] text-muted">${d.quotedPremium.toLocaleString("en-US")}</div> : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-[12px] font-medium text-ink">{d.decidedByName}</div>
                      <div className="text-[10.5px] text-muted">{d.decidedByTitle}</div>
                    </td>
                    <td className="px-4 py-3 text-[11.5px] text-muted">
                      <div>
                        Held: <span className="text-ink-2">{AUTHORITY_LABEL[d.userAuthority]}</span>
                      </div>
                      <div>
                        Required: <span className={AUTHORITY_ORDER[d.userAuthority] >= AUTHORITY_ORDER[d.requiredAuthority] ? "text-emerald" : "text-red"}>{AUTHORITY_LABEL[d.requiredAuthority]}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {d.agreedWithRecommendation ? <Chip tone="emerald">Agreed</Chip> : <Chip tone="amber">Override</Chip>}
                      {d.recommendationOutcome ? <div className="mt-1 text-[10.5px] text-muted">first read: {d.recommendationOutcome.replace("_", " ")}</div> : null}
                    </td>
                    <td className="max-w-[340px] px-4 py-3 text-[12px] leading-snug text-ink-2">
                      <div className="line-clamp-3">{d.rationale}</div>
                      {user ? <div className="mt-1 text-[10.5px] text-muted">Full rationale in record</div> : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/submissions/${s.id}/record`} className="focus-ring whitespace-nowrap text-[11.5px] font-medium text-forest hover:underline">
                        Record →
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {currentUser?.role === "compliance" ? (
        <div className="mt-4 rounded-xl border border-line bg-surface/60 px-4 py-3 text-[11.5px] leading-relaxed text-muted">
          You are viewing as <strong className="text-ink-2">{currentUser.name}, {currentUser.title}</strong>. Compliance has read-only access to every queue, recommendation
          and record, plus CSV export for audit sampling.
        </div>
      ) : null}
    </div>
  );
}

function MiniStat({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: "warn" }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</div>
      <div className={cn("mt-2 font-serif text-[30px] leading-none tabular-nums", tone === "warn" ? "text-amber" : "text-ink")}>{value}</div>
      <div className="mt-1.5 text-[11.5px] leading-snug text-muted">{detail}</div>
    </Card>
  );
}
