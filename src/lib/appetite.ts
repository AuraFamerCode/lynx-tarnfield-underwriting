import type { Authority, ExtractedData, RecommendationReason, Role } from "./types";

export const APPETITE_VERSION = "3.2";
export const APPETITE_EFFECTIVE = "2026-10-01";
export const GUIDE_NAME = "Property & General Liability Appetite Guide";

export type AppetiteRule = {
  id: string;
  title: string;
  category: "decline" | "refer" | "flag";
  authority?: Authority;
  rule: string;
  short: string;
};

export const APPETITE_RULES: AppetiteRule[] = [
  // ── Decline ────────────────────────────────────────────────────────────────
  {
    id: "D1",
    title: "Out-of-appetite class",
    category: "decline",
    short: "Decline list occupancy",
    rule:
      "A primary occupancy or operation is on Tarnfield's decline list: bars, nightclubs or taverns (liquor-primary), cannabis businesses, long-haul trucking, roofing or residential exterior contractors, brewing or bottling operations, or high-hazard manufacturing (chemicals, plastics, batteries).",
  },
  {
    id: "D2",
    title: "Severe GL loss history",
    category: "decline",
    short: "3+ GL claims / 100% loss ratio",
    rule:
      "Three (3) or more General Liability claims in the last 36 months, or a GL loss ratio above 100% of the prior-term GL premium.",
  },
  {
    id: "D3",
    title: "Severe property loss history",
    category: "decline",
    short: "3+ property claims / 150% loss ratio",
    rule:
      "Three (3) or more property claims over $25,000 in the last 60 months, or a property loss ratio above 150% of the prior-term property premium.",
  },

  // ── Refer ──────────────────────────────────────────────────────────────────
  {
    id: "R1",
    title: "Total insured value above Underwriter authority",
    category: "refer",
    authority: "senior",
    short: "TIV above $20M",
    rule: "The total insured value of the risk exceeds $20,000,000 (the Underwriter's authority limit).",
  },
  {
    id: "R2",
    title: "Coastal wind exposure",
    category: "refer",
    authority: "senior",
    short: "Coastal wind zone > $5M",
    rule:
      "Any location is in a coastal wind zone (for example a Florida, Gulf or Atlantic coastal county, or a location marked Wind Zone 1 or 2 on the schedule) with a total insured value at that location above $5,000,000.",
  },
  {
    id: "R3",
    title: "Frame construction in a wind zone",
    category: "refer",
    authority: "senior",
    short: "Frame in wind zone > $2.5M",
    rule:
      "Any location in a coastal wind zone is of wood-frame construction and has a total insured value above $2,500,000.",
  },
  {
    id: "R4",
    title: "GL loss frequency",
    category: "refer",
    authority: "senior",
    short: "2+ GL claims / claim > $100k",
    rule:
      "Two (2) or more General Liability claims in the last 36 months, or any single GL claim paid or reserved above $100,000.",
  },
  {
    id: "R5",
    title: "Property loss frequency",
    category: "refer",
    authority: "senior",
    short: "2+ property claims > $25k",
    rule: "Two (2) or more property claims over $25,000 in the last 60 months.",
  },
  {
    id: "R6",
    title: "Liquor exposure",
    category: "refer",
    authority: "senior",
    short: "Liquor liability / service",
    rule: "Liquor liability coverage is requested, or on-premises liquor is served or sold at the insured's premises.",
  },
  {
    id: "R7",
    title: "New venture",
    category: "refer",
    authority: "senior",
    short: "In operation under 2 years",
    rule:
      "The insured has been in operation for less than two (2) years, or current management has less than two years' experience with the operation.",
  },
  {
    id: "R8",
    title: "Prior adverse action",
    category: "refer",
    authority: "senior",
    short: "Prior decline / cancellation / non-renewal",
    rule:
      "The insured was declined, cancelled or non-renewed by a prior carrier for underwriting or loss reasons. A carrier exiting a class or territory is not an adverse action.",
  },
  {
    id: "R9",
    title: "Vacant or unoccupied property",
    category: "refer",
    authority: "senior",
    short: "Vacant > 30 days",
    rule: "Any scheduled location is vacant or unoccupied for more than 30 days, or is undergoing major renovation.",
  },
  {
    id: "R10",
    title: "Hospitality or high-occupancy assembly",
    category: "refer",
    authority: "senior",
    short: "Hotel, event venue, capacity > 300",
    rule:
      "The risk is a hotel, banquet or event venue, or any assembly occupancy with a posted capacity above 300 persons.",
  },
  {
    id: "R11",
    title: "Large or complex risk",
    category: "refer",
    authority: "cuo",
    short: "TIV > $75M / premium > $500k / non-continental US",
    rule:
      "Total insured value above $75,000,000, indicated annual premium above $500,000, or any exposure outside the continental United States.",
  },

  // ── Flag (attention, no referral by itself) ────────────────────────────────
  {
    id: "F1",
    title: "Value concentration",
    category: "flag",
    short: "One location > 60% of TIV",
    rule: "In a multi-location schedule, a single location represents more than 60% of total insured value.",
  },
  {
    id: "F2",
    title: "Business interruption concentration",
    category: "flag",
    short: "BI more than 2× property values",
    rule: "At any location, business income value exceeds two times the combined building and contents values.",
  },
  {
    id: "F3",
    title: "Aging construction",
    category: "flag",
    short: "Built before 1980",
    rule: "Any scheduled location was built before 1980 (or has not been updated since).",
  },
  {
    id: "F4",
    title: "Open reserves",
    category: "flag",
    short: "Open claims with reserves",
    rule: "The loss history includes open claims with outstanding reserves.",
  },
  {
    id: "F5",
    title: "Low deductibles",
    category: "flag",
    short: "Property < $10k / GL < $2.5k",
    rule: "The requested property deductible is below $10,000, or the requested GL deductible is below $2,500.",
  },
];

export const RULE_BY_ID: Record<string, AppetiteRule> = Object.fromEntries(
  APPETITE_RULES.map((r) => [r.id, r])
);

export const AUTHORITY_ORDER: Record<Authority, number> = {
  underwriter: 1,
  senior: 2,
  cuo: 3,
};

export const AUTHORITY_LABEL: Record<Authority, string> = {
  underwriter: "Underwriter",
  senior: "Senior Underwriter",
  cuo: "Chief Underwriting Officer",
};

export const AUTHORITY_LIMITS: Record<Authority, { maxTiv: number; maxPremium: number; description: string }> = {
  underwriter: {
    maxTiv: 20_000_000,
    maxPremium: 150_000,
    description:
      "May quote or decline risks up to $20M total insured value and $150,000 indicated annual premium, with no referral triggers under the Appetite Guide.",
  },
  senior: {
    maxTiv: 75_000_000,
    maxPremium: 500_000,
    description:
      "May quote or decline risks up to $75M total insured value and $500,000 indicated premium, and decides all risk referrals (liquor, losses, coastal wind, new ventures, prior adverse action, vacancy, hospitality/assembly).",
  },
  cuo: {
    maxTiv: Number.POSITIVE_INFINITY,
    maxPremium: Number.POSITIVE_INFINITY,
    description:
      "Unlimited authority. Decides large or complex risks (TIV above $75M or premium above $500k), non-continental exposures, and out-of-appetite exceptions.",
  },
};

export function maxAuthority(a: Authority, b: Authority): Authority {
  return AUTHORITY_ORDER[a] >= AUTHORITY_ORDER[b] ? a : b;
}

export function roleCanDecide(role: Role): boolean {
  return role === "underwriter" || role === "senior" || role === "cuo";
}

export function roleAuthority(role: Role): Authority | null {
  if (role === "underwriter") return "underwriter";
  if (role === "senior") return "senior";
  if (role === "cuo") return "cuo";
  return null;
}

export type ChecklistItem = {
  key: string;
  label: string;
  requirement: string;
  docTypes: string[];
  always?: boolean;
};

export const DOCUMENT_CHECKLIST: ChecklistItem[] = [
  {
    key: "application",
    label: "ACORD 125 application with line sections",
    requirement: "Required on every new business submission.",
    docTypes: ["application"],
    always: true,
  },
  {
    key: "schedule",
    label: "Statement of values / location schedule",
    requirement: "Required whenever Commercial Property coverage is requested.",
    docTypes: ["schedule"],
  },
  {
    key: "loss_runs",
    label: "Five-year loss runs",
    requirement: "Required on every submission; must be dated within the last 12 months (or since inception).",
    docTypes: ["loss_runs"],
    always: true,
  },
  {
    key: "financials",
    label: "Financial summary or statements",
    requirement: "Required when total insured value is $10,000,000 or more.",
    docTypes: ["financials"],
  },
  {
    key: "covering_note",
    label: "Broker covering note",
    requirement: "Recommended — captures broker context and deadlines.",
    docTypes: ["covering_note"],
    always: true,
  },
];

// ── Indicative pricing guide (transparent, not a quote) ─────────────────────

export const PRICING_GUIDE = {
  version: "2026-11",
  description:
    "Indicative pricing only. Applies Tarnfield's class rate guide to the submitted values to estimate an annual premium range before underwriter pricing.",
  property: {
    minPremium: 5_000,
    constructionRatePer100: { masonry: 0.14, "masonry non-combustible": 0.14, frame: 0.22, "fire resistive": 0.1 } as Record<string, number>,
    defaultConstruction: 0.14,
    occupancyMultiplier: {
      habitational: 1.0, retail: 1.05, office: 0.9, medical_office: 0.95, warehouse: 1.0,
      light_manufacturing: 1.3, restaurant: 1.45, event_venue: 1.5, roofing: 1.2, brewing: 1.3, other: 1.2,
    } as Record<string, number>,
    coastalWindLoadingPer100: 0.08,
  },
  gl: {
    minPremium: 2_500,
    ratePerMillionRevenue: {
      habitational: 1_000, retail: 1_100, office: 900, medical_office: 900, warehouse: 1_100,
      light_manufacturing: 1_800, restaurant: 1_600, event_venue: 1_700, roofing: 3_200, brewing: 2_000, other: 1_500,
    } as Record<string, number>,
    liquorAddOn: 4_500,
  },
  range: 0.15,
};

export const CLASS_LABELS: Record<string, string> = {
  habitational: "Habitational — apartments",
  retail: "Retail",
  office: "Office",
  medical_office: "Medical / dental office",
  warehouse: "Warehouse & distribution",
  light_manufacturing: "Light manufacturing",
  restaurant: "Restaurant",
  event_venue: "Banquet / event venue",
  roofing: "Roofing contractor",
  brewing: "Brewery",
  other: "Other commercial",
};

export function classifyRisk(opsText: string, locationOccupancies: string[]): string {
  const text = (opsText + " " + locationOccupancies.join(" "))
    .toLowerCase()
    .replace(/\bno (food service|restaurant|dining|liquor|kitchen|warehousing|manufacturing|retail|nightclub)\b/g, " ");
  if (/brewery|brewing|brewhouse|taproom/.test(text)) return "brewing";
  if (/roofing contractor|roofing inc|roofing co\b|commercial roofing/.test(text) || (/\broofing\b/.test(text) && /contractor/.test(text))) return "roofing";
  if (/banquet|event venue|event center|ballroom/.test(text)) return "event_venue";
  if (/restaurant|dining room|full-service dining|food service/.test(text)) return "restaurant";
  if (/apartment|multifamily|lessors of residential|habitational/.test(text)) return "habitational";
  if (/dental|medical office|medical plaza|outpatient clinic/.test(text)) return "medical_office";
  if (/manufactur|fabrication|cabinet|millwork|woodworking/.test(text)) return "light_manufacturing";
  if (/warehouse|warehousing|distribution building|storage building/.test(text)) return "warehouse";
  if (/retail|general merchandise|apparel store|\bstores?\b/.test(text)) return "retail";
  if (/office building|professional office|lessors of nonresidential/.test(text)) return "office";
  return "other";
}

export function isFrameConstruction(locations: { construction: string | null }[]): boolean {
  return locations.some((l) => /frame|wood/i.test(l.construction || ""));
}

export function totalScheduleValue(loc: { building_value: number | null; contents_value: number | null; bi_value: number | null }): number | null {
  const vals = [loc.building_value, loc.contents_value, loc.bi_value].filter((v): v is number => typeof v === "number");
  return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
}

export function requiredAuthorityForSize(tiv: number | null, premium: number): Authority {
  if ((tiv ?? 0) > AUTHORITY_LIMITS.senior.maxTiv || premium > AUTHORITY_LIMITS.senior.maxPremium) return "cuo";
  if ((tiv ?? 0) > AUTHORITY_LIMITS.underwriter.maxTiv || premium > AUTHORITY_LIMITS.underwriter.maxPremium) return "senior";
  return "underwriter";
}

export function statedTivFromExtracted(extracted: ExtractedData): number | null {
  const appLimit = extracted.application.request.property_limit;
  const scheduleTotal = extracted.schedule_totals.total;
  if (typeof scheduleTotal === "number" && scheduleTotal > 0) return scheduleTotal;
  return typeof appLimit === "number" ? appLimit : null;
}

export function recommendationMeritsFromReasons(reasons: RecommendationReason[]): "in_appetite" | "refer" | "decline" {
  if (reasons.some((r) => r.kind === "decline")) return "decline";
  if (reasons.some((r) => r.kind === "refer")) return "refer";
  return "in_appetite";
}
