// Core domain types for Lynx — Tarnfield Commercial Insurance underwriting desk.

export type Role = "assistant" | "underwriter" | "senior" | "cuo" | "ops" | "compliance";
export type Authority = "underwriter" | "senior" | "cuo";
export type DecisionOutcome = "quote" | "decline" | "refer";
export type RecommendationOutcome = "quote" | "refer" | "decline" | "request_info";
export type Merits = "in_appetite" | "refer" | "decline" | "insufficient_info";
export type SubmissionStatus = "new" | "processing" | "needs_info" | "ready" | "referred" | "decided";
export type Severity = "high" | "medium" | "low";

export type User = {
  id: string;
  name: string;
  role: Role;
  title: string;
  email: string;
  initials: string;
  accent: string;
  authority: Authority | null;
  blurb: string;
};

export type EvidenceRef = {
  docId: string;
  quote: string;
  locator?: string;
};

export type SubmissionDocument = {
  id: string;
  title: string;
  filename: string;
  docType: "application" | "schedule" | "loss_runs" | "covering_note" | "financials" | "other";
  mime: string;
  receivedAt: string;
  pageCount?: number;
  size?: number;
  sha256?: string;
  text: string;
  table?: {
    columns: string[];
    rows: (string | number | null)[][];
    totals?: (number | null)[];
  };
  originalUrl?: string;
};

export type AgentKey =
  | "index"
  | "extract_application"
  | "extract_schedule"
  | "extract_losses"
  | "reconcile"
  | "risk"
  | "draft";

export type AgentRun = {
  id: string;
  agent: AgentKey;
  name: string;
  role: string;
  status: "done" | "failed";
  model: string;
  provider: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  summary: string;
  output: unknown;
  error?: string;
};

export type IndexOutput = {
  submission_type: string;
  line_of_business: string;
  insured_name: string;
  broker_agency: string | null;
  documents: { doc_id: string; doc_type: string; label: string; summary: string }[];
  notes: string;
};

export type ExtractedApplication = {
  insured: {
    legal_name: string | null;
    dba: string | null;
    entity_type: string | null;
    address: string | null;
    years_in_business: number | null;
    naics: string | null;
    operations_description: string | null;
    annual_revenue: number | null;
    payroll: number | null;
    employee_count: number | null;
    prior_actions: string | null;
  };
  request: {
    lines_of_business: string[];
    effective_date: string | null;
    term_months: number | null;
    property_limit: number | null;
    property_deductible: number | null;
    property_deductible_text: string | null;
    gl_occurrence_limit: number | null;
    gl_aggregate_limit: number | null;
    gl_deductible: number | null;
    liquor_requested: boolean;
    liquor_limit: number | null;
    other_coverages: string[];
    prior_carrier: string | null;
    prior_policy: string | null;
    prior_premium: number | null;
    prior_expiration: string | null;
    reason_for_change: string | null;
  };
  financials: {
    revenue: number | null;
    ebitda: number | null;
    net_worth: number | null;
    fiscal_year: string | null;
  };
  broker_note_summary: string;
  evidence: EvidenceRef[];
};

export type ExtractedLocation = {
  id: string;
  address: string;
  city: string;
  state: string;
  zip: string | null;
  occupancy: string;
  construction: string | null;
  year_built: number | null;
  protection: string | null;
  sqft: number | null;
  building_value: number | null;
  contents_value: number | null;
  bi_value: number | null;
  wind_zone: boolean;
  wind_zone_note: string | null;
  notes: string | null;
  evidence: EvidenceRef[];
};

export type ExtractedLoss = {
  date: string | null;
  line: "GL" | "Property" | "Liquor" | "Other";
  description: string;
  paid: number | null;
  reserved: number | null;
  status: string | null;
  location: string | null;
};

export type ExtractedLossRuns = {
  carrier: string | null;
  as_of: string | null;
  period: string | null;
  no_losses_reported: boolean;
  claims: ExtractedLoss[];
  evidence: EvidenceRef[];
};

export type ExtractedData = {
  application: ExtractedApplication;
  locations: ExtractedLocation[];
  schedule_totals: { building: number | null; contents: number | null; bi: number | null; total: number | null };
  loss_runs: ExtractedLossRuns | null;
};

export type CheckStatus = "pass" | "warn" | "fail";
export type DataCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  blocking?: boolean;
  severity?: Severity;
  evidence?: EvidenceRef[];
};

export type Conflict = {
  id: string;
  checkId?: string;
  title: string;
  severity: Severity;
  detail: string;
  sides: { source: string; value: string; evidence: EvidenceRef[] }[];
  resolution: string;
};

export type Gap = {
  id: string;
  checkId?: string;
  title: string;
  detail: string;
  severity: Severity;
  blocking: boolean;
  whatToRequest: string;
};

export type ReconcileOutput = {
  conflicts: Conflict[];
  gaps: Gap[];
  checks: DataCheck[];
  dataQuality: number;
  notes: string;
};

export type RuleResult = {
  ruleId: string;
  triggered: boolean;
  finding: string;
  evidencePaths: string[];
};

export type RiskOutput = {
  headline: string;
  executive_summary: string;
  rule_results: RuleResult[];
  risk_highlights: { title: string; detail: string; severity: Severity; evidencePaths: string[] }[];
  conditions: string[];
  open_questions: string[];
};

export type RecommendationReason = {
  ruleId: string;
  ruleTitle: string;
  kind: "decline" | "refer" | "flag" | "authority" | "gap";
  detail: string;
  authority?: Authority;
  evidencePaths?: string[];
};

export type PremiumLine = {
  label: string;
  basis: string;
  amount: number;
};

export type PremiumIndication = {
  property: number | null;
  gl: number | null;
  liquor: number | null;
  total: number;
  low: number;
  high: number;
  lines: PremiumLine[];
  notes: string[];
};

export type Recommendation = {
  id: string;
  outcome: RecommendationOutcome;
  merits: Merits;
  expectedIfAccepted: "quote" | "decline" | null;
  authority: Authority;
  headline: string;
  summary: string;
  reasons: RecommendationReason[];
  conditions: string[];
  openQuestions: string[];
  premium: PremiumIndication;
  guideVersion: string;
  generatedAt: string;
};

export type Followup = {
  id: string;
  createdAt: string;
  subject: string;
  body: string;
  items: string[];
  status: "draft" | "sent";
  sentAt?: string;
  sentBy?: string;
};

export type BrokerEmail = {
  subject: string;
  body: string;
  status: "draft" | "sent";
  sentAt?: string;
};

export type Decision = {
  id: string;
  outcome: DecisionOutcome;
  rationale: string;
  conditions: string[];
  decidedById: string;
  decidedByName: string;
  decidedByRole: Role;
  decidedByTitle: string;
  decidedAt: string;
  userAuthority: Authority;
  requiredAuthority: Authority;
  withinAuthority: boolean;
  agreedWithRecommendation: boolean;
  recommendationOutcome: RecommendationOutcome | null;
  override: boolean;
  referredToRole?: "senior" | "cuo";
  quotedPremium?: number | null;
  brokerEmail?: BrokerEmail;
};

export type AuditActor = {
  kind: "agent" | "human" | "system" | "broker";
  name: string;
  role?: string;
  userId?: string;
};

export type AuditEvent = {
  id: string;
  at: string;
  actor: AuditActor;
  action: string;
  summary: string;
  detail?: string;
  meta?: Record<string, unknown>;
  prevHash?: string;
  hash?: string;
};

export type ExtractedFact = {
  path: string;
  label: string;
  group: "insured" | "request" | "location" | "loss" | "financials";
  value: string | number | boolean | null;
  display: string;
  evidence: EvidenceRef[];
};

export type Submission = {
  id: string;
  ref: string;
  receivedAt: string;
  status: SubmissionStatus;
  priority: "high" | "normal";
  email: {
    fromName: string;
    fromEmail: string;
    to: string;
    subject: string;
    body: string;
    receivedAt: string;
  };
  broker: { agency: string; contactName: string; email: string; phone: string };
  documents: SubmissionDocument[];
  agentRuns: AgentRun[];
  facts: ExtractedFact[];
  extracted: ExtractedData | null;
  index: IndexOutput | null;
  reconcile: ReconcileOutput | null;
  risk: RiskOutput | null;
  recommendation: Recommendation | null;
  followup: Followup | null;
  decisions: Decision[];
  events: AuditEvent[];
  assigneeId?: string | null;
  // denormalised for queue views
  insuredName: string;
  lineOfBusiness: string;
  tiv: number | null;
  brokerName: string;
  preparedAt?: string;
  runError?: string | null;
};

export type Toast = { id: string; kind: "success" | "error" | "info"; title: string; detail?: string };

export type PipelineEvent =
  | { type: "stage"; stage: string; status: "start" | "done" | "error"; message: string; run?: AgentRun }
  | { type: "done"; submission: Submission }
  | { type: "error"; message: string };
