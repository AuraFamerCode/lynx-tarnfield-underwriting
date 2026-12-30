/**
 * Runs the real agent pipeline over the fictional sample submissions and writes src/data/seed.json.
 *
 * Usage:
 *   npm run seed                     # full seed (skips TS-26-0150 — left as a fresh intake for live runs)
 *   npx tsx scripts/seed.ts --only TS-26-0141 --out /tmp/preview.json
 */
import fs from "node:fs";
import path from "node:path";
import { runPipeline, templateBrokerReply } from "../src/lib/agents/pipeline";
import { parseUploadedDocument, guessDocType, titleForDocType } from "../src/lib/documents";
import { appendChained, newId } from "../src/lib/hash";
import { USER_BY_ID } from "../src/lib/users";
import { AUTHORITY_LABEL, AUTHORITY_ORDER, AUTHORITY_LIMITS, roleAuthority } from "../src/lib/appetite";
import { fmtDateTime, fmtMoney } from "../src/lib/format";
import type {
  AuditEvent,
  BrokerEmail,
  Decision,
  DecisionOutcome,
  Recommendation,
  Submission,
  SubmissionDocument,
} from "../src/lib/types";

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "sample-manifest.json"), "utf8"));

type ManifestDoc = { id: string; title: string; filename: string; docType: string; mime: string; path: string; sha256: string };

function mimeFor(filename: string): string {
  if (filename.endsWith(".pdf")) return "application/pdf";
  if (filename.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return "text/plain";
}

async function loadDocuments(ref: string, docs: ManifestDoc[], receivedAt: string): Promise<SubmissionDocument[]> {
  const out: SubmissionDocument[] = [];
  for (const d of docs) {
    const filePath = path.join(PUBLIC, d.path.replace(/^\//, ""));
    const buffer = fs.readFileSync(filePath);
    const parsed = await parseUploadedDocument(d.filename, mimeFor(d.filename), buffer, d.docType as SubmissionDocument["docType"]);
    out.push({
      id: d.id,
      title: d.title || titleForDocType(parsed.docType, d.filename),
      filename: d.filename,
      docType: parsed.docType,
      mime: mimeFor(d.filename),
      receivedAt,
      pageCount: parsed.pageCount,
      size: parsed.size,
      sha256: parsed.sha256,
      text: parsed.text,
      table: parsed.table,
      originalUrl: d.path,
    });
  }
  return out;
}

function computeAgreed(outcome: DecisionOutcome, rec: Recommendation, userAuthority: "underwriter" | "senior" | "cuo"): boolean {
  if (outcome === "refer" && rec.outcome === "refer") return true;
  if (rec.expectedIfAccepted && outcome === rec.expectedIfAccepted && AUTHORITY_ORDER[userAuthority] >= AUTHORITY_ORDER[rec.authority]) return true;
  return false;
}

async function applySeedDecision(args: {
  submission: Submission;
  userId: string;
  outcome: DecisionOutcome;
  rationale: string;
  conditions: string[];
  quotedPremium?: number | null;
  decidedAt: string;
  referredToRole?: "senior" | "cuo";
  sendBrokerEmail?: boolean;
  overrideOfDecline?: boolean;
}): Promise<Submission> {
  const { submission, userId, outcome, rationale, conditions, decidedAt } = args;
  const user = USER_BY_ID[userId];
  const rec = submission.recommendation!;
  const userAuth = roleAuthority(user.role)!;
  const requiredAuthority = args.overrideOfDecline ? "senior" : rec.authority;
  const withinAuthority = outcome === "refer" || AUTHORITY_ORDER[userAuth] >= AUTHORITY_ORDER[requiredAuthority];
  const agreed = args.overrideOfDecline ? false : computeAgreed(outcome, rec, userAuth);
  const decision: Decision = {
    id: newId("dec"),
    outcome,
    rationale,
    conditions,
    decidedById: user.id,
    decidedByName: user.name,
    decidedByRole: user.role,
    decidedByTitle: user.title,
    decidedAt,
    userAuthority: userAuth,
    requiredAuthority,
    withinAuthority,
    agreedWithRecommendation: agreed,
    recommendationOutcome: rec.outcome,
    override: !agreed,
    referredToRole: args.referredToRole,
    quotedPremium: args.quotedPremium ?? null,
  };

  let events = submission.events;
  events = await appendChained(events, {
    id: newId("evt"),
    at: decidedAt,
    actor: { kind: "human", name: user.name, role: user.title, userId: user.id },
    action: "decision.recorded",
    summary: `Decision recorded: ${outcome.toUpperCase()} — ${agreed ? "agreed with first read" : "override of first read"}`,
    detail: rationale,
    meta: {
      decisionId: decision.id,
      outcome,
      recommendationOutcome: rec.outcome,
      agreement: agreed ? "agreed" : "override",
      authorityRequired: requiredAuthority,
      authorityHeld: userAuth,
      withinAuthority,
      conditions,
      quotedPremium: decision.quotedPremium,
      referredToRole: args.referredToRole ?? null,
    },
  });

  let brokerEmail: BrokerEmail | undefined;
  if (args.sendBrokerEmail) {
    const draft = templateBrokerReply({
      insuredName: submission.insuredName,
      ref: submission.ref,
      brokerContact: submission.broker.contactName,
      outcome,
      rationale,
      conditions,
      quotedPremium: decision.quotedPremium ?? null,
      effectiveDate: submission.extracted?.application.request.effective_date ?? null,
      underwriterName: user.name,
      underwriterTitle: user.title,
    });
    const sentAt = new Date(new Date(decidedAt).getTime() + 12 * 60 * 1000).toISOString();
    brokerEmail = { subject: draft.subject, body: draft.body, status: "sent", sentAt };
    decision.brokerEmail = brokerEmail;
    events = await appendChained(events, {
      id: newId("evt"),
      at: sentAt,
      actor: { kind: "human", name: user.name, role: user.title, userId: user.id },
      action: "broker.email_sent",
      summary: `Broker response sent to ${submission.broker.contactName} (${submission.broker.agency})`,
      detail: draft.subject,
      meta: { decisionId: decision.id, outcome },
    });
  }

  if (outcome === "refer" && args.referredToRole) {
    const target = args.referredToRole === "cuo" ? USER_BY_ID["u_elena"] : USER_BY_ID["u_priya"];
    events = await appendChained(events, {
      id: newId("evt"),
      at: new Date(new Date(decidedAt).getTime() + 60 * 1000).toISOString(),
      actor: { kind: "system", name: "Underwriting Desk" },
      action: "referral.assigned",
      summary: `Referred to ${target.name}, ${target.title}`,
      meta: { referredToId: target.id, authority: args.referredToRole },
    });
  }

  const status: Submission["status"] = outcome === "refer" ? "referred" : "decided";
  const assigneeId = outcome === "refer" ? (args.referredToRole === "cuo" ? "u_elena" : "u_priya") : userId;
  return { ...submission, status, assigneeId, decisions: [decision], events };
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
      const dur = Math.max(1200, run.durationMs || 2000);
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

async function processOne(m: any, now: number, only: string | null): Promise<Submission> {
  const isFresh = m.ref === "TS-26-0150" && !only;
  const receivedAt = new Date(now - m.received_offset_min * 60 * 1000).toISOString();
  console.log(`\n=== ${m.ref} (${m.key}) ${isFresh ? "[fresh — no agents run]" : ""}`);
  const docs = await loadDocuments(m.ref, m.documents, receivedAt);
  let submission: Submission;

  if (isFresh) {
    const appDoc = docs.find((d) => d.docType === "application");
    const appText = appDoc?.text || "";
    const legalName = /Named Insured\s+([^\n]+)/.exec(appText)?.[1]?.trim() || m.email.subject.split("—")[0].trim();
    const tivMatch = /Total Insured Value \(as stated\)\s+\$?([\d,]+)/.exec(appText);
    const tiv = tivMatch ? Number(tivMatch[1].replace(/,/g, "")) : null;
    const linesMatch = /Lines of Business\s+([^\n]+)/.exec(appText);
    let events: AuditEvent[] = [];
    events = await appendChained(events, {
      id: newId("evt"),
      at: receivedAt,
      actor: { kind: "broker", name: m.broker.contactName, role: m.broker.agency },
      action: "submission.received",
      summary: `Submission received from ${m.broker.agency} with ${docs.length} document(s)`,
      detail: m.email.subject,
      meta: { ref: m.ref, documents: docs.map((d: SubmissionDocument) => ({ id: d.id, filename: d.filename, sha256: d.sha256 })) },
    });
    submission = {
      id: newId("sub"),
      ref: m.ref,
      receivedAt,
      status: "new",
      priority: "normal",
      email: { fromName: m.email.fromName, fromEmail: m.email.fromEmail, to: m.email.to, subject: m.email.subject, body: m.email.body, receivedAt },
      broker: m.broker,
      documents: docs,
      agentRuns: [],
      facts: [],
      extracted: null,
      index: null,
      reconcile: null,
      risk: null,
      recommendation: null,
      followup: null,
      decisions: [],
      events,
      assigneeId: "u_maya",
      insuredName: legalName,
      lineOfBusiness: linesMatch?.[1]?.trim() || "Commercial Property; Commercial General Liability",
      tiv,
      brokerName: m.broker.agency,
      preparedAt: undefined,
      runError: null,
    };
  } else {
    submission = await runPipeline({
      ref: m.ref,
      receivedAt,
      email: { fromName: m.email.fromName, fromEmail: m.email.fromEmail, to: m.email.to, subject: m.email.subject, body: m.email.body },
      broker: m.broker,
      documents: docs,
    });
    submission = await rebaseTimeline(submission);
    console.log(
      `   → ${submission.recommendation?.outcome} (${submission.recommendation?.authority}) · ${submission.recommendation?.headline} · gaps ${submission.reconcile?.gaps.length} · conflicts ${submission.reconcile?.conflicts.length}`
    );
    console.log(`   triggered: ${submission.risk?.rule_results.filter((r) => r.triggered).map((r) => r.ruleId).join(", ") || "none"}`);
    // Print agent rule results for review when running a single submission
    if (only) {
      console.log(JSON.stringify({ risk: submission.risk, reconcile: submission.reconcile, recommendation: submission.recommendation }, null, 2).slice(0, 12000));
    }

    const rec = submission.recommendation!;
    const t = (mins: number) => new Date(new Date(receivedAt).getTime() + mins * 60 * 1000).toISOString();
    if (m.ref === "TS-26-0141") {
      submission = await applySeedDecision({
        submission,
        userId: "u_jordan",
        outcome: "quote",
        rationale:
          "Clean 8-store retail schedule: masonry non-combustible, sprinklered, no coastal wind exposure, one closed GL claim below $15k, and financials reconcile to the application. TIV $18.4M is within my authority. Quoted at $64,450 with the guide deductibles.",
        conditions: [
          "Property deductible $25,000 AWP; GL deductible $2,500 each claim",
          "Standard property and GL forms; no wind or flood coverage included",
          "Binding subject to signed application and confirmation of values at binding",
        ],
        quotedPremium: rec.premium.total,
        decidedAt: t(60 * 26),
        sendBrokerEmail: true,
      });
    }
    if (m.ref === "TS-26-0142") {
      submission = await applySeedDecision({
        submission,
        userId: "u_jordan",
        outcome: "refer",
        rationale:
          "File is complete and within my premium authority, but two GL claims in 36 months and liquor liability at all five locations are senior referral triggers. I recommend quoting with a $5,000 GL deductible, $1M liquor limit and updated hood suppression certificates.",
        conditions: [
          "GL deductible $5,000 each claim (up from $0)",
          "Liquor liability included at $1,000,000 each common cause / $1,000,000 aggregate",
          "Updated hood suppression inspection certificates for all five locations prior to binding",
        ],
        decidedAt: t(60 * 20),
        referredToRole: "senior",
      });
    }
    if (m.ref === "TS-26-0148") {
      submission = await applySeedDecision({
        submission,
        userId: "u_priya",
        outcome: "quote",
        rationale:
          "Accepted senior referral. Liquor service and a 320-person assembly occupancy are manageable with conditions: $1M liquor liability, security staffing for events above 250 guests, $2,500 GL deductible and $10,000 property deductible. One closed GL claim in 36 months. Quoted at $22,890.",
        conditions: [
          "Liquor liability $1,000,000 each common cause / $1,000,000 aggregate",
          "Security staffing required for events above 250 guests; event certificates maintained",
          "GL deductible $2,500 each claim; property deductible $10,000 AWP",
          "Kitchen hood suppression inspection current; no standing-room or nightclub format",
        ],
        quotedPremium: rec.premium.total,
        decidedAt: t(60 * 48),
        sendBrokerEmail: true,
      });
    }
    if (m.ref === "TS-26-0149") {
      submission = await applySeedDecision({
        submission,
        userId: "u_priya",
        outcome: "quote",
        rationale:
          "Override of the first-read decline. Reviewed the brewing process with the broker: 15-barrel brewhouse, no canning line, self-hauled kegs only (under 10% of revenue), and both prior declines were class-based with no loss experience. Accepted as an appetite exception within senior authority subject to conditions.",
        conditions: [
          "No packaged distribution or canning without written consent",
          "GL deductible $2,500; property deductible $10,000 AWP",
          "Equipment breakdown endorsement included (brewhouse and glycol systems)",
          "Liquor liability added at $1,000,000 / $1,000,000 prior to binding (taproom service)",
        ],
        quotedPremium: rec.premium.total,
        decidedAt: t(60 * 50),
        sendBrokerEmail: true,
        overrideOfDecline: true,
      });
    }
  }
  return submission;
}

async function main() {
  const args = process.argv.slice(2);
  let only: string | null = null;
  let outPath = path.join(ROOT, "src", "data", "seed.json");
  let concurrency = 2;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--only") only = args[i + 1];
    if (args[i] === "--out") outPath = args[i + 1];
    if (args[i] === "--concurrency") concurrency = Math.max(1, Number(args[i + 1]) || 1);
  }
  const now = Date.now();
  const manifest = (MANIFEST.submissions as any[]).filter((m) => (only ? m.ref === only : true));
  const results: (Submission | null)[] = new Array(manifest.length).fill(null);
  let cursor = 0;
  let failed: unknown = null;
  async function worker() {
    while (true) {
      if (failed) return;
      const idx = cursor++;
      if (idx >= manifest.length) return;
      try {
        results[idx] = await processOne(manifest[idx], now, only);
      } catch (e) {
        failed = e;
        throw e;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, manifest.length) }, () => worker()));
  const submissions = results.filter((x): x is Submission => !!x);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), submissions }, null, 2));
  console.log(`\nWrote ${outPath} with ${submissions.length} submission(s)`);
  console.log(`Total time: ${((Date.now() - now) / 1000).toFixed(1)}s`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
