/**
 * Post-processing pass over src/data/seed.json:
 *  - merges re-run submissions (--merge file.json ...)
 *  - restores deterministic conflicts/gaps wording
 *  - rebuilds the first-read narrative, highlights and conditions from verified rule results
 *  - rebuilds the broker follow-up body from the deterministic gap requests
 *  - rebases agent timestamps onto a realistic timeline and re-chains the audit trail
 *
 * Usage: npx tsx scripts/finalize_seed.ts [--merge /tmp/fix-0142.json ...]
 */
import fs from "node:fs";
import path from "node:path";
import {
  buildBriefNarrative,
  buildFactLedger,
  calculateIndicativePremium,
  deriveRecommendation,
  runDeterministicChecks,
} from "../src/lib/agents/checks";
import { computeDataQuality } from "../src/lib/agents/pipeline";
import { AUTHORITY_ORDER, maxAuthority, requiredAuthorityForSize, RULE_BY_ID } from "../src/lib/appetite";
import { appendChained, newId } from "../src/lib/hash";
import type { AuditEvent, Authority, Recommendation, Submission } from "../src/lib/types";

const ROOT = path.resolve(__dirname, "..");
const SEED = path.join(ROOT, "src", "data", "seed.json");

function buildFollowupBody(s: Submission): string {
  const gaps = s.reconcile?.gaps || [];
  const items = gaps.map((g) => `- ${g.whatToRequest}`).join("\n");
  const eff = s.extracted?.application.request.effective_date;
  return `Hi ${s.broker.contactName.split(" ")[0] || "there"},

Thank you for sending the submission for ${s.insuredName} (${s.ref}). We have completed our first pass on the package. To finish the first read, could you please send or confirm the following:

${items}

We need these to keep the file on track for the requested effective date${eff ? ` of ${eff}` : ""}.

Thank you,
Maya Chen
Underwriting Assistant
Tarnfield Commercial Insurance — Underwriting Desk`;
}

async function rebaseTimeline(s: Submission): Promise<Submission> {
  if (s.events.length <= 1) return s;
  const receivedMs = new Date(s.receivedAt).getTime();
  const first = s.events[0];
  let chain: AuditEvent[] = [first];
  let cursor = receivedMs + 9 * 60 * 1000;
  const updatedRuns = s.agentRuns.map((r) => ({ ...r }));
  let i = 0;
  for (const ev of s.events.slice(1)) {
    const isAgentLike = ev.actor.kind === "agent" || ev.action.startsWith("agent.") || ev.action === "first_read.prepared";
    if (!isAgentLike) {
      chain = await appendChained(chain, { id: ev.id, at: ev.at, actor: ev.actor, action: ev.action, summary: ev.summary, detail: ev.detail, meta: ev.meta });
      continue;
    }
    cursor += 18 * 1000 + i * 14 * 1000;
    const at = new Date(cursor).toISOString();
    const meta = { ...(ev.meta || {}) } as Record<string, unknown>;
    const run = updatedRuns.find((r) => r.id === meta.runId);
    if (run) {
      const dur = Math.max(1500, run.durationMs || 2000);
      run.startedAt = new Date(Math.max(receivedMs + 60 * 1000, cursor - dur)).toISOString();
      run.finishedAt = at;
    }
    chain = await appendChained(chain, { id: ev.id, at, actor: ev.actor, action: ev.action, summary: ev.summary, detail: ev.detail, meta });
    i++;
  }
  const preparedAt = chain[chain.length - 1]?.at;
  return {
    ...s,
    events: chain,
    agentRuns: updatedRuns,
    preparedAt,
    recommendation: s.recommendation ? { ...s.recommendation, generatedAt: preparedAt } : s.recommendation,
    followup: s.followup ? { ...s.followup, createdAt: preparedAt } : s.followup,
  };
}

async function finalize(s: Submission): Promise<Submission> {
  if (!s.extracted || !s.recommendation || !s.reconcile || !s.risk) {
    return s;
  }
  const det = runDeterministicChecks(s.extracted, s.documents, s.receivedAt);
  const reconcile = {
    checks: det.checks,
    conflicts: det.conflicts,
    gaps: det.gaps,
    dataQuality: computeDataQuality(det.checks, det.conflicts, det.gaps),
    notes:
      det.conflicts.length || det.gaps.length
        ? `${det.conflicts.length + det.gaps.length} item${det.conflicts.length + det.gaps.length === 1 ? "" : "s"} require attention before a decision — see conflicts and information gaps below.`
        : "The package is complete and internally consistent — application, schedule, loss runs and financials agree.",
  };

  const premium = calculateIndicativePremium(s.extracted, s.documents);
  let authority: Authority = requiredAuthorityForSize(
    Math.max(s.extracted.schedule_totals.total ?? 0, s.extracted.application.request.property_limit ?? 0) || null,
    premium.total
  );
  for (const r of s.risk.rule_results) {
    if (r.triggered && RULE_BY_ID[r.ruleId]?.authority) authority = maxAuthority(authority, RULE_BY_ID[r.ruleId].authority!);
  }

  const brief = buildBriefNarrative({ ruleResults: s.risk.rule_results, reconcile, extracted: s.extracted, premium, authority });
  const risk = {
    ...s.risk,
    executive_summary: brief.executive_summary,
    risk_highlights: brief.risk_highlights,
    conditions: brief.conditions,
    open_questions: [],
  };
  const ledger = buildFactLedger(s.extracted, reconcile, det.lossStats, premium, s.documents);
  const derived = deriveRecommendation({
    risk,
    reconcile,
    extracted: s.extracted,
    premium,
    ledger,
    nowIso: s.recommendation.generatedAt,
  });
  const recommendation: Recommendation = {
    ...derived,
    id: s.recommendation.id,
    generatedAt: s.recommendation.generatedAt,
  };

  const existingBody = s.followup?.body?.trim() || "";
  const looksLikeEmail = existingBody.length >= 80 && /^(hi|hello|dear)\b/i.test(existingBody) && /(tarnfield|regards|sincerely|thank)/i.test(existingBody);
  const followup = s.followup
    ? {
        ...s.followup,
        body: looksLikeEmail ? existingBody : buildFollowupBody({ ...s, reconcile }),
        items: reconcile.gaps.map((g) => g.title),
      }
    : null;

  // A referral is always within the referring underwriter's authority to make.
  const decisions = s.decisions.map((d) => (d.outcome === "refer" && !d.withinAuthority ? { ...d, withinAuthority: true } : d));
  const referIds = new Set(decisions.filter((d) => d.outcome === "refer").map((d) => d.id));
  const events = s.events.map((e) =>
    e.action === "decision.recorded" && e.meta && typeof (e.meta as any).decisionId === "string" && referIds.has((e.meta as any).decisionId)
      ? { ...e, meta: { ...(e.meta as any), withinAuthority: true } }
      : e
  );
  let assigneeId = s.assigneeId ?? null;
  if (s.status === "ready") {
    assigneeId = recommendation.authority === "cuo" ? "u_elena" : recommendation.authority === "senior" ? "u_priya" : "u_jordan";
  } else if (s.status === "needs_info") {
    assigneeId = assigneeId || "u_maya";
  }
  const next: Submission = {
    ...s,
    reconcile,
    risk,
    recommendation,
    followup,
    assigneeId,
    decisions,
    events,
  };
  return rebaseTimeline(next);
}

async function main() {
  const args = process.argv.slice(2);
  const seed = JSON.parse(fs.readFileSync(SEED, "utf8")) as { generatedAt: string; submissions: Submission[] };
  let subs = seed.submissions;
  // merge re-run files
  const merges: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--merge" && args[i + 1]) merges.push(args[i + 1]);
  }
  for (const f of merges) {
    const incoming = JSON.parse(fs.readFileSync(f, "utf8")).submissions as Submission[];
    for (const s of incoming) {
      subs = subs.map((x) => (x.ref === s.ref ? s : x));
      console.log("merged", s.ref);
    }
  }
  const out: Submission[] = [];
  for (const s of subs) {
    out.push(await finalize(s));
    const rec = s.recommendation;
    console.log(
      s.ref,
      "|",
      s.insuredName.slice(0, 30).padEnd(30),
      "|",
      rec ? `${rec.outcome}/${rec.authority}` : "new",
      "| trig:",
      (s.risk?.rule_results || []).filter((r) => r.triggered).map((r) => r.ruleId).join(",") || "-",
      "|",
      s.status
    );
  }
  fs.writeFileSync(SEED, JSON.stringify({ generatedAt: new Date().toISOString(), submissions: out }, null, 2));
  console.log("wrote", SEED, out.length, "submissions");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
