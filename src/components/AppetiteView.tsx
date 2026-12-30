"use client";

import React from "react";
import { BookOpen, Calculator, FileCheck2, Scale, ShieldCheck, Sparkles } from "lucide-react";
import {
  APPETITE_EFFECTIVE,
  APPETITE_RULES,
  APPETITE_VERSION,
  AUTHORITY_LABEL,
  AUTHORITY_LIMITS,
  CLASS_LABELS,
  DOCUMENT_CHECKLIST,
  PRICING_GUIDE,
  type AppetiteRule,
} from "@/lib/appetite";
import { Card, Chip, SectionLabel, cn } from "./ui";

function RuleCard({ rule }: { rule: AppetiteRule }) {
  const tone = rule.category === "decline" ? "red" : rule.category === "refer" ? "amber" : "neutral";
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md border border-line bg-paper px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted">{rule.id}</span>
        <span className="text-[13px] font-semibold text-ink">{rule.title}</span>
        {rule.authority ? <Chip tone="violet">{AUTHORITY_LABEL[rule.authority]}</Chip> : null}
        {rule.category === "flag" ? <Chip tone="outline">Attention only — no referral</Chip> : null}
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">{rule.rule}</p>
    </div>
  );
}

export function AppetiteView() {
  const declines = APPETITE_RULES.filter((r) => r.category === "decline");
  const refers = APPETITE_RULES.filter((r) => r.category === "refer");
  const flags = APPETITE_RULES.filter((r) => r.category === "flag");

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">Appetite Guide v{APPETITE_VERSION} · effective {APPETITE_EFFECTIVE}</div>
          <h1 className="mt-2 font-serif text-[32px] leading-none tracking-[-0.01em] text-ink">What Tarnfield writes — and what the agents check</h1>
          <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-muted">
            This is the exact guide the Appetite &amp; Risk Review agent applies on every submission. Rule ids appear in the workspace, in the broker follow-ups and in the
            decision record — so anyone can see which rule drove a recommendation.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[11.5px] text-muted">
          <BookOpen size={14} className="text-forest" /> Versioned &amp; dated · v{APPETITE_VERSION}
        </div>
      </div>

      <div className="mt-7 grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-red-soft text-red">
                  <span className="text-[12px] font-bold">D</span>
                </span>
                <div className="text-[13.5px] font-semibold text-ink">Decline rules</div>
              </div>
              <span className="text-[11px] text-muted">Any one triggered → first read recommends decline</span>
            </div>
            <div className="space-y-2.5 px-5 py-4">
              {declines.map((r) => (
                <RuleCard key={r.id} rule={r} />
              ))}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-soft text-amber">
                  <span className="text-[12px] font-bold">R</span>
                </span>
                <div className="text-[13.5px] font-semibold text-ink">Referral rules</div>
              </div>
              <span className="text-[11px] text-muted">Triggered → file must be decided at the stated authority</span>
            </div>
            <div className="space-y-2.5 px-5 py-4">
              {refers.map((r) => (
                <RuleCard key={r.id} rule={r} />
              ))}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-paper-2 text-ink-2">
                  <span className="text-[12px] font-bold">F</span>
                </span>
                <div className="text-[13.5px] font-semibold text-ink">Attention flags</div>
              </div>
              <span className="text-[11px] text-muted">Shown to the underwriter; no referral on their own</span>
            </div>
            <div className="space-y-2.5 px-5 py-4">
              {flags.map((r) => (
                <RuleCard key={r.id} rule={r} />
              ))}
            </div>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="px-5 py-4">
            <div className="flex items-center gap-2">
              <Scale size={15} className="text-forest" />
              <div className="text-[13px] font-semibold text-ink">Authority matrix</div>
            </div>
            <div className="mt-3 space-y-2.5">
              {(["underwriter", "senior", "cuo"] as const).map((a) => (
                <div key={a} className="rounded-lg border border-line bg-paper/40 px-3.5 py-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-ink">{AUTHORITY_LABEL[a]}</span>
                    <span className="text-[11px] tabular-nums text-muted">
                      {a === "cuo" ? "Unlimited" : `≤ ${(AUTHORITY_LIMITS[a].maxTiv / 1_000_000).toFixed(0)}M TIV · ≤ $${AUTHORITY_LIMITS[a].maxPremium / 1000}k`}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{AUTHORITY_LIMITS[a].description}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-lg border border-amber/25 bg-amber-soft/40 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-900">
              <strong>Appetite exception:</strong> quoting a risk the first read recommends declining needs at least Senior Underwriter authority and is recorded as an override
              with a written rationale.
            </div>
          </Card>

          <Card className="px-5 py-4">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-copper" />
              <div className="text-[13px] font-semibold text-ink">How the recommendation is derived</div>
            </div>
            <ol className="mt-3 space-y-3">
              {[
                { n: "1", t: "Rule evaluation", d: "Numeric rules (loss counts, TIV thresholds, wind-zone values, year built, deductibles, entity age) are computed in code and checked in code. Judgment rules (class, liquor service, vacancy, prior actions) are assessed by the agent against the fact ledger." },
                { n: "2", t: "Evidence binding", d: "Every finding cites fact ledger paths that resolve to quotes in the source documents. Facts without a source are not used." },
                { n: "3", t: "Policy derivation", d: "The recommendation outcome is derived from the rule results: decline trigger → Decline; blocking gap → Request info; referral trigger or size above Underwriter authority → Refer; otherwise Quote. The LLM writes the reasoning; policy code sets the outcome." },
              ].map((s) => (
                <li key={s.n} className="flex gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-forest text-[10.5px] font-semibold text-white">{s.n}</span>
                  <div>
                    <div className="text-[12.5px] font-semibold text-ink">{s.t}</div>
                    <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{s.d}</div>
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="px-5 py-4">
            <div className="flex items-center gap-2">
              <FileCheck2 size={15} className="text-forest" />
              <div className="text-[13px] font-semibold text-ink">Submission checklist</div>
            </div>
            <div className="mt-3 space-y-2">
              {DOCUMENT_CHECKLIST.map((c) => (
                <div key={c.key} className="rounded-lg border border-line bg-paper/40 px-3 py-2">
                  <div className="text-[12px] font-medium text-ink-2">{c.label}</div>
                  <div className="text-[11px] leading-snug text-muted">{c.requirement}</div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="px-5 py-4">
            <div className="flex items-center gap-2">
              <Calculator size={15} className="text-forest" />
              <div className="text-[13px] font-semibold text-ink">Indicative pricing guide</div>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{PRICING_GUIDE.description}</p>
            <div className="mt-3">
              <SectionLabel>Property — rate per $100 of TIV</SectionLabel>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {Object.entries(PRICING_GUIDE.property.constructionRatePer100).map(([k, v]) => (
                  <Chip key={k} tone="outline">
                    {k}: ${v.toFixed(2)}
                  </Chip>
                ))}
              </div>
              <SectionLabel className="mt-3">GL — per $1M of revenue</SectionLabel>
              <div className="mt-1.5 grid grid-cols-2 gap-1">
                {Object.entries(PRICING_GUIDE.gl.ratePerMillionRevenue).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between rounded border border-line/70 bg-paper/40 px-2 py-1 text-[10.5px] text-ink-2">
                    <span className="truncate">{CLASS_LABELS[k] || k}</span>
                    <span className="tabular-nums text-muted">${v.toLocaleString("en-US")}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2.5 text-[11px] leading-snug text-muted">
                Liquor exposure adds ${PRICING_GUIDE.gl.liquorAddOn.toLocaleString("en-US")} · minimum premiums ${PRICING_GUIDE.property.minPremium.toLocaleString("en-US")} property /{" "}
                {PRICING_GUIDE.gl.minPremium.toLocaleString("en-US")} GL · indicative range ±{Math.round(PRICING_GUIDE.range * 100)}%.
              </div>
            </div>
          </Card>

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface/60 px-4 py-3 text-[11.5px] leading-relaxed text-muted">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald" />
            <span>
              This guide is fictional sample data for the Tarnfield demonstration. In production it would be versioned in the policy system and owned by the Chief Underwriting
              Officer; each recommendation stores the guide version it was assessed against.
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
