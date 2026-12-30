"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Clock,
  FilePlus2,
  Inbox,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
} from "lucide-react";
import { useApp } from "@/lib/store";
import { USER_BY_ID } from "@/lib/users";
import { OUTCOME_META, STATUS_META, fmtDateLong, fmtMoney, recommendationLabel, slaInfo, timeAgo } from "@/lib/format";
import { AUTHORITY_LABEL, AUTHORITY_ORDER, roleAuthority } from "@/lib/appetite";
import type { Submission, User } from "@/lib/types";
import { Avatar, Button, Card, Chip, EmptyState, cn } from "./ui";

type TabId = "all" | "new" | "ready" | "info" | "referred" | "decided";

const ROLE_TITLES: Record<string, { title: string; subtitle: string }> = {
  assistant: { title: "Intake queue", subtitle: "Run the first read on new submissions, chase brokers for anything missing, and keep files moving to underwriters." },
  ops: { title: "Operations queue", subtitle: "Service levels, broker follow-ups and the flow of submissions from inbox to decision." },
  underwriter: { title: "Your desk", subtitle: "Submissions prepared for decision. Do the first read, then quote, decline or refer under your authority." },
  senior: { title: "Referral desk", subtitle: "Referred and large risks, plus everything the first read has prepared for a senior decision." },
  cuo: { title: "Underwriting desk", subtitle: "All submissions, with unlimited authority on large, complex and out-of-appetite risks." },
  compliance: { title: "Compliance overview", subtitle: "Read-only view of the queue, every recommendation and every recorded decision." },
};

function decisionOutcomeOf(s: Submission) {
  return s.decisions.length ? s.decisions[s.decisions.length - 1] : null;
}

export function QueueView() {
  const { submissions, currentUser, hydrated } = useApp();
  const router = useRouter();
  const role = currentUser?.role || "underwriter";
  const isDecisionRole = ["underwriter", "senior", "cuo"].includes(role);
  const [tab, setTab] = useState<TabId>(isDecisionRole ? "ready" : "all");
  const [mineOnly, setMineOnly] = useState(false);

  const now = Date.now();

  const stats = useMemo(() => {
    const open = submissions.filter((s) => s.status !== "decided");
    const ready = submissions.filter((s) => s.status === "ready");
    const info = submissions.filter((s) => s.status === "needs_info");
    const newOnes = submissions.filter((s) => s.status === "new");
    const referred = submissions.filter((s) => s.status === "referred");
    const decided = submissions.filter((s) => s.status === "decided");
    const myAuth = currentUser ? roleAuthority(currentUser.role) : null;
    const readyForMe = ready.filter((s) => s.assigneeId === currentUser?.id);
    const withinMyAuthority = myAuth
      ? readyForMe.filter((s) => s.recommendation && AUTHORITY_ORDER[s.recommendation.authority] <= AUTHORITY_ORDER[myAuth]).length
      : 0;
    // time to first decision
    const times = submissions
      .filter((s) => s.decisions.length > 0)
      .map((s) => (new Date(s.decisions[0].decidedAt).getTime() - new Date(s.receivedAt).getTime()) / (24 * 3600 * 1000));
    const avgDecisionDays = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
    const allDecisions = submissions.flatMap((s) => s.decisions);
    const agreed = allDecisions.filter((d) => d.agreedWithRecommendation).length;
    const agreement = allDecisions.length ? Math.round((agreed / allDecisions.length) * 100) : null;
    return { open: open.length, ready: ready.length, readyForMe: readyForMe.length, withinMyAuthority, info: info.length, infoDrafts: info.filter((s) => s.followup?.status === "draft").length, newOnes: newOnes.length, referred: referred.length, decided: decided.length, avgDecisionDays, agreement, agreed, totalDecisions: allDecisions.length };
  }, [submissions, currentUser]);

  const tabs: { id: TabId; label: string; count: number }[] = [
    { id: "all", label: "All", count: submissions.length },
    { id: "new", label: "New", count: stats.newOnes },
    { id: "ready", label: isDecisionRole ? "Ready for decision" : "With underwriters", count: stats.ready },
    { id: "info", label: "Awaiting broker", count: stats.info },
    { id: "referred", label: "Referred", count: stats.referred },
    { id: "decided", label: "Decided", count: stats.decided },
  ];

  const filtered = useMemo(() => {
    let list = [...submissions];
    if (tab === "new") list = list.filter((s) => s.status === "new");
    else if (tab === "ready") list = list.filter((s) => s.status === "ready");
    else if (tab === "info") list = list.filter((s) => s.status === "needs_info");
    else if (tab === "referred") list = list.filter((s) => s.status === "referred");
    else if (tab === "decided") list = list.filter((s) => s.status === "decided");
    if (mineOnly && currentUser) list = list.filter((s) => s.assigneeId === currentUser.id);
    const statusOrder: Record<string, number> = isDecisionRole
      ? { ready: 0, referred: 1, needs_info: 2, new: 3, decided: 4 }
      : { new: 0, needs_info: 1, ready: 2, referred: 3, decided: 4 };
    list.sort((a, b) => {
      // for decision roles, own files first inside All
      if (tab === "all" && isDecisionRole) {
        const mineA = a.assigneeId === currentUser?.id ? 0 : 1;
        const mineB = b.assigneeId === currentUser?.id ? 0 : 1;
        if (mineA !== mineB) return mineA - mineB;
      }
      const sa = statusOrder[a.status] ?? 9;
      const sb = statusOrder[b.status] ?? 9;
      if (sa !== sb) return sa - sb;
      if (a.status === "decided" && b.status === "decided") {
        const da = decisionOutcomeOf(a)?.decidedAt || "";
        const db = decisionOutcomeOf(b)?.decidedAt || "";
        return db.localeCompare(da);
      }
      // open files: most urgent SLA first
      return new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime();
    });
    return list;
  }, [submissions, tab, mineOnly, currentUser, isDecisionRole]);

  if (!hydrated || !currentUser) return null;
  const meta = ROLE_TITLES[currentUser.role] || ROLE_TITLES.underwriter;
  const canIntake = ["assistant", "ops", "underwriter", "senior", "cuo"].includes(currentUser.role);

  return (
    <div className="animate-fade-up">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">{fmtDateLong(new Date().toISOString())}</div>
          <h1 className="mt-2 font-serif text-[32px] leading-none tracking-[-0.01em] text-ink">{meta.title}</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">{meta.subtitle}</p>
        </div>
        {canIntake ? (
          <Link href="/intake">
            <Button variant="primary" size="md" className="shrink-0">
              <FilePlus2 size={15} /> New submission
            </Button>
          </Link>
        ) : null}
      </div>

      {/* KPI strip */}
      <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard
          icon={<Inbox size={15} />}
          label="Open files"
          value={String(stats.open)}
          detail={`${stats.newOnes} new · ${stats.ready} ready · ${stats.referred} referred`}
        />
        <KpiCard
          icon={<UserCheck size={15} />}
          label={isDecisionRole ? "Ready for your decision" : "Ready for decision"}
          value={String(isDecisionRole ? stats.readyForMe : stats.ready)}
          detail={
            isDecisionRole
              ? `${stats.withinMyAuthority} within your authority · ${Math.max(0, stats.readyForMe - stats.withinMyAuthority)} above it`
              : "First read prepared and routed by authority"
          }
          accent
        />
        <KpiCard
          icon={<Clock size={15} />}
          label="Awaiting broker"
          value={String(stats.info)}
          detail={stats.infoDrafts > 0 ? `${stats.infoDrafts} request draft${stats.infoDrafts === 1 ? "" : "s"} waiting to send` : "No drafts waiting"}
          warn={stats.infoDrafts > 0}
        />
        <KpiCard
          icon={<TrendingUp size={15} />}
          label="Avg time to decision"
          value={stats.avgDecisionDays !== null ? `${stats.avgDecisionDays.toFixed(1)}d` : "—"}
          detail="Target: first response within 3 working days"
        />
        <KpiCard
          icon={<ShieldCheck size={15} />}
          label="Agreement with first read"
          value={stats.agreement !== null ? `${stats.agreement}%` : "—"}
          detail={stats.totalDecisions ? `${stats.agreed} of ${stats.totalDecisions} decisions agreed; overrides carry a recorded reason` : "No decisions recorded yet"}
        />
      </div>

      {/* Tabs */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-b border-line">
        <div className="flex flex-wrap items-center gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "focus-ring relative rounded-t-lg px-3.5 py-2.5 text-[13px] transition-colors",
                tab === t.id ? "font-semibold text-ink" : "text-muted hover:text-ink"
              )}
            >
              {t.label}
              <span className={cn("ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums", tab === t.id ? "bg-forest text-white" : "bg-paper-2 text-muted")}>{t.count}</span>
              {tab === t.id ? <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-forest" /> : null}
            </button>
          ))}
        </div>
        {isDecisionRole ? (
          <label className="mb-2 flex cursor-pointer items-center gap-2 text-[12px] text-muted">
            <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} className="h-3.5 w-3.5 accent-[#1e4d3f]" />
            Only files assigned to me
          </label>
        ) : null}
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={<Sparkles size={26} />}
            title={tab === "new" ? "Nothing new in the inbox" : "No submissions in this view"}
            detail={
              tab === "new"
                ? "New broker submissions appear here the moment they arrive. Start one from New submission to run the agents live."
                : "Try another tab or switch persona from the user menu."
            }
            action={
              canIntake ? (
                <Link href="/intake">
                  <Button size="sm" variant="outline">
                    <FilePlus2 size={14} /> New submission
                  </Button>
                </Link>
              ) : undefined
            }
          />
        </div>
      ) : (
        <Card className="mt-5 overflow-hidden">
          <div className="hidden grid-cols-[120px_minmax(200px,1.6fr)_minmax(110px,0.85fr)_84px_156px_144px_36px] items-center gap-3 border-b border-line bg-paper/70 px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted lg:grid">
            <div>Received</div>
            <div>Insured / broker</div>
            <div>Coverage</div>
            <div className="text-right">TIV</div>
            <div>First read</div>
            <div>Status</div>
            <div />
          </div>
          <div className="divide-y divide-line">
            {filtered.map((s) => (
              <QueueRow key={s.id} s={s} now={now} currentUser={currentUser} onOpen={() => router.push(`/submissions/${s.id}`)} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function KpiCard({ icon, label, value, detail, accent, warn }: { icon: React.ReactNode; label: string; value: string; detail: string; accent?: boolean; warn?: boolean }) {
  return (
    <Card className={cn("relative overflow-hidden px-4 py-3.5", accent ? "border-forest/25 bg-gradient-to-br from-forest-soft/70 to-surface" : "")}>
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">
        <span className={accent ? "text-forest" : warn ? "text-amber" : "text-muted"}>{icon}</span>
        {label}
      </div>
      <div className="mt-2 font-serif text-[30px] leading-none text-ink font-feature-num">{value}</div>
      <div className="mt-1.5 text-[11.5px] leading-snug text-muted">{detail}</div>
    </Card>
  );
}

function QueueRow({ s, now, currentUser, onOpen }: { s: Submission; now: number; currentUser: User; onOpen: () => void }) {
  const rec = s.recommendation;
  const decision = decisionOutcomeOf(s);
  const status = STATUS_META[s.status];
  const sla = slaInfo(s.receivedAt, now);
  const owner = s.assigneeId ? USER_BY_ID[s.assigneeId] : null;
  const isMine = s.assigneeId === currentUser.id;
  const myAuth = roleAuthority(currentUser.role);
  const canDecideNow =
    myAuth && rec && ["ready", "referred"].includes(s.status) && AUTHORITY_ORDER[myAuth] >= AUTHORITY_ORDER[rec.authority] && ["underwriter", "senior", "cuo"].includes(currentUser.role);
  const recOutcome = rec?.outcome;
  const recMeta = recOutcome ? OUTCOME_META[recOutcome] : null;

  return (
    <button
      onClick={onOpen}
      className={cn(
        "group grid w-full grid-cols-1 items-center gap-2 px-4 py-3.5 text-left transition-colors hover:bg-paper/70 lg:grid-cols-[120px_minmax(200px,1.6fr)_minmax(110px,0.85fr)_84px_156px_144px_36px] lg:gap-3",
        isMine && s.status !== "decided" ? "bg-forest-soft/25" : ""
      )}
    >
      {/* received */}
      <div className="flex items-center gap-2 lg:block">
        <div className="font-mono text-[11.5px] text-ink-2">{s.ref}</div>
        <div className="text-[11px] text-muted lg:mt-1">{timeAgo(s.receivedAt, now)}</div>
      </div>
      {/* insured */}
      <div className="min-w-0">
        <div className="text-[14px] font-semibold leading-snug text-ink group-hover:text-forest">{s.insuredName}</div>
        <div className="mt-0.5 truncate text-[12px] text-muted">
          {s.brokerName} · {s.broker.contactName}
        </div>
      </div>
      {/* coverage */}
      <div className="min-w-0 text-[12px] leading-snug text-ink-2">
        {s.lineOfBusiness
          .replace(/Commercial Property/g, "Property")
          .replace(/Commercial General Liability/g, "General Liability")
          .replace(/Liquor Liability/g, "Liquor")}
      </div>
      {/* TIV */}
      <div className="text-[12.5px] font-medium tabular-nums text-ink lg:text-right">{fmtMoney(s.tiv, { compact: true })}</div>
      {/* first read */}
      <div className="flex flex-wrap items-center gap-1.5">
        {rec && recMeta ? (
          <>
            <Chip tone={recMeta.tone as any}>{recommendationLabel(rec.outcome, rec.authority)}</Chip>
            {rec.outcome === "refer" && rec.authority !== "underwriter" ? (
              <span className="text-[10.5px] text-muted">{AUTHORITY_LABEL[rec.authority]}</span>
            ) : null}
            {rec.merits === "decline" && rec.outcome === "refer" ? null : null}
          </>
        ) : (
          <Chip tone="outline">Not run yet</Chip>
        )}
      </div>
      {/* status */}
      <div>
        {s.status === "decided" && decision ? (
          <>
            <Chip tone={decision.outcome === "quote" ? "emerald" : "red"}>{decision.outcome === "quote" ? "Quoted" : "Declined"}</Chip>
            <div className="mt-1 text-[11px] text-muted">
              {decision.decidedByName} · {timeAgo(decision.decidedAt, now)}
            </div>
          </>
        ) : s.status === "referred" ? (
          <>
            <Chip tone="violet">Referred</Chip>
            <div className="mt-1 text-[11px] text-muted">with {owner ? owner.name : "Senior Underwriting"}</div>
          </>
        ) : s.status === "needs_info" ? (
          <>
            <Chip tone="amber">{status.label}</Chip>
            <div className="mt-1 text-[11px] text-muted">
              {s.followup?.status === "draft" ? "Request draft ready" : s.followup?.status === "sent" ? "Request sent to broker" : "Waiting on broker"}
            </div>
          </>
        ) : s.status === "new" ? (
          <>
            <Chip tone="sky">New</Chip>
            <div className="mt-1 text-[11px] text-muted">First read not run</div>
          </>
        ) : (
          <>
            <Chip tone={canDecideNow && isMine ? "forest" : "neutral"}>{status.label}</Chip>
            <div className={cn("mt-1 flex items-center gap-1.5 text-[11px]", sla.tone === "late" ? "text-red" : sla.tone === "warn" ? "text-amber" : "text-muted")}>
              <span className={cn("h-1.5 w-1.5 rounded-full", sla.tone === "late" ? "bg-red" : sla.tone === "warn" ? "bg-amber" : "bg-emerald")} />
              {sla.dayOf} · {sla.label}
            </div>
          </>
        )}
      </div>
      {/* owner */}
      <div className="flex items-center justify-end gap-2">
        {owner ? <Avatar user={owner} size={24} /> : null}
        <ArrowRight size={15} className="text-line-2 transition-all group-hover:translate-x-0.5 group-hover:text-forest" />
      </div>
    </button>
  );
}
