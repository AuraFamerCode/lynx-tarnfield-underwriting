import { APPETITE_VERSION, AUTHORITY_LABEL, RULE_BY_ID, maxAuthority, requiredAuthorityForSize } from "../appetite";
import { fmtMoney } from "../format";
import { appendChained, newId, sha256Hex } from "../hash";
import { llmJson } from "../llm";
import type {
  AgentKey,
  AgentRun,
  AuditEvent,
  Conflict,
  DataCheck,
  EvidenceRef,
  ExtractedApplication,
  ExtractedData,
  ExtractedLocation,
  ExtractedLoss,
  ExtractedLossRuns,
  Followup,
  Gap,
  IndexOutput,
  PipelineEvent,
  Recommendation,
  ReconcileOutput,
  RiskOutput,
  RuleResult,
  Severity,
  Submission,
  SubmissionDocument,
} from "../types";
import {
  buildBriefNarrative,
  buildFactLedger,
  buildDisplayFacts,
  calculateIndicativePremium,
  computeLossStats,
  deriveRecommendation,
  nameCore,
  normalizeRuleResults,
  parseLooseDate,
  runDeterministicChecks,
  scheduleTotalsFromTable,
  type LedgerEntry,
  type LossStats,
} from "./checks";
import {
  DRAFT_SYSTEM,
  EXTRACT_APP_SYSTEM,
  EXTRACT_LOSSES_SYSTEM,
  EXTRACT_SCHEDULE_SYSTEM,
  INDEX_SYSTEM,
  RECONCILE_SYSTEM,
  RISK_SYSTEM,
  buildDraftUser,
  buildExtractAppUser,
  buildExtractLossesUser,
  buildExtractScheduleUser,
  buildIndexUser,
  buildReconcileUser,
  buildRiskUser,
  BROKER_REPLY_SYSTEM,
  buildBrokerReplyUser,
} from "./prompts";

export type PipelineInput = {
  id?: string;
  ref: string;
  receivedAt: string;
  email: { fromName: string; fromEmail: string; to: string; subject: string; body: string };
  broker: { agency: string; contactName: string; email: string; phone: string };
  documents: SubmissionDocument[];
  onEvent?: (e: PipelineEvent) => void;
};

type RawUsage = { tokensIn: number; tokensOut: number; model: string; provider: string };

async function runAgent<T>(args: {
  agent: AgentKey;
  name: string;
  role: string;
  call: () => Promise<{ data: T; usage: RawUsage }>;
  summarize: (data: T) => string;
}): Promise<{ run: AgentRun; data: T | null }> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  try {
    const { data, usage } = await args.call();
    const run: AgentRun = {
      id: newId("run"),
      agent: args.agent,
      name: args.name,
      role: args.role,
      status: "done",
      model: usage.model,
      provider: usage.provider,
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t0,
      tokensIn: usage.tokensIn,
      tokensOut: usage.tokensOut,
      summary: args.summarize(data),
      output: data,
    };
    return { run, data };
  } catch (e) {
    const run: AgentRun = {
      id: newId("run"),
      agent: args.agent,
      name: args.name,
      role: args.role,
      status: "failed",
      model: "—",
      provider: "—",
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t0,
      tokensIn: 0,
      tokensOut: 0,
      summary: "Agent call failed",
      output: null,
      error: e instanceof Error ? e.message : String(e),
    };
    return { run, data: null };
  }
}

// ── Coercion helpers ────────────────────────────────────────────────────────
function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/[$,\s]/g, "");
    if (!cleaned || /^n\/?a$/i.test(cleaned) || cleaned === "-" || cleaned === "—") return null;
    const match = /-?\d+(\.\d+)?/.exec(cleaned);
    if (match) {
      const n = Number(match[0]);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}
function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || /^(null|undefined)$/i.test(s)) return null;
  return s;
}
function bool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return /^(true|yes|y|1)$/i.test(v.trim());
  return false;
}
function toIsoDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const d = parseLooseDate(s);
  if (!d) return s;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function normalizeApplication(raw: any, docIds: Set<string>): ExtractedApplication {
  const i = raw?.insured || {};
  const r = raw?.request || {};
  const f = raw?.financials || {};
  const lines = Array.isArray(r.lines_of_business)
    ? r.lines_of_business.map((x: unknown) => String(x)).filter(Boolean)
    : r.lines_of_business
      ? String(r.lines_of_business).split(/[;,]/).map((s: string) => s.trim()).filter(Boolean)
      : [];
  const evidence: EvidenceRef[] = Array.isArray(raw?.evidence)
    ? raw.evidence
        .filter((e: any) => e && typeof e.quote === "string" && docIds.has(e.doc_id))
        .slice(0, 24)
        .map((e: any) => ({ docId: e.doc_id, quote: String(e.quote).slice(0, 260), locator: e.path ? String(e.path) : undefined }))
    : [];
  return {
    insured: {
      legal_name: str(i.legal_name),
      dba: str(i.dba),
      entity_type: str(i.entity_type),
      address: str(i.address),
      years_in_business: num(i.years_in_business),
      naics: str(i.naics),
      operations_description: str(i.operations_description),
      annual_revenue: num(i.annual_revenue),
      payroll: num(i.payroll),
      employee_count: num(i.employee_count),
      prior_actions: str(i.prior_actions),
    },
    request: {
      lines_of_business: lines,
      effective_date: toIsoDate(r.effective_date),
      term_months: num(r.term_months) ?? 12,
      property_limit: num(r.property_limit),
      property_deductible: num(r.property_deductible),
      property_deductible_text: str(r.property_deductible_text),
      gl_occurrence_limit: num(r.gl_occurrence_limit),
      gl_aggregate_limit: num(r.gl_aggregate_limit),
      gl_deductible: num(r.gl_deductible),
      liquor_requested: bool(r.liquor_requested),
      liquor_limit: num(r.liquor_limit),
      other_coverages: Array.isArray(r.other_coverages) ? r.other_coverages.map(String) : [],
      prior_carrier: str(r.prior_carrier),
      prior_policy: str(r.prior_policy),
      prior_premium: num(r.prior_premium),
      prior_expiration: toIsoDate(r.prior_expiration),
      reason_for_change: str(r.reason_for_change),
    },
    financials: {
      revenue: num(f.revenue),
      ebitda: num(f.ebitda),
      net_worth: num(f.net_worth),
      fiscal_year: str(f.fiscal_year),
    },
    broker_note_summary: str(raw?.broker_note_summary) || "",
    evidence,
  };
}

function rowQuote(loc: ExtractedLocation): string {
  const total = (loc.building_value ?? 0) + (loc.contents_value ?? 0) + (loc.bi_value ?? 0);
  return `${loc.id} | ${loc.address}, ${loc.city}, ${loc.state} | ${loc.occupancy} | ${loc.construction || "—"} | building ${fmtMoney(loc.building_value)} | contents ${fmtMoney(loc.contents_value)} | BI ${fmtMoney(loc.bi_value)} | total ${fmtMoney(total)}${loc.wind_zone ? ` | ${loc.wind_zone_note || "wind zone"}` : ""}`;
}

function normalizeLocations(raw: any, schedDoc: SubmissionDocument | undefined): ExtractedLocation[] {
  const items = Array.isArray(raw?.locations) ? raw.locations : [];
  const out: ExtractedLocation[] = items.map((l: any, idx: number) => {
    const loc: ExtractedLocation = {
      id: str(l.id) || `L-0${idx + 1}`,
      address: str(l.address) || "—",
      city: str(l.city) || "",
      state: str(l.state) || "",
      zip: str(l.zip),
      occupancy: str(l.occupancy) || "—",
      construction: str(l.construction),
      year_built: num(l.year_built),
      protection: str(l.protection),
      sqft: num(l.sqft),
      building_value: num(l.building_value),
      contents_value: num(l.contents_value),
      bi_value: num(l.bi_value),
      wind_zone: bool(l.wind_zone),
      wind_zone_note: str(l.wind_zone_note),
      notes: str(l.notes),
      evidence: [],
    };
    loc.evidence = schedDoc
      ? [{ docId: schedDoc.id, quote: String(l.row_quote || rowQuote(loc)).slice(0, 260), locator: `Row ${loc.id}` }]
      : [];
    return loc;
  });
  // Fallback: build locations straight from the parsed sheet if the model returned nothing
  if (!out.length && schedDoc?.table) {
    const cols = schedDoc.table.columns.map((c) => c.toLowerCase());
    const find = (re: RegExp) => cols.findIndex((c) => re.test(c));
    const iId = find(/^loc/), iAddr = find(/address/), iCity = find(/city/), iState = find(/state/), iZip = find(/zip/),
      iOcc = find(/occupancy/), iConst = find(/construction/), iYear = find(/year/), iProt = find(/protection/),
      iSqft = find(/sqft|sq ft/), iB = find(/building/), iC = find(/contents/), iBi = find(/bi\s*\/|business/), iNotes = find(/notes/);
    schedDoc.table.rows.forEach((row, idx) => {
      const loc: ExtractedLocation = {
        id: String(row[iId] ?? `L-0${idx + 1}`),
        address: String(row[iAddr] ?? "—"),
        city: String(row[iCity] ?? ""),
        state: String(row[iState] ?? ""),
        zip: row[iZip] != null ? String(row[iZip]) : null,
        occupancy: String(row[iOcc] ?? "—"),
        construction: row[iConst] != null ? String(row[iConst]) : null,
        year_built: num(row[iYear]),
        protection: row[iProt] != null ? String(row[iProt]) : null,
        sqft: num(row[iSqft]),
        building_value: num(row[iB]),
        contents_value: num(row[iC]),
        bi_value: num(row[iBi]),
        wind_zone: /wind zone|coastal/i.test(`${row[iNotes] ?? ""} ${row[iCity] ?? ""}`),
        wind_zone_note: /wind zone|coastal/i.test(String(row[iNotes] ?? "")) ? String(row[iNotes]) : null,
        notes: row[iNotes] != null ? String(row[iNotes]) : null,
        evidence: [{ docId: schedDoc.id, quote: schedDoc.table!.columns.map((c, ci) => `${c}: ${row[ci] ?? "—"}`).join(" | ").slice(0, 260), locator: `Row ${row[iId] ?? idx + 1}` }],
      };
      out.push(loc);
    });
  }
  return out;
}

function normalizeLossRuns(raw: any, lossDoc: SubmissionDocument | undefined): ExtractedLossRuns {
  const claims: ExtractedLoss[] = (Array.isArray(raw?.claims) ? raw.claims : []).map((c: any) => {
    const lineRaw = String(c.line || "").toLowerCase();
    const line: ExtractedLoss["line"] = lineRaw.includes("gl") || lineRaw.includes("general") ? "GL" : lineRaw.includes("prop") ? "Property" : lineRaw.includes("liquor") ? "Liquor" : "Other";
    return {
      date: toIsoDate(c.date),
      line,
      description: str(c.description) || "—",
      paid: num(c.paid),
      reserved: num(c.reserved),
      status: str(c.status),
      location: str(c.location),
    };
  });
  const evidence: EvidenceRef[] = Array.isArray(raw?.evidence)
    ? raw.evidence.filter((e: any) => e && typeof e.quote === "string" && lossDoc && e.doc_id === lossDoc.id).map((e: any) => ({ docId: e.doc_id, quote: String(e.quote).slice(0, 260), locator: e.path }))
    : [];
  // Fallback: parse monospaced rows from the extracted text if the model returned nothing but rows exist
  if (!claims.length && lossDoc && !bool(raw?.no_losses_reported)) {
    const lines = lossDoc.text.split("\n");
    for (const line of lines) {
      const m = /^([A-Z]{2,4}-?\d{3,}.*?)\s+(\d{2}\/\d{2}\/\d{4})\s+(Property|GL|Liquor|Auto|Other)\s+(.*?)\s+(Closed|Open)\s+\$?([\d,]+)\s+\$?([\d,]+)/.exec(line.trim());
      if (m) {
        claims.push({
          date: toIsoDate(m[2]),
          line: m[3] === "Property" ? "Property" : m[3] === "GL" ? "GL" : m[3] === "Liquor" ? "Liquor" : "Other",
          description: m[4],
          paid: num(m[6]),
          reserved: num(m[7]),
          status: m[5],
          location: null,
        });
      }
    }
  }
  const noLosses = bool(raw?.no_losses_reported) || claims.length === 0;
  return {
    carrier: str(raw?.carrier),
    as_of: toIsoDate(raw?.as_of),
    period: str(raw?.period),
    no_losses_reported: noLosses,
    claims,
    evidence: evidence.length ? evidence : lossDoc
      ? [{ docId: lossDoc.id, quote: claims.length ? lossDoc.text.split("\n").filter((l) => /\$[\d,]/.test(l)).slice(0, 3).join(" · ").slice(0, 260) : "No losses or claims reported in the past five (5) years.", locator: "Claims detail" }]
      : [],
  };
}

function normalizeIndex(raw: any, docs: SubmissionDocument[]): IndexOutput {
  const byId = new Map<string, any>();
  for (const d of Array.isArray(raw?.documents) ? raw.documents : []) {
    if (d?.doc_id) byId.set(String(d.doc_id), d);
  }
  const allowed = new Set(["application", "schedule", "loss_runs", "covering_note", "financials", "other"]);
  const documents = docs.map((doc) => {
    const item = byId.get(doc.id);
    const dt = item && allowed.has(item.doc_type) ? item.doc_type : doc.docType;
    return {
      doc_id: doc.id,
      doc_type: dt,
      label: str(item?.label) || doc.title,
      summary: str(item?.summary) || `${doc.title} received`,
    };
  });
  return {
    submission_type: str(raw?.submission_type) || "New Business",
    line_of_business: str(raw?.line_of_business) || "Commercial Property; Commercial General Liability",
    insured_name: str(raw?.insured_name) || "",
    broker_agency: str(raw?.broker_agency) || null,
    documents,
    notes: str(raw?.notes) || "",
  };
}

// ── Deterministic schedule parsing & application repair ─────────────────────
function parseLocationsFromSchedule(schedDoc: SubmissionDocument | undefined): ExtractedLocation[] {
  if (!schedDoc?.table) return [];
  const cols = schedDoc.table.columns.map((c) => c.toLowerCase());
  const find = (re: RegExp) => cols.findIndex((c) => re.test(c));
  const iId = find(/^loc/), iAddr = find(/address/), iCity = find(/city/), iState = find(/state/), iZip = find(/zip/),
    iOcc = find(/occupancy/), iConst = find(/construction/), iYear = find(/year/), iProt = find(/protection/),
    iSqft = find(/sqft|sq ft/), iB = find(/building/), iC = find(/contents/), iBi = find(/bi\s*\/|business/), iNotes = find(/notes/);
  return schedDoc.table.rows.map((row, idx) => {
    const id = String(row[iId] ?? `L-0${idx + 1}`);
    const notes = row[iNotes] != null ? String(row[iNotes]) : null;
    const occupied = row[iOcc] != null ? String(row[iOcc]) : "—";
    const heuristicWind = /wind\s*zone|coastal\s*wind|hurricane\s*zone/i.test(`${notes ?? ""} ${occupied}`);
    const rowText = schedDoc.table!.columns.map((c, ci) => `${c}: ${row[ci] ?? "—"}`).join(" | ");
    return {
      id,
      address: String(row[iAddr] ?? "—"),
      city: String(row[iCity] ?? ""),
      state: String(row[iState] ?? ""),
      zip: row[iZip] != null ? String(row[iZip]) : null,
      occupancy: occupied,
      construction: row[iConst] != null ? String(row[iConst]) : null,
      year_built: num(row[iYear]),
      protection: row[iProt] != null ? String(row[iProt]) : null,
      sqft: num(row[iSqft]),
      building_value: num(row[iB]),
      contents_value: num(row[iC]),
      bi_value: num(row[iBi]),
      wind_zone: heuristicWind,
      wind_zone_note: heuristicWind ? notes : null,
      notes,
      evidence: [{ docId: schedDoc.id, quote: rowText.slice(0, 260), locator: `Row ${id}` }],
    };
  });
}

function mergeScheduleReview(raw: any, base: ExtractedLocation[]): ExtractedLocation[] {
  const flags = Array.isArray(raw?.locations) ? raw.locations : [];
  const byId = new Map<string, any>();
  const byIdx: any[] = [];
  flags.forEach((f: any, i: number) => {
    if (f?.id) byId.set(String(f.id), f);
    byIdx[i] = f;
  });
  return base.map((loc, i) => {
    const f = byId.get(loc.id) || byIdx[i];
    if (!f) return loc;
    const wind = bool(f.wind_zone) || loc.wind_zone;
    const note = str(f.wind_zone_note) || loc.wind_zone_note || (wind ? loc.notes : null);
    const remark = str(f.remark);
    return {
      ...loc,
      wind_zone: wind,
      wind_zone_note: wind ? note : null,
      notes: loc.notes ? (remark && !loc.notes.includes(remark) ? `${loc.notes} — ${remark}` : loc.notes) : remark,
    };
  });
}

function flat(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
function lastMoney(segment: string | null): number | null {
  if (!segment) return null;
  const matches = [...segment.matchAll(/\$?([\d][\d,]{2,})/g)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => Number.isFinite(n));
  return matches.length ? matches[matches.length - 1] : null;
}
function firstMoney(segment: string | null): number | null {
  if (!segment) return null;
  const m = /\$?([\d][\d,]{2,})/.exec(segment);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}
function cleanDash(v: string | null): string | null {
  if (!v) return null;
  const t = v.trim();
  return !t || t === "—" || t === "-" ? null : t;
}

/** Deterministic safety net for form fields: fills (or corrects) values from the ACORD text. */
function repairApplication(app: ExtractedApplication, appDoc: SubmissionDocument | undefined, finDoc: SubmissionDocument | undefined): ExtractedApplication {
  if (!appDoc) return app;
  const t = flat(appDoc.text);
  const grab = (re: RegExp): string | null => {
    const m = re.exec(t);
    return m ? cleanDash(m[1]) : null;
  };
  const legal = grab(/Named Insured (.+?) (?:DBA \/ Trade Name|Entity Type)/);
  const dba = grab(/DBA \/ Trade Name (.+?) Entity Type/);
  const entity = grab(/Entity Type (.+?) Mailing Address/);
  const address = grab(/Mailing Address (.+?) Years in Business/);
  const yearsRaw = grab(/Years in Business ([\d.]+)/);
  const naics = grab(/SIC \/ NAICS (.+?) Website/);
  const ops = grab(/Description of Operations (.+?) Annual Revenue/);
  const revenue = grab(/Annual Revenue \$?([\d,]+)/);
  const payroll = grab(/Total Payroll \$?([\d,]+)/);
  const employees = grab(/Number of Employees ([\d,]+)/);
  const linesRaw = grab(/Lines of Business (.+?) Effective Date/);
  const effective = grab(/Effective Date (\d{2}\/\d{2}\/\d{4})/);
  const propertyLimit = grab(/Total Insured Value \(as stated\) \$?([\d,]+)/) || grab(/Total Insured Value \(as stated\) ([\d,]+)/);
  const propDedText = grab(/Property — Deductible (.+?) Property — Valuation/);
  const propDed = propDedText ? firstMoney(propDedText.replace(/AWP|AOP/gi, "")) : null;
  const glOcc = grab(/Each Occurrence \$?([\d,]+)/);
  const glAgg = grab(/General Aggregate \$?([\d,]+)/);
  const glDedText = grab(/General Liability — Deductible (.+?) (?:Liquor Liability|SECTION 4)/);
  const glDed = glDedText ? (/no deductible|\$0\b/i.test(glDedText) ? 0 : firstMoney(glDedText)) : null;
  const liquorText = grab(/Liquor Liability (.+?) (?:SECTION 4|Prior Insurance|Prior Carrier)/) || grab(/Liquor Liability (.+?) Prior Carrier/);
  const liquorRequested = liquorText ? (/\$|requested/i.test(liquorText) && !/not requested|not included|none/i.test(liquorText)) : app.request.liquor_requested;
  const liquorLimit = liquorText ? firstMoney(liquorText) : app.request.liquor_limit;
  const priorCarrier = grab(/Prior Carrier (.+?) Prior Policy Number/);
  const priorPolicy = grab(/Prior Policy Number (.+?) Prior Policy Expiration/);
  const priorExp = grab(/Prior Policy Expiration (\d{2}\/\d{2}\/\d{4}|N\/A)/);
  const priorPremium = grab(/Prior Annual Premium \$?([\d,]+)/);
  const reason = grab(/Reason for Change (.+?) Prior Actions \/ Remarks/);
  const priorActions = grab(/Prior Actions \/ Remarks (.+?) SECTION 5/);

  const merged: ExtractedApplication = {
    ...app,
    insured: {
      ...app.insured,
      legal_name: legal || app.insured.legal_name,
      dba: dba || app.insured.dba,
      entity_type: entity || app.insured.entity_type,
      address: address || app.insured.address,
      years_in_business: yearsRaw !== null ? num(yearsRaw) : app.insured.years_in_business,
      naics: naics || app.insured.naics,
      operations_description: ops || app.insured.operations_description,
      annual_revenue: revenue ? num(revenue) : app.insured.annual_revenue,
      payroll: payroll ? num(payroll) : app.insured.payroll,
      employee_count: employees ? num(employees) : app.insured.employee_count,
      prior_actions: priorActions || app.insured.prior_actions,
    },
    request: {
      ...app.request,
      lines_of_business: linesRaw ? linesRaw.split(";").map((x) => x.trim()).filter(Boolean) : app.request.lines_of_business,
      effective_date: effective ? toIsoDate(effective) : app.request.effective_date,
      property_limit: propertyLimit ? num(propertyLimit) : app.request.property_limit,
      property_deductible: propDed ?? app.request.property_deductible,
      property_deductible_text: propDedText || app.request.property_deductible_text,
      gl_occurrence_limit: glOcc ? num(glOcc) : app.request.gl_occurrence_limit,
      gl_aggregate_limit: glAgg ? num(glAgg) : app.request.gl_aggregate_limit,
      gl_deductible: glDed ?? app.request.gl_deductible,
      liquor_requested: liquorRequested,
      liquor_limit: liquorLimit ?? app.request.liquor_limit,
      prior_carrier: priorCarrier || app.request.prior_carrier,
      prior_policy: priorPolicy || app.request.prior_policy,
      prior_premium: priorPremium ? num(priorPremium) : app.request.prior_premium,
      prior_expiration: priorExp ? toIsoDate(priorExp) : app.request.prior_expiration,
      reason_for_change: reason || app.request.reason_for_change,
    },
  };
  if (finDoc) {
    const ft = flat(finDoc.text);
    const revSeg = /Revenue (.*?) EBITDA/.exec(ft)?.[1] ?? null;
    const nwSeg = /Net worth (.*?) Total assets/.exec(ft)?.[1] ?? null;
    const ebitdaSeg = /EBITDA (.*?) Net worth/.exec(ft)?.[1] ?? null;
    const fy = /Fiscal year ended \d{2}\/\d{2}\/(\d{4})/.exec(ft);
    merged.financials = {
      revenue: lastMoney(revSeg) ?? merged.financials.revenue,
      ebitda: lastMoney(ebitdaSeg) ?? merged.financials.ebitda,
      net_worth: lastMoney(nwSeg) ?? merged.financials.net_worth,
      fiscal_year: fy ? `FY${fy[1]}` : merged.financials.fiscal_year,
    };
  }
  return merged;
}

// ── Deterministic rule overlay ──────────────────────────────────────────────
function applyRuleOverrides(args: {
  results: RuleResult[];
  ledger: Record<string, LedgerEntry>;
  extracted: ExtractedData;
  lossStats: LossStats;
  premiumTotal: number;
}): RuleResult[] {
  const { results, ledger, extracted, lossStats, premiumTotal } = args;
  const byId = new Map(results.map((r) => [r.ruleId, { ...r }]));
  const lv = (path: string) => ledger[path]?.value;
  const set = (id: string, triggered: boolean, finding: string, paths: string[]) => {
    const existing = byId.get(id);
    if (!existing) return;
    // Only overwrite when code can evaluate the rule authoritatively, or when turning it on.
    if (triggered) {
      existing.triggered = true;
      if (!existing.finding || existing.finding.length < 12) existing.finding = finding;
      else existing.finding = finding;
      existing.evidencePaths = paths.filter((p) => p in ledger);
    } else if (existing.triggered === false || existing.triggered === undefined) {
      existing.triggered = false;
      if (!existing.finding || existing.finding.length < 12) existing.finding = finding;
      existing.evidencePaths = paths.filter((p) => p in ledger);
    }
    byId.set(id, existing);
  };

  // Numeric loss rules — code-authoritative both ways
  const gl36 = lossStats.glCount36m;
  const prop60 = lossStats.propertyCount60mOver25k;
  if (lossStats.lossRunsPresent) {
    if (gl36 >= 3) set("D2", true, `${gl36} GL claims in the last 36 months meets the decline threshold of 3.`, ["loss_runs.gl_claim_count_36m"]);
    else set("D2", false, `${gl36} GL claim(s) in the last 36 months — below the decline threshold of 3.`, ["loss_runs.gl_claim_count_36m"]);
    if (prop60 >= 3) set("D3", true, `${prop60} property claims over $25,000 in the last 60 months meets the decline threshold of 3.`, ["loss_runs.property_claim_count_60m_over_25k"]);
    else set("D3", false, `${prop60} property claim(s) over $25,000 in the last 60 months — below the decline threshold of 3.`, ["loss_runs.property_claim_count_60m_over_25k"]);
    const r4 = gl36 >= 2 || lossStats.glAnyOver100k;
    set(
      "R4",
      r4,
      r4
        ? `${gl36} GL claim(s) in the last 36 months${lossStats.glAnyOver100k ? `; largest GL claim ${fmtMoney(lossStats.glLargest)} exceeds $100,000` : ` (${fmtMoney(lossStats.glTotal36m)} total)`} — meets the referral trigger.`
        : `${gl36} GL claim(s) in the last 36 months, largest ${fmtMoney(lossStats.glLargest)} — below referral thresholds.`,
      ["loss_runs.gl_claim_count_36m", "loss_runs.gl_largest_claim"]
    );
    const r5 = prop60 >= 2;
    set(
      "R5",
      r5,
      r5
        ? `${prop60} property claims over $25,000 in the last 60 months (${fmtMoney(lossStats.propertyTotal60mOver25k)}) — meets the referral trigger.`
        : `${prop60} property claim(s) over $25,000 in the last 60 months — below the referral threshold of 2.`,
      ["loss_runs.property_claim_count_60m_over_25k", "loss_runs.property_claims_over_25k_total"]
    );
  }

  // TIV / size rules
  const effectiveTiv = Number(lv("derived.tiv_effective") || 0);
  if (effectiveTiv > 0) {
    if (effectiveTiv > 75_000_000) set("R11", true, `Total insured value ${fmtMoney(effectiveTiv)} exceeds $75M — CUO referral.`, ["derived.tiv_effective"]);
    else if (premiumTotal > 500_000) set("R11", true, `Indicative premium ${fmtMoney(premiumTotal)} exceeds $500,000 — CUO referral.`, ["derived.premium_indicated"]);
    else set("R11", false, `TIV ${fmtMoney(effectiveTiv)} and indicative premium ${fmtMoney(premiumTotal)} are within Senior Underwriter authority (CUO limits: $75M / $500k).`, ["derived.tiv_effective"]);

    if (effectiveTiv > 20_000_000) set("R1", true, `Total insured value ${fmtMoney(effectiveTiv)} exceeds the Underwriter authority limit of $20,000,000.`, ["derived.tiv_effective", "locations.total_value"]);
    else set("R1", false, `Total insured value ${fmtMoney(effectiveTiv)} is within the Underwriter authority limit of $20,000,000.`, ["derived.tiv_effective"]);
  }

  // Wind rules — code-authoritative from schedule facts
  const locs = extracted.locations || [];
  const windLocs = locs.filter((l) => l.wind_zone);
  const windOver5 = windLocs.find((l) => (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0) > 5_000_000);
  set(
    "R2",
    !!windOver5,
    windOver5
      ? `${windOver5.id} (${windOver5.city}, ${windOver5.state}) is in a coastal wind zone with ${fmtMoney((windOver5.building_value ?? 0) + (windOver5.contents_value ?? 0) + (windOver5.bi_value ?? 0))} of values — above the $5,000,000 referral threshold.`
      : windLocs.length
        ? "Coastal wind zone location(s) are below the $5,000,000 referral threshold."
        : "No scheduled location is in a coastal wind zone.",
    windOver5 ? [`locations.${locs.indexOf(windOver5)}.wind_zone`, `locations.${locs.indexOf(windOver5)}.total_value`] : ["locations.wind_zone_any"]
  );
  const frameWind = windLocs.find((l) => /frame|wood/i.test(l.construction || "") && (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0) > 2_500_000);
  set(
    "R3",
    !!frameWind,
    frameWind
      ? `${frameWind.id} is wood-frame construction in a coastal wind zone with ${fmtMoney((frameWind.building_value ?? 0) + (frameWind.contents_value ?? 0) + (frameWind.bi_value ?? 0))} of values — above the $2,500,000 referral threshold.`
      : "No frame-construction location in a coastal wind zone exceeds $2,500,000 in values.",
    frameWind ? [`locations.${locs.indexOf(frameWind)}.construction`, `locations.${locs.indexOf(frameWind)}.total_value`] : ["locations.frame_any"]
  );

  // New venture
  const years = extracted.application.insured.years_in_business;
  if (years !== null && years !== undefined) {
    if (years < 2) set("R7", true, `In operation ${years} years — under the 2-year new-venture threshold.`, ["insured.years_in_business"]);
    else set("R7", false, `In operation ${years} years — meets the 2-year experience requirement.`, ["insured.years_in_business"]);
  }

  // Flags with authoritative arithmetic
  const maxShare = Number(lv("locations.max_location_share") || 0);
  if (locs.length > 1) {
    set("F1", maxShare > 0.6, maxShare > 0.6 ? `Largest location is ${(maxShare * 100).toFixed(0)}% of total insured value (above 60%).` : `Largest location is ${(maxShare * 100).toFixed(0)}% of total insured value — below the 60% concentration flag.`, ["locations.max_location_share"]);
  } else {
    set("F1", false, "Single-location risk — value concentration flag does not apply.", []);
  }
  const oldYear = Number(lv("locations.oldest_year_built") || 0);
  set("F3", oldYear > 0 && oldYear < 1980, oldYear > 0 && oldYear < 1980 ? `Oldest building was constructed in ${oldYear} (pre-1980).` : oldYear ? `Oldest building was constructed in ${oldYear}.` : "Construction year not stated.", oldYear ? ["locations.oldest_year_built"] : []);
  set("F4", lossStats.openReserves > 0, lossStats.openReserves > 0 ? `Loss history includes ${fmtMoney(lossStats.openReserves)} of open reserves.` : "No open reserves in the loss history.", ["loss_runs.open_reserves"]);
  const lines = (extracted.application.request.lines_of_business || []).map((l) => l.toLowerCase());
  const wantsProp = lines.some((l) => l.includes("property"));
  const wantsGL = lines.some((l) => l.includes("general liability") || l === "gl");
  const propDed = extracted.application.request.property_deductible;
  const glDed = extracted.application.request.gl_deductible;
  const lowProp = wantsProp && propDed !== null && propDed < 10_000;
  const lowGL = wantsGL && glDed !== null && glDed < 2_500;
  set(
    "F5",
    lowProp || lowGL,
    lowProp || lowGL
      ? `Low deductible(s): ${lowProp ? `property ${fmtMoney(propDed)} (guide minimum $10,000)` : ""}${lowProp && lowGL ? "; " : ""}${lowGL ? `GL ${fmtMoney(glDed)} (guide minimum $2,500)` : ""}.`
      : "Requested property and GL deductibles meet the guide minimums.",
    lowProp ? ["request.property_deductible"] : lowGL ? ["request.gl_deductible"] : []
  );

  // Liquor requested, or clear on-premises liquor service, is authoritative
  const liquorText = `${extracted.application.insured.operations_description || ""} ${locs.map((l) => `${l.occupancy} ${l.notes || ""}`).join(" ")}`.toLowerCase();
  const servesLiquor = /taproom|full bar|bar service|wine bar|cocktail lounge|liquor license|beer, wine|serves alcohol|on-premises (liquor|alcohol|beer|bar)/.test(liquorText);
  if (extracted.application.request.liquor_requested || servesLiquor) {
    set(
      "R6",
      true,
      extracted.application.request.liquor_requested
        ? "Liquor liability coverage is requested on the application."
        : "On-premises liquor service is described in the operations / location notes.",
      extracted.application.request.liquor_requested ? ["request.liquor_requested"] : ["insured.operations_description"]
    );
  }

  // Banquet / event venue / assembly > 300
  const textAll = [
    extracted.application.insured.operations_description || "",
    ...locs.map((l) => `${l.occupancy} ${l.notes || ""}`),
  ].join(" ").toLowerCase();
  const capacityMatch = /capacity\D{0,16}(\d{3,4})/.exec(textAll);
  const capacity = capacityMatch ? Number(capacityMatch[1]) : null;
  const assembly = /banquet|event venue|event center|ballroom|hotel\b/.test(textAll) || (capacity !== null && capacity > 300);
  set(
    "R10",
    assembly,
    assembly
      ? `${/banquet|event venue|event center|ballroom|hotel\b/.test(textAll) ? "Hospitality / event venue exposure" : "Assembly occupancy"}${capacity ? ` with posted capacity ${capacity}` : ""} — meets the referral trigger.`
      : "Not a hotel, banquet/event venue, or assembly occupancy above 300 persons.",
    assembly ? ["insured.operations_description"] : []
  );

  // Decline list — regex affirmative triggers (LLM may still trigger for novel cases)
  const declineText = `${extracted.application.insured.operations_description || ""} ${extracted.application.insured.naics || ""} ${locs.map((l) => l.occupancy).join(" ")}`
    .toLowerCase()
    .replace(/\bno (nightclub|night club|tavern|brewing|brewing operation|roofing|residential roofing|trucking|long-haul trucking|cannabis|bar|bars)[^.;]*/g, " ");
  const declineHit =
    /roofing contractor|roofing inc|roofing co\b|commercial roofing/.test(declineText) ||
    /brewery|brewing|brewhouse|bottling/.test(declineText) ||
    /nightclub|night club|tavern|sports bar|wine bar|cocktail lounge/.test(declineText) ||
    /cannabis|marijuana/.test(declineText) ||
    /long-haul|long haul trucking/.test(declineText) ||
    /chemical manufactur|plastics manufactur|battery manufactur/.test(declineText);
  if (declineHit) {
    const label = /roofing/.test(declineText) ? "Roofing contractor" : /brewery|brewing|brewhouse|bottling/.test(declineText) ? "Brewing / bottling operation" : /cannabis|marijuana/.test(declineText) ? "Cannabis business" : /trucking/.test(declineText) ? "Long-haul trucking" : /nightclub|tavern|bar|lounge/.test(declineText) ? "Bar / tavern occupancy" : "High-hazard manufacturing";
    set("D1", true, `${label} is on Tarnfield's decline list.`, ["insured.operations_description"]);
  }

  // Prior adverse action — affirmative patterns
  const priorText = `${extracted.application.insured.prior_actions || ""} ${extracted.application.request.reason_for_change || ""}`.toLowerCase();
  const explicitlyAdverse =
    /declined by|declined for|declined on|refused by/.test(priorText) ||
    (/non-renewed|nonrenewed|cancelled/.test(priorText) && !/market withdrawal|carrier exiting|exiting the|exit from|leaving the|carrier market/.test(priorText) && !/not experience/.test(priorText));
  const marketExit = /market withdrawal|carrier exiting|exiting the|exit from|leaving the|carrier market|not experience-driven/.test(priorText);
  if (explicitlyAdverse) {
    set("R8", true, "Prior carrier declined, cancelled or non-renewed the risk — meets the prior adverse action referral trigger.", ["insured.prior_actions", "request.reason_for_change"]);
  } else if (marketExit && !/declined by/.test(priorText)) {
    set("R8", false, "Prior non-renewal reflects a carrier exiting the class/territory, not an adverse action against the insured.", ["insured.prior_actions", "request.reason_for_change"]);
  }

  // F2 — BI concentration at any location
  const biConc = locs.find((l) => (l.bi_value ?? 0) > 2 * ((l.building_value ?? 0) + (l.contents_value ?? 0)) && (l.bi_value ?? 0) > 0);
  if (biConc) {
    set("F2", true, `${biConc.id} business income ${fmtMoney(biConc.bi_value)} exceeds twice the building and contents values.`, [`locations.${locs.indexOf(biConc)}.bi_value`]);
  }

  return Object.keys(RULE_BY_ID).map((id) => byId.get(id) || { ruleId: id, triggered: false, finding: "Not enough information to assess this rule.", evidencePaths: [] });
}

function normalizeRiskOutput(
  raw: any,
  ledger: Record<string, LedgerEntry>,
  extracted: ExtractedData,
  lossStats: LossStats,
  premiumTotal: number,
  reconcile: ReconcileOutput
): RiskOutput {
  let results = normalizeRuleResults(raw?.rule_results);
  results = applyRuleOverrides({ results, ledger, extracted, lossStats, premiumTotal });
  results = results.map((r) => ({ ...r, evidencePaths: r.evidencePaths.filter((p) => p in ledger).slice(0, 3) }));
  const highlights = (Array.isArray(raw?.risk_highlights) ? raw.risk_highlights : [])
    .filter((h: any) => h && typeof h.title === "string")
    .slice(0, 6)
    .map((h: any) => ({
      title: String(h.title).slice(0, 120),
      detail: String(h.detail || "").slice(0, 500),
      severity: (["low", "medium", "high"].includes(h.severity) ? h.severity : "medium") as Severity,
      evidencePaths: (Array.isArray(h.evidence_paths) ? h.evidence_paths : []).filter((p: string) => p in ledger).slice(0, 3),
    }));
  let authority = requiredAuthorityForSize(Math.max(extracted.schedule_totals.total ?? 0, extracted.application.request.property_limit ?? 0) || null, premiumTotal);
  for (const r of results) {
    if (r.triggered && RULE_BY_ID[r.ruleId]?.authority) authority = maxAuthority(authority, RULE_BY_ID[r.ruleId].authority!);
  }
  const brief = buildBriefNarrative({ ruleResults: results, reconcile, extracted, premium: calculateIndicativePremium(extracted), authority });
  // Keep model highlights only when the deterministic brief has none from rules (brief already adds loss + reconciliation lines)
  const headline = str(raw?.headline) || "First read completed.";
  return {
    headline,
    executive_summary: brief.executive_summary,
    rule_results: results,
    risk_highlights: brief.risk_highlights.length ? brief.risk_highlights : highlights,
    conditions: brief.conditions,
    open_questions: brief.open_questions,
  };
}

export function computeDataQuality(checks: DataCheck[], conflicts: Conflict[], gaps: Gap[]): number {
  let score = 100;
  for (const c of checks) {
    if (c.status === "fail") score -= 16;
    if (c.status === "warn") score -= 5;
  }
  score -= gaps.filter((g) => g.blocking).length * 8;
  score -= conflicts.length * 4;
  return Math.max(35, Math.min(100, Math.round(score)));
}

function mergeReconcile(args: {
  deterministic: ReturnType<typeof runDeterministicChecks>;
  llmRaw: any;
}): ReconcileOutput {
  const { checks, conflicts, gaps } = args.deterministic;
  // Conflicts and gaps keep their deterministic, evidence-backed wording; the agent's summary adds the data-quality narrative.
  const llmNotes = str(args.llmRaw?.notes);
  const fallbackNotes =
    conflicts.length || gaps.length
      ? `${conflicts.length + gaps.length} item${conflicts.length + gaps.length === 1 ? "" : "s"} require attention before a decision — see conflicts and information gaps below.`
      : "The package is complete and internally consistent — application, schedule, loss runs and financials agree.";
  const notes = llmNotes && llmNotes.length > 30 ? llmNotes : fallbackNotes;
  return { conflicts, gaps, checks, dataQuality: computeDataQuality(checks, conflicts, gaps), notes };
}

// ── Main pipeline ───────────────────────────────────────────────────────────
export async function runPipeline(input: PipelineInput): Promise<Submission> {
  const emit = (e: PipelineEvent) => input.onEvent?.(e);
  const t0 = Date.now();
  const startedIso = new Date(t0).toISOString();
  const docs = input.documents;
  const docIds = new Set(docs.map((d) => d.id));
  const orderedRuns: AgentRun[] = [];
  const logRun = (run: AgentRun) => {
    orderedRuns.push(run);
    emit({ type: "stage", stage: run.agent, status: run.status === "done" ? "done" : "error", message: `${run.name}: ${run.summary}`, run });
  };

  // ── Stage 1: Index ────────────────────────────────────────────────────────
  emit({ type: "stage", stage: "index", status: "start", message: "Index agent is reading the broker email and classifying the package…" });
  const indexResult = await runAgent<IndexOutput>({
    agent: "index",
    name: "Intake Index",
    role: "Reads the broker email and classifies every document in the package",
    call: async () => {
      const { data, usage } = await llmJson<any>({
        system: INDEX_SYSTEM,
        user: buildIndexUser({ email: input.email, broker: input.broker, documents: docs.map((d) => ({ id: d.id, filename: d.filename, text: d.text })), ref: input.ref }),
        maxTokens: 500,
      });
      return { data: normalizeIndex(data, docs), usage };
    },
    summarize: (d) => `${d.documents.length} documents classified; ${d.submission_type} · ${d.line_of_business}`,
  });
  if (!indexResult.data) throw new Error(`Intake Index agent failed: ${indexResult.run.error}`);
  const index = indexResult.data;
  logRun(indexResult.run);

  // ── Stage 2: Extraction (parallel) ────────────────────────────────────────
  emit({ type: "stage", stage: "extract", status: "start", message: "Extraction agents are pulling facts, schedules and loss history with citations…" });
  const appDoc = docs.find((d) => d.docType === "application");
  const schedDoc = docs.find((d) => d.docType === "schedule");
  const lossDoc = docs.find((d) => d.docType === "loss_runs");
  const appInputDocs = docs.filter((d) => ["application", "covering_note", "financials", "other"].includes(d.docType));

  const appPromise = runAgent<ExtractedApplication>({
    agent: "extract_application",
    name: "Application Extraction",
    role: "Extracts insured, coverage request, financials and prior-insurance facts with evidence quotes",
    call: async () => {
      const { data, usage } = await llmJson<any>({
        system: EXTRACT_APP_SYSTEM,
        user: buildExtractAppUser({ documents: appInputDocs.map((d) => ({ id: d.id, title: d.title, docType: d.docType, text: d.text })) }),
        maxTokens: 2000,
      });
      const normalized = normalizeApplication(data, docIds);
      const repaired = repairApplication(normalized, appDoc, docs.find((d) => d.docType === "financials"));
      return { data: repaired, usage };
    },
    summarize: (d) => `${d.insured.legal_name || "Insured"} · ${d.request.lines_of_business.join(", ") || "coverage"} · revenue ${fmtMoney(d.insured.annual_revenue)}`,
  });

  const baseLocations = parseLocationsFromSchedule(schedDoc);
  const schedPromise = schedDoc
    ? runAgent<{ locations: ExtractedLocation[]; note: string }>({
        agent: "extract_schedule",
        name: "Schedule Extraction",
        role: "Parses the statement of values into location records and reviews each row for coastal wind-zone exposure and unusual conditions",
        call: async () => {
          let data: any = null;
          let usage: RawUsage = { tokensIn: 0, tokensOut: 0, model: "schedule-fallback", provider: "rules" };
          try {
            const out = await llmJson<any>({
              system: EXTRACT_SCHEDULE_SYSTEM,
              user: buildExtractScheduleUser({
                docId: schedDoc.id,
                title: schedDoc.title,
                rows: baseLocations.map((l) => ({ id: l.id, address: l.address, city: l.city, state: l.state, occupancy: l.occupancy, construction: l.construction, notes: l.notes })),
              }),
              maxTokens: 500,
            });
            data = out.data;
            usage = out.usage;
          } catch {
            // deterministic schedule parse still stands if the review call fails
          }
          const windIds: string[] = Array.isArray(data?.wind_zone_ids) ? data.wind_zone_ids.map(String) : [];
          const notesMap = data?.wind_zone_notes && typeof data.wind_zone_notes === "object" ? data.wind_zone_notes : {};
          const remarks: any[] = Array.isArray(data?.remarks) ? data.remarks : [];
          const reviewed = baseLocations.map((loc) => {
            const flagWind = windIds.includes(loc.id);
            const remark = remarks.find((r) => r && String(r.id) === loc.id)?.remark;
            return {
              ...loc,
              wind_zone: loc.wind_zone || flagWind,
              wind_zone_note: flagWind ? (str(notesMap[loc.id]) || loc.notes || "Coastal wind zone") : loc.wind_zone_note,
              notes: remark && loc.notes && !loc.notes.includes(String(remark)) ? `${loc.notes} — ${remark}` : loc.notes ?? (remark ? String(remark) : null),
            };
          });
          return { data: { locations: reviewed, note: str(data?.summary) || `${reviewed.length} location(s) parsed from the schedule` }, usage };
        },
        summarize: (d) => `${d.locations.length} location(s) parsed${d.locations.some((l) => l.wind_zone) ? " · coastal wind zone flagged" : ""}`,
      })
    : Promise.resolve({
        run: {
          id: newId("run"),
          agent: "extract_schedule" as AgentKey,
          name: "Schedule Extraction",
          role: "Normalizes the statement of values into location records",
          status: "done" as const,
          model: "—",
          provider: "—",
          startedAt: startedIso,
          finishedAt: new Date().toISOString(),
          durationMs: 0,
          tokensIn: 0,
          tokensOut: 0,
          summary: "No statement of values in the package — skipped",
          output: { locations: [] },
        },
        data: { locations: [] as ExtractedLocation[] },
      });

  const lossPromise = lossDoc
    ? runAgent<ExtractedLossRuns>({
        agent: "extract_losses",
        name: "Loss Run Extraction",
        role: "Extracts each claim, paid and reserved amounts from the loss runs",
        call: async () => {
          const { data, usage } = await llmJson<any>({
            system: EXTRACT_LOSSES_SYSTEM,
            user: buildExtractLossesUser({ docId: lossDoc.id, title: lossDoc.title, text: lossDoc.text }),
            maxTokens: 2000,
          });
          return { data: normalizeLossRuns(data, lossDoc), usage };
        },
        summarize: (d) => (d.no_losses_reported ? "No losses reported" : `${d.claims.length} claim(s) extracted`),
      })
    : Promise.resolve({
        run: {
          id: newId("run"),
          agent: "extract_losses" as AgentKey,
          name: "Loss Run Extraction",
          role: "Extracts claims history from loss runs",
          status: "done" as const,
          model: "—",
          provider: "—",
          startedAt: startedIso,
          finishedAt: new Date().toISOString(),
          durationMs: 0,
          tokensIn: 0,
          tokensOut: 0,
          summary: "No loss runs in the package — skipped",
          output: null,
        },
        data: null,
      });

  const [appRes, schedRes, lossRes] = await Promise.all([appPromise, schedPromise, lossPromise]);
  if (!appRes.data) throw new Error(`Application Extraction agent failed: ${appRes.run.error}`);
  logRun(appRes.run);
  logRun(schedRes.run);
  logRun(lossRes.run);

  const scheduleTotals = scheduleTotalsFromTable(schedDoc);
  const locations = schedRes.data?.locations || [];
  if (scheduleTotals.total === null && locations.length) {
    const b = locations.reduce((a, l) => a + (l.building_value ?? 0), 0);
    const c = locations.reduce((a, l) => a + (l.contents_value ?? 0), 0);
    const bi = locations.reduce((a, l) => a + (l.bi_value ?? 0), 0);
    scheduleTotals.building = b || null;
    scheduleTotals.contents = c || null;
    scheduleTotals.bi = bi || null;
    scheduleTotals.total = b + c + bi || null;
  }

  const extracted: ExtractedData = {
    application: appRes.data,
    locations,
    schedule_totals: scheduleTotals,
    loss_runs: lossRes.data,
  };

  // ── Stage 3: Reconciliation ───────────────────────────────────────────────
  emit({ type: "stage", stage: "reconcile", status: "start", message: "Reconciliation agent is cross-checking totals, conflicts and missing information…" });
  const deterministic = runDeterministicChecks(extracted, docs, input.receivedAt);
  const recResult = await runAgent<ReconcileOutput>({
    agent: "reconcile",
    name: "Reconciliation",
    role: "Cross-checks arithmetic, document consistency and completeness; frames conflicts and broker requests",
    call: async () => {
      const { data, usage } = await llmJson<any>({
        system: RECONCILE_SYSTEM,
        user: buildReconcileUser({
          extracted,
          checks: deterministic.checks,
          conflicts: deterministic.conflicts,
          gaps: deterministic.gaps,
          insuredName: extracted.application.insured.legal_name,
        }),
        maxTokens: 1400,
      });
      const merged = mergeReconcile({ deterministic, llmRaw: data });
      return { data: merged, usage };
    },
    summarize: (d) => `${d.checks.filter((c) => c.status === "pass").length} checks passed, ${d.conflicts.length} conflict(s), ${d.gaps.length} gap(s) · data quality ${d.dataQuality}%`,
  });
  if (!recResult.data) throw new Error(`Reconciliation agent failed: ${recResult.run.error}`);
  const reconcile = recResult.data;
  logRun(recResult.run);

  // ── Stage 4: Appetite & Risk review ───────────────────────────────────────
  emit({ type: "stage", stage: "risk", status: "start", message: "Appetite & Risk agent is applying Appetite Guide v3.2 rule by rule…" });
  const premium = calculateIndicativePremium(extracted, docs);
  const ledgerWithRec = buildFactLedger(extracted, reconcile, deterministic.lossStats, premium, docs);
  const riskResult = await runAgent<RiskOutput>({
    agent: "risk",
    name: "Appetite & Risk Review",
    role: "The first read — evaluates every appetite rule against the fact ledger and drafts the underwriter brief",
    call: async () => {
      const { data, usage } = await llmJson<any>({
        system: RISK_SYSTEM,
        user: buildRiskUser({
          ledger: ledgerWithRec,
          checks: reconcile.checks,
          conflicts: reconcile.conflicts,
          gaps: reconcile.gaps,
          lossStats: deterministic.lossStats,
          today: startedIso.slice(0, 10),
        }),
        maxTokens: 1800,
      });
      const normalized = normalizeRiskOutput(data, ledgerWithRec, extracted, deterministic.lossStats, premium.total, reconcile);
      return { data: normalized, usage };
    },
    summarize: (d) => `${d.rule_results.filter((r) => r.triggered).length} rule trigger(s); ${d.risk_highlights.length} highlight(s)`,
  });
  if (!riskResult.data) throw new Error(`Appetite & Risk Review agent failed: ${riskResult.run.error}`);
  const risk = riskResult.data;
  logRun(riskResult.run);

  const recommendation = deriveRecommendation({
    risk,
    reconcile,
    extracted,
    premium,
    ledger: ledgerWithRec,
    nowIso: new Date().toISOString(),
  });

  // ── Stage 5: Broker follow-up draft ───────────────────────────────────────
  let followup: Followup | null = null;
  if (reconcile.gaps.length > 0) {
    emit({ type: "stage", stage: "draft", status: "start", message: "Broker Follow-up agent is drafting the information request…" });
    const draftResult = await runAgent<{ subject: string; body: string; items: string[] }>({
      agent: "draft",
      name: "Broker Follow-up Draft",
      role: "Drafts the broker email requesting the missing information or clarification",
      call: async () => {
        const { data, usage } = await llmJson<any>({
          system: DRAFT_SYSTEM,
          user: buildDraftUser({
            insuredName: extracted.application.insured.legal_name || index.insured_name || "the insured",
            ref: input.ref,
            brokerContact: input.broker.contactName,
            brokerAgency: input.broker.agency,
            effectiveDate: extracted.application.request.effective_date,
            gaps: reconcile.gaps.map((g) => ({ title: g.title, detail: g.detail, whatToRequest: g.whatToRequest })),
            conflicts: reconcile.conflicts.map((c) => ({ title: c.title, detail: c.detail, resolution: c.resolution })),
            signedBy: "Maya Chen, Underwriting Assistant",
          }),
          maxTokens: 800,
        });
        const subject = str(data?.subject) || `Information needed: ${extracted.application.insured.legal_name || input.ref} — ${input.ref}`;
        let bodyText = str(data?.body) || "";
        const looksLikeEmail = bodyText.length >= 90 && /^(hi|hello|dear)\b/i.test(bodyText.trim()) && /(tarnfield|regards|thank you|thanks)/i.test(bodyText);
        if (!looksLikeEmail) {
          bodyText = fallbackFollowupBody(input, extracted, reconcile);
        }
        const items = Array.isArray(data?.items) && data.items.length ? data.items.map(String) : reconcile.gaps.map((g) => g.title);
        return { data: { subject, body: bodyText, items }, usage };
      },
      summarize: (d) => `Draft ready — ${d.items.length} item(s) requested from ${input.broker.contactName}`,
    });
    logRun(draftResult.run);
    const draft = draftResult.data || {
      subject: `Information needed: ${extracted.application.insured.legal_name || input.ref} — ${input.ref}`,
      body: fallbackFollowupBody(input, extracted, reconcile),
      items: reconcile.gaps.map((g) => g.title),
    };
    followup = {
      id: newId("fup"),
      createdAt: new Date().toISOString(),
      subject: draft.subject,
      body: draft.body,
      items: draft.items,
      status: "draft",
    };
  }

  // ── Assemble submission ───────────────────────────────────────────────────
  const facts = buildDisplayFacts(extracted, docs);
  const tiv = extracted.schedule_totals.total ?? extracted.application.request.property_limit ?? null;
  const authorityAssignee = recommendation.authority === "cuo" ? "u_elena" : recommendation.authority === "senior" ? "u_priya" : "u_jordan";
  const assigneeId = recommendation.outcome === "request_info" ? "u_maya" : authorityAssignee;
  const status = recommendation.outcome === "request_info" ? "needs_info" : "ready";
  const insuredName = extracted.application.insured.legal_name || index.insured_name || "Unknown insured";

  const events: AuditEvent[] = [];
  let chain = await appendChained(events, {
    id: newId("evt"),
    at: input.receivedAt,
    actor: { kind: "broker", name: input.broker.contactName, role: input.broker.agency },
    action: "submission.received",
    summary: `Submission received from ${input.broker.agency} with ${docs.length} document(s)`,
    detail: input.email.subject,
    meta: { ref: input.ref, documents: docs.map((d) => ({ id: d.id, filename: d.filename, sha256: d.sha256 })) },
  });
  for (const run of orderedRuns) {
    chain = await appendChained(chain, {
      id: newId("evt"),
      at: run.finishedAt,
      actor: { kind: "agent", name: run.name },
      action: `agent.${run.agent}`,
      summary: `${run.name}: ${run.summary}`,
      detail: run.status === "failed" ? run.error : undefined,
      meta: { runId: run.id, model: run.model, provider: run.provider, tokensIn: run.tokensIn, tokensOut: run.tokensOut, durationMs: run.durationMs },
    });
  }
  chain = await appendChained(chain, {
    id: newId("evt"),
    at: new Date().toISOString(),
    actor: { kind: "agent", name: "Underwriting Desk" },
    action: "first_read.prepared",
    summary: `First read prepared — ${recommendation.headline}`,
    detail: `Guide v${recommendation.guideVersion}. Authority required: ${AUTHORITY_LABEL[recommendation.authority]}. Indicative premium ${fmtMoney(recommendation.premium.total)}.`,
    meta: { recommendationId: recommendation.id, outcome: recommendation.outcome, authority: recommendation.authority, guideVersion: APPETITE_VERSION },
  });

  const submission: Submission = {
    id: input.id || newId("sub"),
    ref: input.ref,
    receivedAt: input.receivedAt,
    status,
    priority: recommendation.outcome === "request_info" ? "normal" : "normal",
    email: { ...input.email, receivedAt: input.receivedAt },
    broker: input.broker,
    documents: docs,
    agentRuns: orderedRuns,
    facts,
    extracted,
    index,
    reconcile,
    risk,
    recommendation,
    followup,
    decisions: [],
    events: chain,
    assigneeId,
    insuredName,
    lineOfBusiness: extracted.application.request.lines_of_business.join("; ") || index.line_of_business,
    tiv,
    brokerName: input.broker.agency,
    preparedAt: new Date().toISOString(),
    runError: null,
  };
  emit({ type: "done", submission });
  return submission;
}

function fallbackFollowupBody(input: PipelineInput, extracted: ExtractedData, reconcile: ReconcileOutput): string {
  const items = reconcile.gaps.map((g) => `- ${g.whatToRequest}`).join("\n");
  return `Hi ${input.broker.contactName.split(" ")[0] || "there"},

Thank you for sending the submission for ${extracted.application.insured.legal_name || input.ref} (${input.ref}). We have completed our first pass on the package. To finish the first read, could you please send or confirm the following:

${items}

We need these to keep the file on track for the requested effective date${extracted.application.request.effective_date ? ` of ${extracted.application.request.effective_date}` : ""}.

Thank you,
Maya Chen
Underwriting Assistant
Tarnfield Commercial Insurance — Underwriting Desk`;
}

// ── Post-decision broker email draft (used by the app when a human records a decision) ──
export async function draftBrokerReply(args: {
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
}): Promise<{ subject: string; body: string }> {
  try {
    const { data } = await llmJson<any>({
      system: BROKER_REPLY_SYSTEM,
      user: buildBrokerReplyUser(args),
      maxTokens: 900,
    });
    const subject = str(data?.subject);
    const body = str(data?.body);
    const looksLikeEmail = !!body && body.length >= 120 && /^(hi|hello|dear)\b/i.test(body.trim()) && /(tarnfield|regards|sincerely|best)/i.test(body);
    if (subject && looksLikeEmail) return { subject, body };
  } catch {
    // fall through to template
  }
  return templateBrokerReply(args);
}

export function templateBrokerReply(args: {
  insuredName: string;
  ref: string;
  brokerContact: string;
  outcome: string;
  rationale: string;
  conditions: string[];
  quotedPremium: number | null;
  effectiveDate: string | null;
  underwriterName: string;
  underwriterTitle: string;
}): { subject: string; body: string } {
  const first = args.brokerContact.split(" ")[0] || "there";
  if (args.outcome === "quote") {
    return {
      subject: `Quote indication — ${args.insuredName} (${args.ref})`,
      body: `Hi ${first},

Thank you for the submission for ${args.insuredName}. We are pleased to offer terms for the requested program${args.effectiveDate ? `, effective ${args.effectiveDate}` : ""}.

Indicative annual premium: ${args.quotedPremium ? fmtMoney(args.quotedPremium) : "to be confirmed on binding"}.

This indication is subject to the following conditions:
${args.conditions?.length ? args.conditions.map((c) => `- ${c}`).join("\n") : "- Satisfactory review of the final signed application and current loss runs"}

Binding is subject to our receipt of the signed application, the conditions above, and confirmation that no material changes have occurred. Please let me know if you have any questions.

Best regards,
${args.underwriterName}
${args.underwriterTitle}
Tarnfield Commercial Insurance`,
    };
  }
  if (args.outcome === "decline") {
    return {
      subject: `Submission decision — ${args.insuredName} (${args.ref})`,
      body: `Hi ${first},

Thank you for sending us the submission for ${args.insuredName}. After review, we are unable to offer terms on this program.

Reason for declination: ${args.rationale}

We appreciate the opportunity to look at this risk and are happy to review a revised submission if the exposure or values change materially.

Best regards,
${args.underwriterName}
${args.underwriterTitle}
Tarnfield Commercial Insurance`,
    };
  }
  return {
    subject: `Submission referred — ${args.insuredName} (${args.ref})`,
    body: `Hi ${first},

Thank you for the submission for ${args.insuredName}. The file has been referred to our senior underwriting desk for review, and we will come back to you shortly with our position.

Best regards,
${args.underwriterName}
${args.underwriterTitle}
Tarnfield Commercial Insurance`,
  };
}

// Re-exported for tests/tools
export { buildFactLedger, computeLossStats, runDeterministicChecks, deriveRecommendation };
export async function hashDocumentText(text: string): Promise<string> {
  return sha256Hex(text);
}
