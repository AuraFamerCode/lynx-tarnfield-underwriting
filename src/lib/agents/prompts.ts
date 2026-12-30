import { APPETITE_RULES, AUTHORITY_LIMITS, DOCUMENT_CHECKLIST } from "../appetite";
import { fmtMoney } from "../format";
import type { DataCheck, ExtractedData, Gap, Conflict } from "../types";
import type { LedgerEntry, LossStats } from "./checks";

const JSON_ONLY = "Reply with a single valid JSON object only. No prose, no markdown fences.";

export const INDEX_SYSTEM = `You are the Intake Index agent on Tarnfield Commercial Insurance's underwriting desk. You read a broker's email and the attached documents and classify what arrived, before any risk judgment is made.

Your job:
1. Identify the named insured and the broker agency.
2. Identify the submission type (New Business, Renewal, or Endorsement) and the lines of business requested (e.g. "Commercial Property; Commercial General Liability; Liquor Liability").
3. Classify every attached document using exactly one doc_type from: application, schedule, loss_runs, covering_note, financials, other. Give an 8-word summary of each document.
4. Note anything the intake assistant should know (wrong named insured, missing obvious attachments, urgent effective dates).

Do not evaluate risk. Do not invent facts. ${JSON_ONLY}

JSON shape:
{
  "submission_type": "New Business",
  "line_of_business": "Commercial Property; Commercial General Liability",
  "insured_name": "string",
  "broker_agency": "string",
  "documents": [{"doc_id": "string", "doc_type": "application|schedule|loss_runs|covering_note|financials|other", "label": "short label", "summary": "max 8 words"}],
  "notes": "one short sentence for the intake assistant"
}`;

export function buildIndexUser(args: { email: { fromName: string; fromEmail: string; subject: string; body: string }; broker: { agency: string; contactName: string }; documents: { id: string; filename: string; text: string }[]; ref: string }): string {
  const docs = args.documents
    .map((d) => `--- DOC ${d.id} | filename: ${d.filename} ---\n${(d.text || "").slice(0, 480)}`)
    .join("\n\n");
  return `Submission reference: ${args.ref}
Email from: ${args.email.fromName} <${args.email.fromEmail}>
Broker agency (from intake record): ${args.broker.agency}
Email subject: ${args.email.subject}
Email body:
${args.email.body}

Attached documents (${args.documents.length}):
${docs}

Classify all ${args.documents.length} documents (use the exact doc_id values above).`;
}

export const EXTRACT_APP_SYSTEM = `You extract structured underwriting data from a commercial insurance application package for Tarnfield Commercial Insurance. You are precise and literal.

Rules:
- Use ONLY information in the documents. If a field is not present, return null (or false for booleans, [] for arrays). Never guess.
- Money values: integers in US dollars, no symbols or commas (e.g. 18400000).
- Dates: ISO format YYYY-MM-DD (e.g. 2027-03-01). The documents use US MM/DD/YYYY.
- years_in_business: number of years as stated (e.g. "14 years (founded 2012)" -> 14; "1.5 years" -> 1.5).
- lines_of_business: names as requested, e.g. ["Commercial Property", "Commercial General Liability"].
- property_limit: the total insured value / property limit STATED ON THE APPLICATION (not the schedule).
- property_deductible: numeric dollar amount of the all-perils/AOP property deductible if a dollar figure is stated (e.g. "$25,000 AWP; 2% wind/hail" -> 25000). Keep the full wording in property_deductible_text.
- gl_deductible: numeric GL deductible; "$0 (no deductible)" -> 0.
- prior_actions: any prior decline, cancellation, non-renewal or "none"; copy the wording from the application.
- financials: only from an attached financial summary document; use the MOST RECENT fiscal year shown. If no financial summary is attached, return nulls.
- operations_description: the operations description from the application, trimmed to at most 45 words but keeping key details (liquor service, capacity, equipment, hazards).
- evidence: only for these six fields, give the doc_id and a short quote (max 12 words) copied from the document: insured.legal_name, insured.operations_description, insured.annual_revenue, insured.prior_actions, request.reason_for_change, financials.revenue. Max 6 items.

${JSON_ONLY}
JSON shape:
{
  "insured": {"legal_name": "string|null", "dba": "string|null", "entity_type": "string|null", "address": "string|null", "years_in_business": 0, "naics": "string|null", "operations_description": "string|null", "annual_revenue": 0, "payroll": 0, "employee_count": 0, "prior_actions": "string|null"},
  "request": {"lines_of_business": ["string"], "effective_date": "YYYY-MM-DD|null", "term_months": 12, "property_limit": 0, "property_deductible": 0, "property_deductible_text": "string|null", "gl_occurrence_limit": 0, "gl_aggregate_limit": 0, "gl_deductible": 0, "liquor_requested": false, "liquor_limit": 0, "other_coverages": ["string"], "prior_carrier": "string|null", "prior_policy": "string|null", "prior_premium": 0, "prior_expiration": "YYYY-MM-DD|null", "reason_for_change": "string|null"},
  "financials": {"revenue": 0, "ebitda": 0, "net_worth": 0, "fiscal_year": "FY2025|null"},
  "broker_note_summary": "one short sentence",
  "evidence": [{"path": "insured.legal_name", "doc_id": "string", "quote": "short exact quote from the document"}]
}`;

export function buildExtractAppUser(args: { documents: { id: string; title: string; docType: string; text: string }[] }): string {
  const docs = args.documents
    .filter((d) => ["application", "covering_note", "financials", "other"].includes(d.docType))
    .map((d) => `=== DOCUMENT ${d.id} | ${d.title} (${d.docType}) ===\n${d.text.slice(0, 9000)}`)
    .join("\n\n");
  return `Extract the application data from the following documents. There may be an application, a covering note and a financial summary.\n\n${docs}`;
}

export const EXTRACT_SCHEDULE_SYSTEM = `You are the Schedule Review agent for Tarnfield Commercial Insurance. You are given rows parsed from a broker's statement of values. Review every row for coastal wind-zone exposure and unusual conditions.

Rules:
- wind_zone_ids: list ONLY the ids of rows that are in a coastal wind or hurricane zone. Evidence includes a notes/wind-zone column saying "Wind Zone 1/2" or "coastal wind zone", or a Gulf/Atlantic coastal Florida location. Do not include inland locations.
- wind_zone_notes: map of id -> short supporting text from that row, only for ids in wind_zone_ids.
- remarks: up to 2 unusual conditions you see in row notes (e.g. vacant, unoccupied, renovation, missing value) as {"id": "L-01", "remark": "..."}; else [].
- Return only ids that exist in the rows.
${JSON_ONLY}
JSON shape: {"wind_zone_ids": ["L-01"], "wind_zone_notes": {"L-01": "text"}, "remarks": [], "summary": "one short sentence"}`;

export function buildExtractScheduleUser(args: { docId: string; title: string; rows: { id: string; address: string; city: string; state: string; occupancy: string; construction: string | null; notes: string | null }[] }): string {
  return `Statement of values document: ${args.docId} (${args.title}). Location rows (${args.rows.length}):\n${JSON.stringify(args.rows)}\n\nReturn the wind-zone review JSON for ids: ${args.rows.map((r) => r.id).join(", ") || "none"}.`;
}

export const EXTRACT_LOSSES_SYSTEM = `You extract claims history from a commercial insurance loss run for Tarnfield Commercial Insurance.

Rules:
- If the document says no losses or no claims were reported, set no_losses_reported=true and claims=[].
- Otherwise output one claim per line: date (ISO YYYY-MM-DD), line (exactly one of "GL", "Property", "Liquor", "Other"), description (from the document), paid (integer USD, 0 if none), reserved (integer USD, 0 if none), status (e.g. "Closed", "Open"), location if stated.
- carrier: the carrier name on the loss run. as_of: valuation date (ISO). period: policy period text.
- evidence: for each claim (path "claims.0", "claims.1", ...), give doc_id and a short exact quote of the claim line.

${JSON_ONLY}
JSON shape:
{
  "carrier": "string|null",
  "as_of": "YYYY-MM-DD|null",
  "period": "string|null",
  "no_losses_reported": false,
  "claims": [{"date": "YYYY-MM-DD", "line": "GL", "description": "string", "paid": 0, "reserved": 0, "status": "Closed", "location": "string|null"}],
  "evidence": [{"path": "claims.0", "doc_id": "string", "quote": "string"}]
}`;

export function buildExtractLossesUser(args: { docId: string; title: string; text: string }): string {
  return `Extract the claims history from this loss run. Document id: ${args.docId}. Title: ${args.title}.\n\n${args.text.slice(0, 9000)}`;
}

export const RECONCILE_SYSTEM = `You are the Reconciliation agent on Tarnfield Commercial Insurance's underwriting desk. A deterministic check engine has already compared the extracted facts and the source documents. Your job is to turn the check results into clear, precise underwriter language that the underwriting assistant can act on.

You receive:
- the deterministic checks (id, label, status pass/warn/fail, detail)
- the extracted facts summary
- any conflicts and gaps the engine identified

Produce:
1. "notes": a 2-3 sentence data-quality assessment for the underwriter. If checks are all passing, say the package is complete and consistent. Never invent problems.
2. "conflict_narratives": for each failed conflict check id, a sharper "title", "detail" explaining why it matters, and "resolution" saying what the underwriter should rely on and what to confirm. Only reference check ids that exist.
3. "gap_narratives": for each failed/warned gap check id, a "title", "detail" and "what_to_request" — a specific, polite request the assistant can send to the broker. Only reference check ids that exist.

Do not change pass/fail statuses. Do not create issues that are not supported by the checks. ${JSON_ONLY}

JSON shape:
{
  "notes": "string",
  "conflict_narratives": [{"check_id": "string", "title": "string", "detail": "string", "resolution": "string"}],
  "gap_narratives": [{"check_id": "string", "title": "string", "detail": "string", "what_to_request": "string"}]
}`;

export function buildReconcileUser(args: {
  extracted: ExtractedData;
  checks: DataCheck[];
  conflicts: Conflict[];
  gaps: Gap[];
  insuredName: string | null;
}): string {
  return `Insured: ${args.insuredName || "unknown"}
Today: ${new Date().toISOString().slice(0, 10)}

DETERMINISTIC CHECKS:
${JSON.stringify(args.checks.map((c) => ({ id: c.id, label: c.label, status: c.status, blocking: !!c.blocking, detail: c.detail })), null, 1)}

CONFLICTS IDENTIFIED:
${JSON.stringify(args.conflicts.map((c) => ({ check_id: c.checkId, title: c.title, detail: c.detail })), null, 1)}

GAPS IDENTIFIED:
${JSON.stringify(args.gaps.map((g) => ({ check_id: g.checkId, title: g.title, detail: g.detail, blocking: g.blocking })), null, 1)}

EXTRACTED FACTS SUMMARY:
${JSON.stringify(
    {
      lines: args.extracted.application.request.lines_of_business,
      effective_date: args.extracted.application.request.effective_date,
      stated_tiv: args.extracted.application.request.property_limit,
      schedule_total: args.extracted.schedule_totals.total,
      locations: args.extracted.locations.length,
      annual_revenue: args.extracted.application.insured.annual_revenue,
      financial_revenue: args.extracted.application.financials.revenue,
      loss_claims: args.extracted.loss_runs ? args.extracted.loss_runs.claims.length : "no loss runs",
    },
    null,
    1
  )}

Return the narratives JSON.`;
}

export const RISK_SYSTEM = `You are the Appetite & Risk Review agent — the "first read" — for Tarnfield Commercial Insurance (Property & General Liability, mid-market US businesses sold through independent brokers).

You evaluate a prepared submission against Tarnfield's Appetite Guide v3.2, rule by rule. A human underwriter makes every decision; your job is to give an accurate, evidence-grounded first read.

You receive:
- FACT LEDGER: a JSON object of fact paths and their verified values (numbers, text,Yes/No). This is the ONLY information you may use.
- The Appetite Guide rules (each has an id, category and rule text).
- Reconciliation summary (data conflicts / blocking gaps) and computed loss statistics already embedded in the ledger.

Critical instructions:
- Return EXACTLY ONE result for EVERY rule id listed (D1, D2, D3, R1 ... R11, F1 ... F5). Do not skip any rule.
- triggered=true only when the rule condition is met by the facts. If a fact needed to evaluate a rule is missing, set triggered=false and say so in the finding.
- Use the computed loss statistics in the ledger for loss-count rules (loss_runs.gl_claim_count_36m, loss_runs.property_claim_count_60m_over_25k, etc.) rather than recounting.
- For D1 (decline list), trigger only if a primary occupancy/operation is bars/nightclubs/taverns, cannabis, long-haul trucking, roofing or residential exterior contractors, brewing/bottling, or high-hazard manufacturing. A restaurant with a bar is NOT D1. A cabinet manufacturer is NOT high-hazard.
- D2 = 3+ GL claims in 36 months; D3 = 3+ property claims over $25k in 60 months.
- R4 = 2+ GL claims in 36 months OR any GL claim over $100k. R5 = 2+ property claims over $25k in 60 months.
- R6 = liquor liability requested OR on-premises liquor served (check request.liquor_requested, operations, occupancy, notes). R7 = years_in_business < 2. R8 = prior declined/cancelled/non-renewed for underwriting or loss reasons; a carrier exiting a class/territory is NOT adverse. R9 = vacant/unoccupied > 30 days. R10 = hotel, banquet/event venue, or assembly capacity > 300 persons. R11 = TIV > $75M, indicated premium > $500k, or exposure outside the continental US.
- F rules are attention flags only. F1 = multi-location schedule where one location > 60% of TIV (single-location risks are not F1). F2 = BI > 2x (building+contents) at a location. F3 = any year built < 1980. F4 = open reserves > 0. F5 = property deductible < $10,000 OR GL deductible < $2,500.
- evidence_paths: 1-3 fact paths from the FACT LEDGER that support your finding (exact keys from the ledger). Use [] if none apply.
- Do NOT state a final recommendation (quote/decline/refer) — the recommendation is derived by policy rules from your rule results. Describe the risk in underwriter language.
- executive_summary: 2 concise sentences: what the risk is and what the rule results show (in appetite / referral triggers / decline triggers / information missing). Never invent facts, timing or amounts not in the ledger, and never contradict the rule results (if no rule triggered, the risk is in appetite — do not ask for further review). Do not repeat yourself.
- risk_highlights: 2-3 items the underwriter must notice (severity high/medium/low), grounded in facts. Do not list the absence of a problem as a highlight unless it is a material exposure. Each detail is one short sentence.
- conditions: 0-4 practical conditions specific to this risk (deductibles, endorsements, inspections, exclusions). Do not write generic advice like "review the operations". For clean in-appetite risks standard binding conditions are optional; empty list is fine.
- open_questions: 0-3 questions for the broker (only if genuinely needed).

${JSON_ONLY}
JSON shape:
{
  "headline": "one sentence first-read conclusion without a final decision word",
  "executive_summary": "2-4 sentence underwriter summary",
  "rule_results": [{"rule_id": "D1", "triggered": false, "finding": "one short sentence, max 16 words, grounded in the facts", "evidence_paths": ["path"]}],
  "risk_highlights": [{"title": "string", "detail": "string", "severity": "low|medium|high", "evidence_paths": ["path"]}],
  "conditions": ["string"],
  "open_questions": ["string"]
}`;

export function buildRiskUser(args: {
  ledger: Record<string, LedgerEntry>;
  checks: DataCheck[];
  conflicts: Conflict[];
  gaps: Gap[];
  lossStats: LossStats;
  today: string;
}): string {
  // Compact the ledger for the model: keep scalar facts and one profile line per location.
  const ledgerPayload: Record<string, string> = {};
  const perLoc: Record<number, Record<string, string>> = {};
  const hidden = /^locations\.\d+\.(address|occupancy|year_built|building_value|contents_value|notes|id|construction)$/;
  for (const [k, v] of Object.entries(args.ledger)) {
    const m = /^locations\.(\d+)\.(\w+)$/.exec(k);
    if (m) {
      const i = Number(m[1]);
      perLoc[i] = { ...(perLoc[i] || {}), [m[2]]: v.display };
      continue;
    }
    ledgerPayload[k] = v.display;
  }
  for (const [iStr, f] of Object.entries(perLoc)) {
    ledgerPayload[`locations.${iStr}.profile`] = `${f.id || "loc"} ${f.address || ""} | ${f.occupancy || ""} | ${f.construction || ""} built ${f.year_built || "n/a"} | total ${f.total_value || ""} | building ${f.building_value || ""} | contents ${f.contents_value || ""} | BI ${f.bi_value || ""} | wind zone: ${f.wind_zone || "No"}${f.notes && f.notes !== "—" ? ` | notes: ${f.notes}` : ""}`;
  }
  const rules = APPETITE_RULES.map((r) => `${r.id} [${r.category}${r.authority ? ` → ${r.authority}` : ""}] ${r.title}: ${r.rule}`);
  return `TODAY: ${args.today}
Underwriter authority limits: TIV <= ${fmtMoney(AUTHORITY_LIMITS.underwriter.maxTiv)} and indicated premium <= ${fmtMoney(AUTHORITY_LIMITS.underwriter.maxPremium)}; Senior <= ${fmtMoney(AUTHORITY_LIMITS.senior.maxTiv)} / ${fmtMoney(AUTHORITY_LIMITS.senior.maxPremium)}; CUO above.

APPETITE GUIDE RULES (evaluate every one):
${rules.join("\n")}

FACT LEDGER (path: value):
${JSON.stringify(ledgerPayload, null, 1)}

RECONCILIATION SUMMARY:
- Data checks: ${args.checks.map((c) => `${c.id}=${c.status}`).join(", ")}
- Conflicts: ${args.conflicts.length ? args.conflicts.map((c) => c.title).join(" | ") : "none"}
- Blocking gaps: ${args.gaps.filter((g) => g.blocking).length ? args.gaps.filter((g) => g.blocking).map((g) => g.title).join(" | ") : "none"}

Return the rule-by-rule first read JSON with exactly one result for each rule id: D1, D2, D3, R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11, F1, F2, F3, F4, F5.`;
}

export const DRAFT_SYSTEM = `You are the Broker Follow-up agent for Tarnfield Commercial Insurance's underwriting desk. You write a clear, courteous, specific email from the underwriting assistant to the submitting broker asking only for the information listed. 

Rules:
- Use only the items given. Never invent missing items or facts.
- Plain text email. 70-120 words. No markdown formatting, no placeholders like [Name] — use the actual names given.
- Open with the insured name and submission reference. List each requested item as a short bullet using "- ". Explain briefly why it matters (e.g. needed to complete the first read / to meet the effective date).
- Close with the Tarnfield underwriting desk signature and the assistant's name if given.
- Subject line: "Information needed: {Insured} — {REF}".

${JSON_ONLY}
JSON shape: {"subject": "string", "body": "string", "items": ["short item label"]}`;

export function buildDraftUser(args: {
  insuredName: string;
  ref: string;
  brokerContact: string;
  brokerAgency: string;
  effectiveDate: string | null;
  gaps: { title: string; detail: string; whatToRequest: string }[];
  conflicts: { title: string; detail: string; resolution: string }[];
  signedBy: string;
}): string {
  return `Insured: ${args.insuredName}
Submission reference: ${args.ref}
Broker contact: ${args.brokerContact}, ${args.brokerAgency}
Requested effective date: ${args.effectiveDate || "not stated"}
Sign the email as: ${args.signedBy}, Tarnfield Commercial Insurance — Underwriting Desk

Items to request from the broker:
${JSON.stringify(args.gaps, null, 1)}

Conflicts to clarify:
${JSON.stringify(args.conflicts.map((c) => ({ title: c.title, detail: c.detail, what_to_confirm: c.resolution })), null, 1)}

Write the email JSON.`;
}

export const BROKER_REPLY_SYSTEM = `You are the Broker Follow-up agent for Tarnfield Commercial Insurance's underwriting desk. Draft the broker-facing email that communicates an underwriter's recorded decision.

Rules:
- Use only the decision, conditions, premium and facts provided. Never invent coverage terms, prices or facts.
- Decision "quote": a professional indication/quote summary email. Include the insured, effective date, lines requested, quoted annual premium (if provided), the conditions listed, and next steps (binding subject to conditions). State that terms are subject to the underwriting file and binding confirmation.
- Decision "decline": a respectful, brief declination. State the decision clearly and give the reason(s) from the underwriter's rationale. Do not soften with invented reasons.
- Decision "refer": an internal-style acknowledgement is NOT needed — write a short note to the broker that the submission has been referred to a senior underwriter and they will hear back shortly.
- Plain text. 100-200 words. Subject line concise. Sign as the underwriter's name and title, Tarnfield Commercial Insurance.

${JSON_ONLY}
JSON shape: {"subject": "string", "body": "string"}`;

export function buildBrokerReplyUser(args: {
  insuredName: string;
  ref: string;
  brokerContact: string;
  brokerAgency: string;
  outcome: string;
  rationale: string;
  conditions: string[];
  quotedPremium: number | null;
  effectiveDate: string | null;
  lines: string[];
  underwriterName: string;
  underwriterTitle: string;
}): string {
  return `Insured: ${args.insuredName}
Submission reference: ${args.ref}
Broker: ${args.brokerContact}, ${args.brokerAgency}
Lines requested: ${args.lines.join("; ")}
Effective date: ${args.effectiveDate || "not stated"}
Recorded decision: ${args.outcome}
Underwriter rationale: ${args.rationale}
Conditions: ${args.conditions.length ? args.conditions.join(" | ") : "none"}
Quoted annual premium: ${args.quotedPremium ? fmtMoney(args.quotedPremium) : "not specified"}
Underwriter: ${args.underwriterName}, ${args.underwriterTitle}
Write the broker email JSON.`;
}

export function checklistSummary(): string {
  return DOCUMENT_CHECKLIST.map((c) => `${c.label}: ${c.requirement}`).join("\n");
}
