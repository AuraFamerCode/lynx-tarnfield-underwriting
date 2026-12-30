import {
  APPETITE_VERSION,
  AUTHORITY_LABEL,
  AUTHORITY_LIMITS,
  CLASS_LABELS,
  PRICING_GUIDE,
  RULE_BY_ID,
  classifyRisk,
  maxAuthority,
  requiredAuthorityForSize,
} from "../appetite";
import { fmtMoney } from "../format";
import type {
  Authority,
  CheckStatus,
  Conflict,
  DataCheck,
  EvidenceRef,
  ExtractedData,
  ExtractedFact,
  ExtractedLossRuns,
  Gap,
  PremiumIndication,
  PremiumLine,
  Recommendation,
  RecommendationReason,
  ReconcileOutput,
  RiskOutput,
  RuleResult,
  Severity,
  SubmissionDocument,
} from "../types";

// ── Date helpers ────────────────────────────────────────────────────────────
export function parseLooseDate(input: string | null | undefined): Date | null {
  if (!input) return null;
  const s = input.trim();
  if (!s || /n\/a|none/i.test(s)) return null;
  // ISO
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  // US MM/DD/YYYY
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (us) return new Date(Number(us[3]), Number(us[1]) - 1, Number(us[2]));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function monthsBetween(earlier: Date, later: Date): number {
  return (later.getTime() - earlier.getTime()) / (30.44 * 24 * 3600 * 1000);
}

export function nameCore(s: string | null | undefined): string {
  return (s || "")
    .toLowerCase()
    .replace(/\b(llc|l\.l\.c\.?|lp|l\.p\.?|inc|incorporated|co|corp|corporation|pllc|p\.l\.l\.c|ltd|limited|company|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function roundTo(n: number, step = 10): number {
  return Math.round(n / step) * step;
}

// ── Loss history calculations ───────────────────────────────────────────────
export type LossStats = {
  lossRunsPresent: boolean;
  asOf: string | null;
  totalClaims: number;
  glCount36m: number;
  glTotal36m: number;
  glLargest: number;
  glAnyOver100k: boolean;
  propertyCount60mOver25k: number;
  propertyTotal60mOver25k: number;
  propertyCount60m: number;
  openReserves: number;
  byLine: { line: string; count: number; paid: number; reserved: number }[];
};

export function computeLossStats(lossRuns: ExtractedLossRuns | null, receivedAt: string): LossStats {
  const base: LossStats = {
    lossRunsPresent: !!lossRuns,
    asOf: lossRuns?.as_of ?? null,
    totalClaims: 0,
    glCount36m: 0,
    glTotal36m: 0,
    glLargest: 0,
    glAnyOver100k: false,
    propertyCount60mOver25k: 0,
    propertyTotal60mOver25k: 0,
    propertyCount60m: 0,
    openReserves: 0,
    byLine: [],
  };
  if (!lossRuns) return base;
  const claims = lossRuns.claims || [];
  base.totalClaims = claims.length;
  const ref = parseLooseDate(lossRuns.as_of) ?? parseLooseDate(receivedAt) ?? new Date();
  const byLine = new Map<string, { line: string; count: number; paid: number; reserved: number }>();
  for (const c of claims) {
    const line = c.line || "Other";
    const row = byLine.get(line) ?? { line, count: 0, paid: 0, reserved: 0 };
    row.count += 1;
    row.paid += c.paid ?? 0;
    row.reserved += c.reserved ?? 0;
    byLine.set(line, row);
    base.openReserves += c.reserved ?? 0;
    const d = parseLooseDate(c.date);
    const age = d ? monthsBetween(d, ref) : 0;
    const total = (c.paid ?? 0) + (c.reserved ?? 0);
    if (line === "GL") {
      if (age <= 36) {
        base.glCount36m += 1;
        base.glTotal36m += total;
      }
      base.glLargest = Math.max(base.glLargest, total);
      if (total > 100_000) base.glAnyOver100k = true;
    }
    if (line === "Property") {
      if (age <= 60) {
        base.propertyCount60m += 1;
        if (total > 25_000) {
          base.propertyCount60mOver25k += 1;
          base.propertyTotal60mOver25k += total;
        }
      }
    }
  }
  base.byLine = [...byLine.values()];
  return base;
}

// ── Schedule totals from parsed sheet ───────────────────────────────────────
export function scheduleTotalsFromTable(doc: SubmissionDocument | undefined): { building: number | null; contents: number | null; bi: number | null; total: number | null } {
  const empty = { building: null, contents: null, bi: null, total: null };
  if (!doc?.table) return empty;
  const idx = (re: RegExp) => doc.table!.columns.findIndex((c) => re.test(c));
  const iB = idx(/building/i);
  const iC = idx(/contents/i);
  const iBi = idx(/bi\s*\/|business/i);
  const iT = idx(/^total/i);
  const pick = (arr: (string | number | null | undefined)[] | undefined, i: number) => (i >= 0 && arr && typeof arr[i] === "number" ? (arr[i] as number) : null);
  if (doc.table.totals && doc.table.totals.some((v) => typeof v === "number")) {
    return { building: pick(doc.table.totals, iB), contents: pick(doc.table.totals, iC), bi: pick(doc.table.totals, iBi), total: pick(doc.table.totals, iT) };
  }
  let b = 0, c = 0, bi = 0, any = false;
  for (const row of doc.table.rows) {
    const vb = pick(row, iB), vc = pick(row, iC), vbi = pick(row, iBi);
    if (vb !== null || vc !== null || vbi !== null) any = true;
    b += vb ?? 0;
    c += vc ?? 0;
    bi += vbi ?? 0;
  }
  if (!any) return empty;
  const t = pick(doc.table.totals, iT) ?? b + c + bi;
  return { building: b, contents: c, bi, total: t };
}

// ── Indicative premium ──────────────────────────────────────────────────────
export function calculateIndicativePremium(extracted: ExtractedData, docs?: SubmissionDocument[]): PremiumIndication {
  const app = extracted.application;
  const lines = (app.request.lines_of_business || []).map((l) => l.toLowerCase());
  const wantsProperty = lines.some((l) => l.includes("property"));
  const wantsGL = lines.some((l) => l.includes("general liability") || l === "gl");
  const opsText = `${app.insured.operations_description || ""} ${app.insured.naics || ""}`;
  const occText = (extracted.locations || []).map((l) => l.occupancy).join(" ");
  const riskClass = classifyRisk(opsText, [occText]);
  const scheduleTotal = extracted.schedule_totals.total ?? null;
  const appLimit = app.request.property_limit ?? null;
  const tiv = scheduleTotal && scheduleTotal > 0 ? scheduleTotal : appLimit;

  const priceLines: PremiumLine[] = [];
  const notes: string[] = [];

  // Property
  let property: number | null = null;
  if (wantsProperty && tiv && tiv > 0) {
    const occMult = PRICING_GUIDE.property.occupancyMultiplier[riskClass] ?? PRICING_GUIDE.property.occupancyMultiplier.other;
    let raw = 0;
    let windTiv = 0;
    const locs = extracted.locations.length ? extracted.locations : [];
    if (locs.length) {
      for (const loc of locs) {
        const locTotal = (loc.building_value ?? 0) + (loc.contents_value ?? 0) + (loc.bi_value ?? 0);
        const construction = (loc.construction || "").toLowerCase();
        const rate = /frame|wood/.test(construction)
          ? PRICING_GUIDE.property.constructionRatePer100.frame
          : /fire/.test(construction)
            ? PRICING_GUIDE.property.constructionRatePer100["fire resistive"]
            : PRICING_GUIDE.property.constructionRatePer100.masonry;
        raw += (locTotal / 100) * rate;
        if (loc.wind_zone) windTiv += locTotal;
      }
    } else {
      raw = (tiv / 100) * PRICING_GUIDE.property.defaultConstruction;
    }
    raw = raw * occMult;
    const windLoad = (windTiv / 100) * PRICING_GUIDE.property.coastalWindLoadingPer100;
    property = Math.max(PRICING_GUIDE.property.minPremium, roundTo(raw + windLoad));
    priceLines.push({
      label: "Property",
      basis: `TIV ${fmtMoney(tiv)} × construction rate × ${occMult.toFixed(2)} ${riskClass.replace(/_/g, " ")} factor${windLoad > 0 ? ` + coastal wind loading on ${fmtMoney(windTiv)}` : ""}${property === PRICING_GUIDE.property.minPremium ? " (minimum premium applied)" : ""}`,
      amount: property,
    });
    if (windLoad > 0) notes.push(`Coastal wind loading applied to ${fmtMoney(windTiv)} of values in a designated wind zone.`);
  }

  // GL
  let gl: number | null = null;
  let liquor: number | null = null;
  if (wantsGL) {
    const revenue = app.insured.annual_revenue ?? 0;
    const rate = PRICING_GUIDE.gl.ratePerMillionRevenue[riskClass] ?? PRICING_GUIDE.gl.ratePerMillionRevenue.other;
    let amount = (revenue / 1_000_000) * rate;
    const minApplied = amount < PRICING_GUIDE.gl.minPremium;
    amount = Math.max(PRICING_GUIDE.gl.minPremium, roundTo(amount));
    gl = amount;
    priceLines.push({
      label: "General liability",
      basis: `Revenue ${fmtMoney(revenue)} × $${rate} per $1M (${riskClass.replace(/_/g, " ")})${minApplied ? " (minimum premium applied)" : ""}`,
      amount,
    });
    const servesLiquor =
      app.request.liquor_requested ||
      /liquor|bar service|full bar|taproom|on-premises|on premises|serves alcohol/i.test(opsText) ||
      ["restaurant", "event_venue", "brewing"].includes(riskClass);
    if (servesLiquor) {
      liquor = PRICING_GUIDE.gl.liquorAddOn;
      priceLines.push({ label: "Liquor exposure", basis: "On-premises liquor service / liquor liability requested", amount: liquor });
      notes.push("Liquor exposure loading included; confirm liquor liability limit and service controls.");
    }
  }

  const total = (property ?? 0) + (gl ?? 0) + (liquor ?? 0);
  const low = roundTo(total * (1 - PRICING_GUIDE.range));
  const high = roundTo(total * (1 + PRICING_GUIDE.range));
  if (scheduleTotal && appLimit && Math.abs(scheduleTotal - appLimit) / Math.max(scheduleTotal, appLimit) > 0.02) {
    notes.push(
      `Priced on schedule total ${fmtMoney(scheduleTotal)}; application states ${fmtMoney(appLimit)}. Indicative premium will change once the value discrepancy is resolved.`
    );
  }
  notes.push(`Indicative only — Tarnfield class rate guide ${PRICING_GUIDE.version}; excludes taxes, fees and schedule credits. Not a quote.`);

  return { property, gl, liquor, total, low, high, lines: priceLines, notes };
}

// ── Deterministic checks ────────────────────────────────────────────────────
export type ChecksResult = {
  checks: DataCheck[];
  conflicts: Conflict[];
  gaps: Gap[];
  lossStats: LossStats;
};

function q(doc: SubmissionDocument | undefined, quote: string, locator?: string): EvidenceRef[] {
  if (!doc) return [];
  return [{ docId: doc.id, quote: quote.slice(0, 260), locator }];
}

export function runDeterministicChecks(extracted: ExtractedData, docs: SubmissionDocument[], receivedAt: string): ChecksResult {
  const checks: DataCheck[] = [];
  const conflicts: Conflict[] = [];
  const gaps: Gap[] = [];
  const app = extracted.application;
  const docByType = (t: SubmissionDocument["docType"]) => docs.find((d) => d.docType === t);
  const appDoc = docByType("application");
  const schedDoc = docByType("schedule");
  const lossDoc = docByType("loss_runs");
  const finDoc = docByType("financials");
  const lines = (app.request.lines_of_business || []).map((l) => l.toLowerCase());
  const wantsProperty = lines.some((l) => l.includes("property"));
  const wantsGL = lines.some((l) => l.includes("general liability") || l === "gl");
  const lossStats = computeLossStats(extracted.loss_runs, receivedAt);

  const addCheck = (c: DataCheck) => checks.push(c);

  // 1 — Required documents
  addCheck({
    id: "docs_application",
    label: "ACORD application present",
    status: appDoc ? "pass" : "fail",
    detail: appDoc ? "ACORD 125 application included in the package." : "No ACORD application found in the package.",
    blocking: !appDoc,
    severity: appDoc ? undefined : "high",
  });
  if (!appDoc) {
    gaps.push({ id: "gap_application", checkId: "docs_application", title: "ACORD application missing", detail: "The package does not include the ACORD 125 application.", severity: "high", blocking: true, whatToRequest: "Completed ACORD 125 application with property and general liability sections." });
  }

  addCheck({
    id: "docs_loss_runs",
    label: "Five-year loss runs present",
    status: lossDoc ? "pass" : "fail",
    detail: lossDoc ? "Loss runs included in the package." : "No loss runs were included with the submission.",
    blocking: !lossDoc,
    severity: lossDoc ? undefined : "high",
  });
  if (!lossDoc) {
    gaps.push({
      id: "gap_loss_runs",
      checkId: "docs_loss_runs",
      title: "Five-year loss runs missing",
      detail: "The package does not include loss runs, so claim frequency and loss ratios cannot be verified. The first read cannot be completed without them.",
      severity: "high",
      blocking: true,
      whatToRequest: "Five-year loss runs (or loss runs since inception) from the current carrier, dated within the last 12 months.",
    });
  } else if (extracted.loss_runs?.as_of) {
    const asOf = parseLooseDate(extracted.loss_runs.as_of);
    if (asOf && monthsBetween(asOf, parseLooseDate(receivedAt) || new Date()) > 15) {
      addCheck({
        id: "loss_runs_currency",
        label: "Loss runs dated within 12 months",
        status: "warn",
        detail: `Loss runs are dated ${extracted.loss_runs.as_of} — more than 12 months old.`,
        blocking: false,
        severity: "medium",
      });
      gaps.push({
        id: "gap_loss_runs_stale",
        checkId: "loss_runs_currency",
        title: "Loss runs are more than 12 months old",
        detail: `The loss runs provided are dated ${extracted.loss_runs.as_of}.`,
        severity: "medium",
        blocking: false,
        whatToRequest: "Updated loss runs dated within the last 12 months.",
      });
    }
  }

  if (wantsProperty && !schedDoc) {
    addCheck({ id: "docs_schedule", label: "Statement of values present", status: "fail", detail: "Property coverage requested but no statement of values was included.", blocking: true, severity: "high" });
    gaps.push({ id: "gap_schedule", checkId: "docs_schedule", title: "Statement of values missing", detail: "Property coverage is requested without a schedule of locations and values.", severity: "high", blocking: true, whatToRequest: "Statement of values listing every location, construction, occupancy and building/contents/BI values." });
  } else if (schedDoc) {
    addCheck({ id: "docs_schedule", label: "Statement of values present", status: "pass", detail: "Statement of values included in the package." });
  }

  const tivForFinancials = extracted.schedule_totals.total ?? app.request.property_limit ?? 0;
  if (tivForFinancials >= 10_000_000) {
    if (!finDoc) {
      addCheck({ id: "docs_financials", label: "Financial summary present (TIV ≥ $10M)", status: "fail", detail: `Total insured value is ${fmtMoney(tivForFinancials)} — financial statements are required at $10M and above.`, blocking: true, severity: "medium" });
      gaps.push({ id: "gap_financials", checkId: "docs_financials", title: "Financial summary missing", detail: `TIV ${fmtMoney(tivForFinancials)} requires a financial summary under the submission checklist.`, severity: "medium", blocking: true, whatToRequest: "Most recent fiscal-year financial summary or statements (revenue, EBITDA, net worth)." });
    } else {
      addCheck({ id: "docs_financials", label: "Financial summary present (TIV ≥ $10M)", status: "pass", detail: "Financial summary included; required at this TIV." });
    }
  }

  // 2 — Schedule completeness & arithmetic
  if (schedDoc && schedDoc.table) {
    const missing: string[] = [];
    const locs = extracted.locations || [];
    for (const loc of locs) {
      if (loc.building_value === null || loc.building_value === undefined) missing.push(`${loc.id} building value`);
      if (loc.contents_value === null || loc.contents_value === undefined) missing.push(`${loc.id} contents value`);
    }
    if (missing.length) {
      addCheck({
        id: "schedule_completeness",
        label: "Schedule values complete",
        status: "fail",
        detail: `Missing values on the statement of values: ${missing.join(", ")}. The schedule total excludes the missing values.`,
        blocking: false,
        severity: "medium",
        evidence: q(schedDoc, `Statement of values — missing ${missing.join(", ")}`, "Schedule"),
      });
      gaps.push({
        id: "gap_schedule_values",
        checkId: "schedule_completeness",
        title: "Incomplete values on the statement of values",
        detail: `The schedule is missing ${missing.join(", ")}. The stated total does not include the missing value(s).`,
        severity: "medium",
        blocking: false,
        whatToRequest: `Provide the missing schedule value(s): ${missing.join(", ")}.`,
      });
    } else {
      addCheck({ id: "schedule_completeness", label: "Schedule values complete", status: "pass", detail: "All scheduled locations have building and contents values." });
    }

    const tableTotals = scheduleTotalsFromTable(schedDoc);
    if (tableTotals.total !== null) {
      const rowSum = (extracted.locations || []).reduce((acc, l) => acc + (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0), 0);
      const diff = Math.abs(rowSum - tableTotals.total);
      addCheck({
        id: "schedule_arithmetic",
        label: "Schedule totals recomputed",
        status: diff <= Math.max(1000, tableTotals.total * 0.01) ? "pass" : "warn",
        detail: `Schedule total ${fmtMoney(tableTotals.total)}; extracted location rows sum to ${fmtMoney(rowSum)}.`,
      });
    }

    // TIV vs application stated limit
    const scheduleTotal = extracted.schedule_totals.total;
    const appLimit = app.request.property_limit;
    if (scheduleTotal && appLimit) {
      const diff = Math.abs(scheduleTotal - appLimit);
      const pct = diff / Math.max(scheduleTotal, appLimit);
      if (pct > 0.02) {
        const appEv = q(appDoc, `Property — Total Insured Value (as stated): ${fmtMoney(appLimit)}`, "Section 3 — Coverage Requested");
        const schedEv = q(schedDoc, `TOTAL row: ${fmtMoney(scheduleTotal)} (building ${fmtMoney(tableTotals.building)}, contents ${fmtMoney(tableTotals.contents)}, BI ${fmtMoney(tableTotals.bi)})`, "TOTAL row");
        const detail = `Application states total insured value of ${fmtMoney(appLimit)}; the statement of values totals ${fmtMoney(scheduleTotal)} (difference ${fmtMoney(diff)}, ${(pct * 100).toFixed(0)}%). This can change the authority level and rating basis.`;
        addCheck({ id: "tiv_vs_schedule", label: "Application TIV agrees with statement of values", status: "fail", detail, blocking: pct > 0.05, severity: pct > 0.05 ? "high" : "medium", evidence: [...appEv, ...schedEv] });
        conflicts.push({
          id: "conf_tiv_vs_schedule",
          checkId: "tiv_vs_schedule",
          title: "Total insured value differs between application and statement of values",
          severity: pct > 0.05 ? "high" : "medium",
          detail,
          sides: [
            { source: "ACORD 125 application", value: fmtMoney(appLimit), evidence: appEv },
            { source: "Statement of values (TOTAL row)", value: fmtMoney(scheduleTotal), evidence: schedEv },
          ],
          resolution: `Confirm the binding total insured value with the broker before binding. Application figure is ${fmtMoney(appLimit)}; schedule sums to ${fmtMoney(scheduleTotal)}.`,
        });
        if (pct > 0.05) {
          gaps.push({
            id: "gap_tiv_conflict",
            checkId: "tiv_vs_schedule",
            title: "Confirm total insured value",
            detail: `Application states ${fmtMoney(appLimit)} but the attached schedule totals ${fmtMoney(scheduleTotal)}.`,
            severity: "high",
            blocking: true,
            whatToRequest: `Confirm the correct total insured value (application ${fmtMoney(appLimit)} vs. schedule ${fmtMoney(scheduleTotal)}) and provide a corrected application or schedule.`,
          });
        }
      } else {
        addCheck({ id: "tiv_vs_schedule", label: "Application TIV agrees with statement of values", status: "pass", detail: `Application ${fmtMoney(appLimit)} agrees with schedule total ${fmtMoney(scheduleTotal)}.` });
      }
    }
  }

  // 3 — Revenue consistency with financial summary
  const appRevenue = app.insured.annual_revenue;
  const finRevenue = app.financials.revenue;
  if (appRevenue && finRevenue) {
    const pct = Math.abs(appRevenue - finRevenue) / Math.max(appRevenue, finRevenue);
    if (pct > 0.05) {
      const detail = `Application revenue ${fmtMoney(appRevenue)} differs from the financial summary ${fmtMoney(finRevenue)}.`;
      const appEv = q(appDoc, `Annual Revenue: ${fmtMoney(appRevenue)}`, "Section 2 — Applicant Information");
      const finEv = q(finDoc, `Revenue (latest fiscal year): ${fmtMoney(finRevenue)}`, "Summary financials");
      addCheck({ id: "revenue_vs_financials", label: "Revenue agrees with financial summary", status: "fail", detail, blocking: false, severity: "medium", evidence: [...appEv, ...finEv] });
      conflicts.push({
        id: "conf_revenue",
        checkId: "revenue_vs_financials",
        title: "Annual revenue differs between application and financial summary",
        severity: "medium",
        detail,
        sides: [
          { source: "ACORD 125 application", value: fmtMoney(appRevenue), evidence: appEv },
          { source: "Financial summary", value: fmtMoney(finRevenue), evidence: finEv },
        ],
        resolution: "Confirm which revenue figure is correct; GL rating uses annual revenue.",
      });
    } else {
      addCheck({ id: "revenue_vs_financials", label: "Revenue agrees with financial summary", status: "pass", detail: `Application revenue ${fmtMoney(appRevenue)} agrees with financial summary ${fmtMoney(finRevenue)}.` });
    }
  }

  // 4 — Named insured consistency across documents
  const core = nameCore(app.insured.legal_name);
  if (core) {
    const checkDoc = (doc: SubmissionDocument | undefined, label: string) => {
      if (!doc) return;
      const normalized = doc.text.toLowerCase().replace(/\b(llc|l\.l\.c|lp|l\.p|inc|incorporated|co|corp|corporation|pllc|ltd|company|the)\b/g, " ").replace(/[^a-z0-9]+/g, " ");
      const tokens = core.split(" ").filter((t) => t.length > 2).slice(0, 3);
      const hit = tokens.length > 0 && tokens.every((t) => normalized.includes(t));
      if (!hit) {
        addCheck({
          id: `name_${doc.docType}`,
          label: `Named insured matches on ${label}`,
          status: "warn",
          detail: `The application names "${app.insured.legal_name}", which was not found verbatim in the ${label.toLowerCase()}.`,
          severity: "low",
        });
      }
    };
    checkDoc(schedDoc, "Statement of values");
    checkDoc(lossDoc, "Loss runs");
    if (!checks.some((c) => c.id.startsWith("name_"))) {
      addCheck({ id: "name_consistency", label: "Named insured consistent across documents", status: "pass", detail: "Insured name on the application matches the schedule and loss runs." });
    }
  }

  // 5 — Essential fields
  const missingFields: string[] = [];
  if (!app.insured.legal_name) missingFields.push("named insured");
  if (!app.insured.operations_description) missingFields.push("operations description");
  if (!app.insured.annual_revenue) missingFields.push("annual revenue");
  if (!app.insured.payroll) missingFields.push("payroll");
  if (!app.request.effective_date) missingFields.push("effective date");
  if (wantsProperty && !app.request.property_deductible) missingFields.push("property deductible");
  if (wantsGL && (!app.request.gl_occurrence_limit || !app.request.gl_aggregate_limit)) missingFields.push("GL limits");
  if (wantsProperty && !(extracted.locations || []).length) missingFields.push("scheduled locations");
  if (missingFields.length) {
    addCheck({ id: "required_fields", label: "Essential submission fields present", status: "fail", detail: `Missing from the package: ${missingFields.join(", ")}.`, blocking: true, severity: "high" });
    gaps.push({
      id: "gap_required_fields",
      checkId: "required_fields",
      title: "Essential information missing",
      detail: `The package is missing: ${missingFields.join(", ")}.`,
      severity: "high",
      blocking: true,
      whatToRequest: `Provide the following: ${missingFields.join(", ")}.`,
    });
  } else {
    addCheck({ id: "required_fields", label: "Essential submission fields present", status: "pass", detail: "Named insured, operations, revenue, payroll, effective date, limits and deductibles extracted." });
  }

  // 6 — Effective date / short fuse
  const eff = parseLooseDate(app.request.effective_date);
  const rec = parseLooseDate(receivedAt);
  if (eff && rec) {
    const days = (eff.getTime() - rec.getTime()) / (24 * 3600 * 1000);
    if (days < 0) {
      addCheck({ id: "effective_date", label: "Effective date", status: "warn", detail: `Requested effective date ${app.request.effective_date} is in the past.`, severity: "medium" });
    } else if (days < 14) {
      addCheck({ id: "effective_date", label: "Effective date", status: "warn", detail: `Short fuse — requested effective date is ${Math.max(0, Math.round(days))} days after receipt.` });
    } else {
      addCheck({ id: "effective_date", label: "Effective date", status: "pass", detail: `Requested effective date ${app.request.effective_date}.` });
    }
  }

  // 7 — Loss history calculations (always logged)
  if (lossDoc) {
    if (lossStats.totalClaims === 0) {
      addCheck({ id: "loss_stats", label: "Loss history calculations", status: "pass", detail: "No losses reported in the loss run period." });
    } else {
      const parts: string[] = [];
      parts.push(`${lossStats.glCount36m} GL claim(s) in 36 months (${fmtMoney(lossStats.glTotal36m)})`);
      parts.push(`${lossStats.propertyCount60mOver25k} property claim(s) over $25k in 60 months (${fmtMoney(lossStats.propertyTotal60mOver25k)})`);
      if (lossStats.openReserves > 0) parts.push(`${fmtMoney(lossStats.openReserves)} open reserves`);
      addCheck({ id: "loss_stats", label: "Loss history calculations", status: lossStats.openReserves > 0 ? "warn" : "pass", detail: `Computed from loss runs: ${parts.join("; ")}.` });
    }
  }

  return { checks, conflicts, gaps, lossStats };
}

const EVIDENCE_PATTERNS: Record<string, { doc: "app" | "fin"; re: RegExp }> = {
  "insured.legal_name": { doc: "app", re: /Named Insured .+/i },
  "insured.years_in_business": { doc: "app", re: /Years in Business .+/i },
  "insured.operations_description": { doc: "app", re: /Description of Operations .+/i },
  "insured.annual_revenue": { doc: "app", re: /Annual Revenue \$[\d,]+/i },
  "insured.payroll": { doc: "app", re: /Total Payroll \$[\d,]+/i },
  "insured.prior_actions": { doc: "app", re: /Prior Actions \/ Remarks .+/i },
  "request.lines_of_business": { doc: "app", re: /Lines of Business .+/i },
  "request.effective_date": { doc: "app", re: /Effective Date \d{2}\/\d{2}\/\d{4}/i },
  "request.property_limit": { doc: "app", re: /Property — Total Insured Value \(as stated\) \$[\d,]+/i },
  "request.property_deductible": { doc: "app", re: /Property — Deductible .+/i },
  "request.gl_occurrence_limit": { doc: "app", re: /General Liability — Each Occurrence \$[\d,]+/i },
  "request.gl_aggregate_limit": { doc: "app", re: /General Liability — General Aggregate \$[\d,]+/i },
  "request.gl_deductible": { doc: "app", re: /General Liability — Deductible .+/i },
  "request.liquor_requested": { doc: "app", re: /Liquor Liability .+/i },
  "request.prior_carrier": { doc: "app", re: /Prior Carrier .+/i },
  "request.prior_premium": { doc: "app", re: /Prior Annual Premium \$[\d,]+/i },
  "request.reason_for_change": { doc: "app", re: /Reason for Change .+/i },
  "financials.revenue": { doc: "fin", re: /Revenue \$[\d,\s$]+/i },
  "financials.net_worth": { doc: "fin", re: /Net worth \$[\d,\s$]+/i },
};

function flatLower(s: string): string {
  return s.replace(/\s+/g, " ").toLowerCase().trim();
}

function quoteFromDoc(doc: SubmissionDocument | undefined, re: RegExp): string | null {
  if (!doc) return null;
  const flat = doc.text.replace(/\s+/g, " ");
  const m = re.exec(flat);
  if (!m) return null;
  const start = Math.max(0, m.index);
  return flat.slice(start, Math.min(flat.length, start + 140)).trim();
}

// ── Fact ledger (used for prompts, evidence resolution, and the record) ─────
export type LedgerEntry = { label: string; display: string; value: unknown; evidence: EvidenceRef[] };

export function buildFactLedger(
  extracted: ExtractedData,
  reconcile: ReconcileOutput | null,
  lossStats: LossStats,
  premium: PremiumIndication | null,
  docs: SubmissionDocument[]
): Record<string, LedgerEntry> {
  const ledger: Record<string, LedgerEntry> = {};
  const app = extracted.application;
  const appDoc = docs.find((d) => d.docType === "application");
  const schedDoc = docs.find((d) => d.docType === "schedule");
  const lossDoc = docs.find((d) => d.docType === "loss_runs");
  const finDoc = docs.find((d) => d.docType === "financials");
  const evFor = (path: string, fallbackDoc?: SubmissionDocument, fallbackQuote?: string): EvidenceRef[] => {
    const pattern = EVIDENCE_PATTERNS[path];
    const targetDoc = pattern ? (pattern.doc === "fin" ? finDoc : appDoc) : fallbackDoc;
    // 1. LLM evidence — only keep quotes that actually appear in the document
    const found = (app.evidence || []).filter((e) => e.locator === path).filter((e) => {
      const d = docs.find((x) => x.id === e.docId);
      if (!d || !e.quote) return false;
      const q = flatLower(e.quote);
      const t = flatLower(d.text);
      const probe = q.slice(0, Math.min(q.length, 40));
      return probe.length >= 6 && t.includes(probe);
    });
    if (found.length) {
      return found.slice(0, 2).map((e) => ({ docId: e.docId, quote: (e.quote || "").slice(0, 260), locator: path }));
    }
    // 2. Deterministic line lookup from the source document
    if (pattern) {
      const q = quoteFromDoc(targetDoc, pattern.re);
      if (targetDoc && q) return [{ docId: targetDoc.id, quote: q.slice(0, 200), locator: path }];
    }
    if (fallbackDoc && fallbackQuote) return [{ docId: fallbackDoc.id, quote: fallbackQuote.slice(0, 260) }];
    return [];
  };
  const put = (path: string, label: string, value: unknown, display: string, evidence: EvidenceRef[] = []) => {
    ledger[path] = { label, display, value, evidence };
  };

  put("insured.legal_name", "Named insured", app.insured.legal_name, app.insured.legal_name || "—", evFor("insured.legal_name", appDoc, `Named Insured: ${app.insured.legal_name ?? ""}`));
  put("insured.entity_type", "Entity type", app.insured.entity_type, app.insured.entity_type || "—");
  put("insured.years_in_business", "Years in business", app.insured.years_in_business, app.insured.years_in_business !== null ? `${app.insured.years_in_business} years` : "—", evFor("insured.years_in_business"));
  put("insured.naics", "NAICS / SIC", app.insured.naics, app.insured.naics || "—");
  put("insured.operations_description", "Operations", app.insured.operations_description, app.insured.operations_description || "—", evFor("insured.operations_description", appDoc));
  put("insured.annual_revenue", "Annual revenue", app.insured.annual_revenue, fmtMoney(app.insured.annual_revenue), evFor("insured.annual_revenue", appDoc));
  put("insured.payroll", "Total payroll", app.insured.payroll, fmtMoney(app.insured.payroll), evFor("insured.payroll"));
  put("insured.employee_count", "Employees", app.insured.employee_count, String(app.insured.employee_count ?? "—"));
  put("insured.prior_actions", "Prior actions / remarks", app.insured.prior_actions, app.insured.prior_actions || "None", evFor("insured.prior_actions", appDoc));

  put("request.lines_of_business", "Lines requested", app.request.lines_of_business, (app.request.lines_of_business || []).join("; ") || "—", evFor("request.lines_of_business", appDoc));
  put("request.effective_date", "Effective date", app.request.effective_date, app.request.effective_date || "—", evFor("request.effective_date", appDoc));
  put("request.property_limit", "TIV stated on application", app.request.property_limit, fmtMoney(app.request.property_limit), evFor("request.property_limit", appDoc));
  put("request.property_deductible", "Property deductible", app.request.property_deductible, app.request.property_deductible_text || fmtMoney(app.request.property_deductible), evFor("request.property_deductible", appDoc));
  put("request.gl_occurrence_limit", "GL each occurrence", app.request.gl_occurrence_limit, fmtMoney(app.request.gl_occurrence_limit), evFor("request.gl_occurrence_limit", appDoc));
  put("request.gl_aggregate_limit", "GL aggregate", app.request.gl_aggregate_limit, fmtMoney(app.request.gl_aggregate_limit), evFor("request.gl_aggregate_limit", appDoc));
  put("request.gl_deductible", "GL deductible", app.request.gl_deductible, fmtMoney(app.request.gl_deductible), evFor("request.gl_deductible", appDoc));
  put("request.liquor_requested", "Liquor liability requested", app.request.liquor_requested, app.request.liquor_requested ? "Yes" : "No", evFor("request.liquor_requested", appDoc));
  put("request.prior_carrier", "Prior carrier", app.request.prior_carrier, app.request.prior_carrier || "—", evFor("request.prior_carrier", appDoc));
  put("request.prior_premium", "Prior premium", app.request.prior_premium, fmtMoney(app.request.prior_premium), evFor("request.prior_premium", appDoc));
  put("request.prior_expiration", "Prior expiration", app.request.prior_expiration, app.request.prior_expiration || "—");
  put("request.reason_for_change", "Reason for change", app.request.reason_for_change, app.request.reason_for_change || "—", evFor("request.reason_for_change", appDoc));

  const locs = extracted.locations || [];
  put("locations.count", "Scheduled locations", locs.length, String(locs.length));
  put("locations.total_value", "Total insured value (schedule)", extracted.schedule_totals.total, fmtMoney(extracted.schedule_totals.total));
  put("locations.total_building", "Building total", extracted.schedule_totals.building, fmtMoney(extracted.schedule_totals.building));
  put("locations.total_contents", "Contents total", extracted.schedule_totals.contents, fmtMoney(extracted.schedule_totals.contents));
  put("locations.total_bi", "Business income total", extracted.schedule_totals.bi, fmtMoney(extracted.schedule_totals.bi));
  const windLocs = locs.filter((l) => l.wind_zone);
  const windTiv = windLocs.reduce((a, l) => a + (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0), 0);
  put("locations.wind_zone_any", "Coastal wind zone exposure", windLocs.length > 0, windLocs.length > 0 ? `Yes — ${windLocs.map((l) => `${l.id} ${l.city}, ${l.state} (${fmtMoney((l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0))})`).join("; ")}` : "No", windLocs.flatMap((l) => l.evidence).slice(0, 2));
  put("locations.wind_zone_tiv", "TIV in coastal wind zone", windTiv, fmtMoney(windTiv));
  put("locations.frame_any", "Frame construction", locs.some((l) => /frame|wood/i.test(l.construction || "")), locs.some((l) => /frame|wood/i.test(l.construction || "")) ? "Yes" : "No");
  put("locations.construction_types", "Construction types", [...new Set(locs.map((l) => l.construction || "unknown"))].join("; "), [...new Set(locs.map((l) => l.construction || "unknown"))].join("; "));
  const maxLocShare = locs.length > 1 && extracted.schedule_totals.total ? Math.max(...locs.map((l) => ((l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0)) / (extracted.schedule_totals.total || 1))) : 0;
  put("locations.max_location_share", "Largest location share of TIV", maxLocShare, locs.length > 1 ? `${(maxLocShare * 100).toFixed(0)}%` : "Single-location risk");
  const minYear = locs.reduce<number | null>((m, l) => (l.year_built && (m === null || l.year_built < m) ? l.year_built : m), null);
  put("locations.oldest_year_built", "Oldest year built", minYear, minYear ? String(minYear) : "—");
  locs.forEach((l, i) => {
    const total = (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.bi_value ?? 0);
    const ev = l.evidence || [];
    put(`locations.${i}.id`, `Location ${i + 1} ID`, l.id, l.id, ev.slice(0, 1));
    put(`locations.${i}.address`, `Location ${i + 1} address`, `${l.address}, ${l.city}, ${l.state}`, `${l.address}, ${l.city}, ${l.state}`, ev.slice(0, 1));
    put(`locations.${i}.occupancy`, `Location ${i + 1} occupancy`, l.occupancy, l.occupancy, ev.slice(0, 1));
    put(`locations.${i}.construction`, `Location ${i + 1} construction`, l.construction, l.construction || "—", ev.slice(0, 1));
    put(`locations.${i}.year_built`, `Location ${i + 1} year built`, l.year_built, String(l.year_built ?? "—"), ev.slice(0, 1));
    put(`locations.${i}.building_value`, `Location ${i + 1} building value`, l.building_value, fmtMoney(l.building_value), ev.slice(0, 1));
    put(`locations.${i}.contents_value`, `Location ${i + 1} contents value`, l.contents_value, fmtMoney(l.contents_value), ev.slice(0, 1));
    put(`locations.${i}.bi_value`, `Location ${i + 1} BI value`, l.bi_value, fmtMoney(l.bi_value), ev.slice(0, 1));
    put(`locations.${i}.total_value`, `Location ${i + 1} total value`, total, fmtMoney(total), ev.slice(0, 1));
    put(`locations.${i}.wind_zone`, `Location ${i + 1} coastal wind zone`, l.wind_zone, l.wind_zone ? `Yes${l.wind_zone_note ? ` — ${l.wind_zone_note}` : ""}` : "No", ev.slice(0, 1));
    put(`locations.${i}.notes`, `Location ${i + 1} notes`, l.notes, l.notes || "—", ev.slice(0, 1));
  });

  const lr = extracted.loss_runs;
  const lossLines = lossDoc ? lossDoc.text.split("\n").map((l) => l.trim()).filter(Boolean) : [];
  const lossAnyQuote = lossDoc ? lossLines.filter((l) => /claim|closed|reserve|no losses/i.test(l)).slice(-2).join(" · ").slice(0, 240) : "";
  const glQuote = lossDoc ? (lossLines.find((l) => /\bGL\b/.test(l) && /\$/.test(l)) || lossAnyQuote || `${lossDoc.title}`).slice(0, 200) : "";
  const propQuote = lossDoc ? (lossLines.find((l) => /Property/.test(l) && /\$/.test(l)) || lossAnyQuote || `${lossDoc.title}`).slice(0, 200) : "";
  const lossEv = (quote: string): EvidenceRef[] => (lossDoc ? [{ docId: lossDoc.id, quote, locator: "Claims detail" }] : []);
  put("loss_runs.present", "Loss runs included", !!lossDoc, lossDoc ? "Yes" : "No");
  put("loss_runs.as_of", "Loss run valuation date", lr?.as_of ?? null, lr?.as_of || "—", lossDoc ? [{ docId: lossDoc.id, quote: `Valuation date: ${lr?.as_of || "—"}` }] : []);
  put("loss_runs.total_claims", "Total claims in loss history", lossStats.totalClaims, String(lossStats.totalClaims), lossEv(lossAnyQuote));
  put("loss_runs.gl_claim_count_36m", "GL claims in last 36 months", lossStats.glCount36m, String(lossStats.glCount36m), lossEv(glQuote));
  put("loss_runs.gl_claims_total", "GL paid + reserved (36 months)", lossStats.glTotal36m, fmtMoney(lossStats.glTotal36m), lossEv(glQuote));
  put("loss_runs.gl_largest_claim", "Largest GL claim", lossStats.glLargest, fmtMoney(lossStats.glLargest), lossEv(glQuote));
  put("loss_runs.property_claim_count_60m_over_25k", "Property claims over $25k in 60 months", lossStats.propertyCount60mOver25k, String(lossStats.propertyCount60mOver25k), lossEv(propQuote));
  put("loss_runs.property_claims_over_25k_total", "Property claims over $25k — total", lossStats.propertyTotal60mOver25k, fmtMoney(lossStats.propertyTotal60mOver25k), lossEv(propQuote));
  put("loss_runs.property_claim_count_60m", "Property claims in 60 months", lossStats.propertyCount60m, String(lossStats.propertyCount60m), lossEv(propQuote));
  put("loss_runs.open_reserves", "Open reserves", lossStats.openReserves, fmtMoney(lossStats.openReserves), lossEv(lossAnyQuote));
  put("loss_runs.detail", "Loss history detail", lossStats.byLine.map((b) => `${b.line}: ${b.count} claim(s), paid ${fmtMoney(b.paid)}, reserved ${fmtMoney(b.reserved)}`).join("; "), lossStats.totalClaims === 0 ? "No claims reported" : lossStats.byLine.map((b) => `${b.line}: ${b.count} claim(s), paid ${fmtMoney(b.paid)}, reserved ${fmtMoney(b.reserved)}`).join("; "), lossDoc ? [{ docId: lossDoc.id, quote: lossDoc.text.split("\n").filter((l) => /claim|closed|reserve|no losses/i.test(l)).slice(-3).join(" · ").slice(0, 240) }] : []);
  put("loss_runs.insured_text", "Loss run named insured", lossDoc ? "see document" : "—", lossDoc ? "see document" : "—");

  put("financials.revenue", "Financial statement revenue", app.financials.revenue, fmtMoney(app.financials.revenue), finDoc ? [{ docId: finDoc.id, quote: `Revenue ${fmtMoney(app.financials.revenue)}` }] : []);
  put("financials.net_worth", "Net worth", app.financials.net_worth, fmtMoney(app.financials.net_worth), finDoc ? [{ docId: finDoc.id, quote: `Net worth ${fmtMoney(app.financials.net_worth)}` }] : []);
  put("financials.present", "Financial summary included", !!finDoc, finDoc ? "Yes" : "No");

  const blocking = (reconcile?.gaps || []).filter((g) => g.blocking);
  put("reconcile.blocking_gap_count", "Blocking information gaps", blocking.length, String(blocking.length));
  put("reconcile.conflict_count", "Data conflicts", (reconcile?.conflicts || []).length, String((reconcile?.conflicts || []).length));

  const effectiveTiv = Math.max(extracted.schedule_totals.total ?? 0, app.request.property_limit ?? 0) || null;
  put("derived.tiv_effective", "Effective TIV (conservative)", effectiveTiv, fmtMoney(effectiveTiv));
  put("derived.premium_indicated", "Indicative annual premium", premium?.total ?? null, premium ? fmtMoney(premium.total) : "—");
  const riskClass = classifyRisk(`${app.insured.operations_description || ""} ${app.insured.naics || ""}`, locs.map((l) => l.occupancy));
  put("derived.risk_class", "Classified risk class", riskClass, riskClass.replace(/_/g, " "));

  return ledger;
}

// ── Rule result validation ──────────────────────────────────────────────────
export function normalizeRuleResults(raw: any[] | undefined): RuleResult[] {
  const valid = new Map<string, RuleResult>();
  for (const r of raw || []) {
    if (!r) continue;
    const rawId = r.ruleId ?? r.rule_id ?? r.id;
    if (typeof rawId !== "string") continue;
    const id = rawId.toUpperCase().trim();
    if (!RULE_BY_ID[id]) continue;
    if (valid.has(id)) continue;
    const paths = r.evidencePaths ?? r.evidence_paths ?? [];
    const triggered = typeof r.triggered === "boolean" ? r.triggered : /^(true|yes)$/i.test(String(r.triggered));
    const finding = typeof r.finding === "string" ? r.finding : typeof r.reason === "string" ? r.reason : "";
    valid.set(id, {
      ruleId: id,
      triggered,
      finding: finding.slice(0, 600),
      evidencePaths: Array.isArray(paths) ? paths.filter((p: unknown) => typeof p === "string") : [],
    });
  }
  return Object.keys(RULE_BY_ID).map((id) => valid.get(id) ?? { ruleId: id, triggered: false, finding: "Not enough information to assess this rule.", evidencePaths: [] });
}

// ── Deterministic recommendation derivation ─────────────────────────────────
export function deriveRecommendation(args: {
  risk: RiskOutput;
  reconcile: ReconcileOutput;
  extracted: ExtractedData;
  premium: PremiumIndication;
  ledger: Record<string, LedgerEntry>;
  nowIso: string;
}): Recommendation {
  const { risk, reconcile, extracted, premium, ledger, nowIso } = args;
  const ruleResults = normalizeRuleResults(risk.rule_results);
  const reasons: RecommendationReason[] = [];
  let authority = requiredAuthorityForSize(
    Math.max(extracted.schedule_totals.total ?? 0, extracted.application.request.property_limit ?? 0) || null,
    premium.total
  );

  const evidenceOk = (paths: string[]) => (paths || []).filter((p) => p in ledger);

  for (const rr of ruleResults) {
    if (!rr.triggered) continue;
    const rule = RULE_BY_ID[rr.ruleId];
    if (!rule) continue;
    reasons.push({
      ruleId: rule.id,
      ruleTitle: rule.title,
      kind: rule.category, // 'decline' | 'refer' | 'flag'
      detail: rr.finding || rule.short,
      authority: rule.authority,
      evidencePaths: evidenceOk(rr.evidencePaths),
    });
    if (rule.authority) authority = maxAuthority(authority, rule.authority);
  }

  // Blocking gaps
  const blockingGaps = reconcile.gaps.filter((g) => g.blocking);
  for (const g of blockingGaps) {
    reasons.push({
      ruleId: g.id,
      ruleTitle: g.title,
      kind: "gap",
      detail: g.detail,
      evidencePaths: [],
    });
  }

  const hasDecline = ruleResults.some((r) => r.triggered && RULE_BY_ID[r.ruleId]?.category === "decline");
  const hasReferRisk = ruleResults.some((r) => r.triggered && RULE_BY_ID[r.ruleId]?.category === "refer");

  let merits: Recommendation["merits"];
  if (hasDecline) merits = "decline";
  else if (blockingGaps.length > 0) merits = "insufficient_info";
  else if (hasReferRisk) merits = "refer";
  else merits = "in_appetite";

  // Declining is always within any Underwriter's authority; referral triggers only lift authority for quotes.
  if (merits === "decline") authority = "underwriter";

  // Size-based authority reason (only if not already explained by R1/R11)
  const tiv = Math.max(extracted.schedule_totals.total ?? 0, extracted.application.request.property_limit ?? 0) || null;
  const hasTivRule = ruleResults.some((r) => r.triggered && (r.ruleId === "R1" || r.ruleId === "R11"));
  const hasCuoRule = ruleResults.some((r) => r.triggered && r.ruleId === "R11");
  if (merits !== "decline" && authority !== "underwriter" && !hasTivRule && !hasCuoRule) {
    if (tiv && tiv > AUTHORITY_LIMITS.underwriter.maxTiv) {
      reasons.push({
        ruleId: "A1",
        ruleTitle: "Total insured value above Underwriter authority",
        kind: "authority",
        detail: `TIV ${fmtMoney(tiv)} exceeds the Underwriter authority limit of ${fmtMoney(AUTHORITY_LIMITS.underwriter.maxTiv)}.`,
        authority: tiv > AUTHORITY_LIMITS.senior.maxTiv ? "cuo" : "senior",
        evidencePaths: ["locations.total_value", "request.property_limit"],
      });
    } else if (premium.total > AUTHORITY_LIMITS.underwriter.maxPremium) {
      reasons.push({
        ruleId: "A1",
        ruleTitle: "Indicated premium above Underwriter authority",
        kind: "authority",
        detail: `Indicative annual premium ${fmtMoney(premium.total)} exceeds the Underwriter authority limit of ${fmtMoney(AUTHORITY_LIMITS.underwriter.maxPremium)}.`,
        authority: premium.total > AUTHORITY_LIMITS.senior.maxPremium ? "cuo" : "senior",
        evidencePaths: ["derived.premium_indicated"],
      });
    }
  }

  let outcome: Recommendation["outcome"];
  if (merits === "decline") outcome = "decline";
  else if (merits === "insufficient_info") outcome = "request_info";
  else if (merits === "refer" || authority !== "underwriter") outcome = "refer";
  else outcome = "quote";

  const expectedIfAccepted: Recommendation["expectedIfAccepted"] =
    merits === "decline" ? "decline" : merits === "insufficient_info" ? null : "quote";

  const declineTitles = reasons.filter((r) => r.kind === "decline").map((r) => r.ruleTitle);
  const referTitles = reasons.filter((r) => r.kind === "refer").map((r) => r.ruleTitle);
  let headline: string;
  if (outcome === "decline") headline = `Decline recommended — ${declineTitles.slice(0, 2).join("; ")}`;
  else if (outcome === "request_info") headline = `Request information before decision — ${blockingGaps.map((g) => g.title).slice(0, 2).join("; ")}`;
  else if (outcome === "refer") {
    if (merits === "refer") headline = `Refer to ${AUTHORITY_LABEL[authority]} — ${referTitles.slice(0, 2).join("; ")}`;
    else headline = `Refer to ${AUTHORITY_LABEL[authority]} — within appetite, above Underwriter authority`;
  } else headline = "Quote recommended — in appetite, within Underwriter authority";

  const conditions = (risk.conditions || []).map((c) => String(c).trim()).filter(Boolean).slice(0, 6);

  return {
    id: `rec_${Date.now().toString(36)}`,
    outcome,
    merits,
    expectedIfAccepted,
    authority,
    headline,
    summary: (risk.executive_summary || "").trim(),
    reasons,
    conditions,
    openQuestions: (risk.open_questions || []).filter(Boolean).slice(0, 5),
    premium,
    guideVersion: APPETITE_VERSION,
    generatedAt: nowIso,
  };
}

// ── Deterministic first-read narrative (built from verified rule results) ───
const CONDITION_BY_RULE: Record<string, string> = {
  R2: "Apply a 2% wind/hail deductible and require a roof condition inspection prior to binding.",
  R3: "Confirm roof age and updates at the frame-built location.",
  R4: "Increase the GL deductible to $5,000 each claim and confirm loss-control measures before binding.",
  R5: "Confirm water-damage mitigation and plumbing updates; consider a higher all-perils deductible.",
  R6: "Liquor liability at $1,000,000 each common cause / $1,000,000 aggregate; confirm server training and service controls.",
  R7: "Confirm management experience and the operating plan for the first 24 months.",
  R8: "Confirm the details of the prior decline, cancellation or non-renewal and provide current loss runs at binding.",
  R9: "Confirm the leasing or renovation plan; vacant-property conditions apply until the location is occupied.",
  R10: "Security staffing plan for events above 250 guests; maintain event certificates for all functions.",
  R11: "Referred to the Chief Underwriting Officer for sign-off before terms are issued.",
  F3: "Confirm updates to roof, electrical and plumbing at the pre-1980 location.",
  F5: "Bring deductibles up to the guide minimums ($10,000 property / $2,500 GL).",
  F1: "Confirm building, contents and business income values at the largest location.",
};

function shortFinding(f: string, max = 110): string {
  const t = f.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1).replace(/[\s,;:.]+$/, "") + "…";
}

export function buildBriefNarrative(args: {
  ruleResults: RuleResult[];
  reconcile: ReconcileOutput;
  extracted: ExtractedData;
  premium: PremiumIndication;
  authority: Authority;
}): { executive_summary: string; risk_highlights: RiskOutput["risk_highlights"]; conditions: string[]; open_questions: string[] } {
  const { ruleResults, reconcile, extracted, premium, authority } = args;
  const app = extracted.application;
  const locs = extracted.locations || [];
  const triggered = ruleResults.filter((r) => r.triggered);
  const declineR = triggered.filter((r) => RULE_BY_ID[r.ruleId]?.category === "decline");
  const referR = triggered.filter((r) => RULE_BY_ID[r.ruleId]?.category === "refer" && r.ruleId !== "R11");
  const cuoR = triggered.filter((r) => r.ruleId === "R11");
  const flagR = triggered.filter((r) => RULE_BY_ID[r.ruleId]?.category === "flag");
  const blocking = reconcile.gaps.filter((g) => g.blocking);

  const name = app.insured.legal_name || "The insured";
  const classKey = classifyRisk(`${app.insured.operations_description || ""} ${app.insured.naics || ""}`, locs.map((l) => l.occupancy));
  const classLabel = (CLASS_LABELS[classKey] || "commercial").toLowerCase().replace("—", "–");
  const tiv = Math.max(extracted.schedule_totals.total ?? 0, app.request.property_limit ?? 0) || null;
  const years = app.insured.years_in_business;

  const ageText = years ? `${years % 1 === 0 ? years : years.toFixed(1)}-year-old ` : "";
  const article = /^[68]/.test(ageText) || /^[aeiou]/i.test(classLabel) ? "an" : "a";
  const s1 = `${name} is ${article} ${ageText}${classLabel} risk with ${locs.length || "no"} location${locs.length === 1 ? "" : "s"}${tiv ? `, ${fmtMoney(tiv)} total insured value` : ""}${app.insured.annual_revenue ? ` and ${fmtMoney(app.insured.annual_revenue)} in annual revenue` : ""}.`;

  let lossSentence = "";
  const lr = extracted.loss_runs;
  if (!lr) {
    lossSentence = "No loss runs were included, so claims experience could not be verified.";
  } else if (lr.no_losses_reported || lr.claims.length === 0) {
    lossSentence = `The five-year loss run${lr.as_of ? ` (valued ${lr.as_of})` : ""} shows no reported losses.`;
  } else {
    const stats = computeLossStats(lr, new Date().toISOString());
    const parts = stats.byLine.map((b) => `${b.count} ${b.line === "GL" ? "GL" : b.line.toLowerCase()} claim${b.count === 1 ? "" : "s"} (${fmtMoney(b.paid + b.reserved)})`);
    const windowNote =
      stats.glCount36m > 0 || stats.propertyCount60mOver25k > 0
        ? `; ${stats.glCount36m} GL claim${stats.glCount36m === 1 ? "" : "s"} fall${stats.glCount36m === 1 ? "s" : ""} inside the 36-month window and ${stats.propertyCount60mOver25k} property claim${stats.propertyCount60mOver25k === 1 ? "" : "s"} over $25,000 inside 60 months`
        : "; none fall inside the 36-month GL or 60-month property referral windows";
    lossSentence = `Loss history shows ${parts.join(" and ")}${windowNote}${stats.openReserves > 0 ? `, with ${fmtMoney(stats.openReserves)} still reserved` : ""}.`;
  }

  const lowerRule = (sx: string) => sx.replace(/\bgl\b/g, "GL").replace(/\btiv\b/g, "TIV");
  const titles = (rs: RuleResult[]) => rs.map((r) => lowerRule((RULE_BY_ID[r.ruleId]?.title || r.ruleId).toLowerCase()));
  const joinTitles = (t: string[]) => (t.length <= 1 ? t.join("") : t.length === 2 ? `${t[0]} and ${t[1]}` : `${t.slice(0, -1).join(", ")} and ${t[t.length - 1]}`);

  let decisionSentence: string;
  if (declineR.length) {
    decisionSentence = `The first read recommends declining on ${joinTitles(titles(declineR))}${referR.length ? ` (also flagged: ${joinTitles(titles(referR))})` : ""}.`;
  } else if (blocking.length) {
    decisionSentence = `Before a decision, the broker must resolve: ${joinTitles(blocking.map((g) => g.title))}.`;
  } else if (referR.length) {
    decisionSentence = `The risk is within appetite but must be decided by the ${AUTHORITY_LABEL[authority]} because of ${joinTitles(titles(referR))}.`;
  } else if (cuoR.length) {
    decisionSentence = `The file requires Chief Underwriting Officer sign-off under the large or complex risk rule.`;
  } else if (authority !== "underwriter") {
    decisionSentence =
      tiv && tiv > AUTHORITY_LIMITS.underwriter.maxTiv
        ? `No risk triggers were found; the file requires ${AUTHORITY_LABEL[authority]} sign-off because the ${fmtMoney(tiv)} total insured value exceeds the Underwriter limit of $20,000,000.`
        : `No risk triggers were found; the file requires ${AUTHORITY_LABEL[authority]} sign-off because the ${fmtMoney(premium.total)} indicated premium exceeds the Underwriter limit of $150,000.`;
  } else {
    decisionSentence = "In appetite with no referral triggers and within Underwriter authority.";
  }

  const flagSentence = flagR.length
    ? ` Attention points: ${flagR.map((r) => `${lowerRule(RULE_BY_ID[r.ruleId].title.toLowerCase())} — ${shortFinding(r.finding, 90).replace(/\.+$/, "")}`).join("; ")}.`
    : "";

  const executive_summary = `${s1} ${decisionSentence} ${lossSentence}${flagSentence}`.replace(/\s+/g, " ").trim();

  const highlights: RiskOutput["risk_highlights"] = triggered.slice(0, 4).map((r) => {
    const rule = RULE_BY_ID[r.ruleId];
    return {
      title: rule.title,
      detail: shortFinding(r.finding || rule.short, 220),
      severity: (rule.category === "decline" ? "high" : rule.category === "refer" ? "medium" : "low") as Severity,
      evidencePaths: r.evidencePaths,
    };
  });
  if (highlights.length < 2) {
    highlights.push({
      title: "Loss history",
      detail: lossSentence,
      severity: "low",
      evidencePaths: lr ? ["loss_runs.detail"] : ["loss_runs.present"],
    });
  }
  const passCount = reconcile.checks.filter((c) => c.status === "pass").length;
  highlights.push({
    title: reconcile.conflicts.length || reconcile.gaps.length ? "Data reconciliation" : "Package reconciled",
    detail:
      reconcile.conflicts.length || reconcile.gaps.length
        ? `${reconcile.conflicts.length} conflict${reconcile.conflicts.length === 1 ? "" : "s"} and ${reconcile.gaps.length} gap${reconcile.gaps.length === 1 ? "" : "s"} identified; ${passCount} checks passed.`
        : `All ${reconcile.checks.length} checks passed — application, schedule, loss runs and financials agree.`,
    severity: "low",
    evidencePaths: [],
  });

  let conditions: string[] = [];
  if (declineR.length || blocking.length) {
    conditions = [];
  } else {
    const seen = new Set<string>();
    for (const r of [...referR, ...flagR]) {
      const c = CONDITION_BY_RULE[r.ruleId];
      if (c && !seen.has(c)) {
        seen.add(c);
        conditions.push(c);
      }
    }
    conditions.push("Binding subject to the signed application and confirmation that no material changes have occurred.");
    conditions = conditions.slice(0, 4);
  }

  return { executive_summary, risk_highlights: highlights.slice(0, 4), conditions, open_questions: [] };
}

// ── Display facts for the workspace ─────────────────────────────────────────
export function buildDisplayFacts(extracted: ExtractedData, docs: SubmissionDocument[]): ExtractedFact[] {
  const ledger = buildFactLedger(extracted, null, computeLossStats(extracted.loss_runs, new Date().toISOString()), null, docs);
  const app = extracted.application;
  const facts: ExtractedFact[] = [];
  const add = (path: string, label: string, group: ExtractedFact["group"], value: unknown, display: string) => {
    const entry = ledger[path];
    facts.push({ path, label, group, value: (value as any) ?? null, display, evidence: entry?.evidence || [] });
  };
  add("insured.legal_name", "Named insured", "insured", app.insured.legal_name, app.insured.legal_name || "—");
  add("insured.entity_type", "Entity type", "insured", app.insured.entity_type, app.insured.entity_type || "—");
  add("insured.years_in_business", "Years in business", "insured", app.insured.years_in_business, app.insured.years_in_business !== null ? `${app.insured.years_in_business} years` : "—");
  add("insured.naics", "NAICS / SIC", "insured", app.insured.naics, app.insured.naics || "—");
  add("insured.operations_description", "Operations", "insured", app.insured.operations_description, app.insured.operations_description || "—");
  add("insured.annual_revenue", "Annual revenue", "insured", app.insured.annual_revenue, fmtMoney(app.insured.annual_revenue));
  add("insured.payroll", "Total payroll", "insured", app.insured.payroll, fmtMoney(app.insured.payroll));
  add("insured.employee_count", "Employees", "insured", app.insured.employee_count, String(app.insured.employee_count ?? "—"));

  add("request.lines_of_business", "Lines requested", "request", app.request.lines_of_business, (app.request.lines_of_business || []).join("; ") || "—");
  add("request.effective_date", "Effective date", "request", app.request.effective_date, app.request.effective_date || "—");
  add("request.property_limit", "TIV stated on application", "request", app.request.property_limit, fmtMoney(app.request.property_limit));
  add("request.property_deductible", "Property deductible", "request", app.request.property_deductible, app.request.property_deductible_text || fmtMoney(app.request.property_deductible));
  add("request.gl_occurrence_limit", "GL each occurrence", "request", app.request.gl_occurrence_limit, fmtMoney(app.request.gl_occurrence_limit));
  add("request.gl_aggregate_limit", "GL aggregate", "request", app.request.gl_aggregate_limit, fmtMoney(app.request.gl_aggregate_limit));
  add("request.gl_deductible", "GL deductible", "request", app.request.gl_deductible, fmtMoney(app.request.gl_deductible));
  add("request.liquor_requested", "Liquor liability requested", "request", app.request.liquor_requested, app.request.liquor_requested ? "Yes" : "No");
  add("request.prior_carrier", "Prior carrier", "request", app.request.prior_carrier, app.request.prior_carrier || "—");
  add("request.prior_premium", "Prior premium", "request", app.request.prior_premium, fmtMoney(app.request.prior_premium));
  add("request.reason_for_change", "Reason for change", "request", app.request.reason_for_change, app.request.reason_for_change || "—");

  add("financials.revenue", "Financial statement revenue", "financials", app.financials.revenue, fmtMoney(app.financials.revenue));
  add("financials.net_worth", "Net worth", "financials", app.financials.net_worth, fmtMoney(app.financials.net_worth));
  return facts;
}

// ── Check status counts / helpers ───────────────────────────────────────────
export function countChecks(checks: DataCheck[]): Record<CheckStatus, number> {
  return checks.reduce(
    (acc, c) => {
      acc[c.status] = (acc[c.status] || 0) + 1;
      return acc;
    },
    { pass: 0, warn: 0, fail: 0 } as Record<CheckStatus, number>
  );
}

export function severityRank(s: Severity): number {
  return s === "high" ? 3 : s === "medium" ? 2 : 1;
}
