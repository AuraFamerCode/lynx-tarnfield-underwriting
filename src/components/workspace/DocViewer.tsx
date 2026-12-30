"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { ExternalLink, FileSpreadsheet, FileText, Mail, ShieldAlert, X } from "lucide-react";
import type { EvidenceRef, SubmissionDocument } from "@/lib/types";
import { fmtDate, truncate } from "@/lib/format";
import { Card, Chip, SectionLabel, cn } from "../ui";

export type EvidenceHighlight = { docId: string; quote: string; locator?: string } | null;

export function docTypeIcon(docType: SubmissionDocument["docType"]) {
  if (docType === "schedule" || docType === "financials") return <FileSpreadsheet size={13} />;
  if (docType === "covering_note") return <Mail size={13} />;
  return <FileText size={13} />;
}

export function shortDocLabel(docType: SubmissionDocument["docType"], fallback: string): string {
  switch (docType) {
    case "application":
      return "ACORD 125";
    case "schedule":
      return "SOV";
    case "loss_runs":
      return "Loss runs";
    case "financials":
      return "Financials";
    case "covering_note":
      return "Broker email";
    default:
      return fallback.slice(0, 14);
  }
}

function normalizeWithMap(input: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  let lastWasSpace = false;
  for (let i = 0; i < input.length; i++) {
    let ch = input[i];
    if (ch === "\u2019" || ch === "\u2018") ch = "'";
    else if (ch === "\u201C" || ch === "\u201D") ch = '"';
    else if (ch === "\u2014" || ch === "\u2013") ch = "-";
    if (/\s/.test(ch)) {
      if (lastWasSpace) continue;
      norm += " ";
      map.push(i);
      lastWasSpace = true;
    } else {
      norm += ch.toLowerCase();
      map.push(i);
      lastWasSpace = false;
    }
  }
  return { norm, map };
}

function findQuoteRange(text: string, quote: string): { start: number; end: number } | null {
  const qRaw = (quote || "").trim();
  if (!qRaw) return null;
  const candidates = [qRaw, qRaw.length > 80 ? qRaw.slice(0, 80) : "", qRaw.length > 40 ? qRaw.split(/[.;·]/)[0].trim() : ""].filter((c) => c.length >= 4);
  const textNorm = normalizeWithMap(text);
  for (const cand of candidates) {
    const qNorm = normalizeWithMap(cand).norm.trim();
    if (qNorm.length < 4) continue;
    const idx = textNorm.norm.indexOf(qNorm);
    if (idx >= 0) {
      const start = textNorm.map[idx];
      const end = textNorm.map[idx + qNorm.length - 1] + 1;
      return { start, end };
    }
  }
  return null;
}

function HighlightedText({ text, quote, mono }: { text: string; quote: string | null; mono?: boolean }) {
  const range = useMemo(() => (quote ? findQuoteRange(text, quote) : null), [text, quote]);
  const body = range ? (
    <>
      {text.slice(0, range.start)}
      <mark className="evidence-hit">{text.slice(range.start, range.end)}</mark>
      {text.slice(range.end)}
    </>
  ) : (
    text
  );
  return <pre className={cn("whitespace-pre-wrap break-words font-sans text-[12.3px] leading-[1.62] text-ink-2", mono && "font-mono text-[11.2px] leading-[1.6]")}>{body}</pre>;
}

function ScheduleTable({ doc, highlight }: { doc: SubmissionDocument; highlight: EvidenceHighlight }) {
  const table = doc.table;
  if (!table) return <div className="text-[12.5px] text-muted">No table data parsed for this schedule.</div>;
  const locator = highlight?.docId === doc.id ? `${highlight.locator || ""} ${highlight.quote || ""}` : "";
  const highlightTotal = /total/i.test(locator);
  const moneyCols = new Set<number>();
  table.columns.forEach((c, i) => {
    if (/building|contents|bi\s*\/|total|\$|value/i.test(c)) moneyCols.add(i);
  });
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={i} className="border-b border-line-2 bg-paper/70 px-2 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-muted">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, ri) => {
            const rowId = String(row[0] ?? "");
            const hit = !!rowId && new RegExp(`\\b${rowId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(locator);
            return (
              <tr key={ri} data-hit={hit ? "true" : undefined} className={cn("border-b border-line/70 align-top", hit ? "bg-amber-soft" : "hover:bg-paper/40")}>
                {table.columns.map((_, ci) => {
                  const v = row[ci];
                  return (
                    <td key={ci} className={cn("px-2 py-1.5 text-[11.5px] leading-snug text-ink-2", moneyCols.has(ci) && typeof v === "number" && "text-right tabular-nums text-ink", hit && "font-medium")}>
                      {v === null || v === undefined || v === "" ? <span className="text-amber-700/70">—</span> : typeof v === "number" && moneyCols.has(ci) ? v.toLocaleString("en-US") : String(v)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {table.totals ? (
            <tr data-hit={highlightTotal ? "true" : undefined} className={cn("border-t border-line-2 bg-paper/70 font-semibold", highlightTotal && "bg-amber-soft")}>
              <td className="px-2 py-1.5 text-[11.5px] text-ink">TOTAL</td>
              {table.columns.slice(1).map((_, i) => {
                const v = table.totals![i + 1];
                return (
                  <td key={i} className="px-2 py-1.5 text-right text-[11.5px] tabular-nums text-ink">
                    {typeof v === "number" ? v.toLocaleString("en-US") : ""}
                  </td>
                );
              })}
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

export function DocViewer({
  documents,
  selectedDocId,
  onSelectDoc,
  highlight,
  onClearHighlight,
}: {
  documents: SubmissionDocument[];
  selectedDocId: string | null;
  onSelectDoc: (id: string) => void;
  highlight: EvidenceHighlight;
  onClearHighlight: () => void;
}) {
  const doc = documents.find((d) => d.id === selectedDocId) || documents[0];
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlight && doc && highlight.docId === doc.id && bodyRef.current) {
      const t = setTimeout(() => {
        const el = bodyRef.current?.querySelector("mark.evidence-hit, tr[data-hit='true']");
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 80);
      return () => clearTimeout(t);
    }
  }, [highlight, doc]);

  if (!doc) return null;
  const activeHighlight = highlight && highlight.docId === doc.id ? highlight : null;

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-4 pb-3 pt-3.5">
        <div className="flex items-center justify-between">
          <SectionLabel>Source documents</SectionLabel>
          <span className="text-[10.5px] text-muted">{documents.length} files · evidence on click</span>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {documents.map((d) => {
            const active = d.id === doc.id;
            return (
              <button
                key={d.id}
                onClick={() => onSelectDoc(d.id)}
                className={cn(
                  "focus-ring inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors",
                  active ? "border-forest bg-forest text-white" : "border-line bg-paper/50 text-ink-2 hover:border-forest/30 hover:bg-forest-soft/50"
                )}
              >
                {docTypeIcon(d.docType)}
                {shortDocLabel(d.docType, d.title)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-line bg-paper/40 px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-semibold text-ink">{doc.title}</div>
          <div className="mt-0.5 truncate text-[10.5px] text-muted">
            {doc.filename}
            {doc.pageCount ? ` · ${doc.pageCount} page${doc.pageCount > 1 ? "s" : ""}` : ""}
            {doc.size ? ` · ${(doc.size / 1024).toFixed(0)} KB` : ""}
            {doc.sha256 ? ` · sha256 ${doc.sha256.slice(0, 10)}…` : ""}
          </div>
        </div>
        {doc.originalUrl ? (
          <a
            href={doc.originalUrl}
            target="_blank"
            rel="noreferrer"
            className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-2 hover:border-forest/30 hover:text-forest"
          >
            Original <ExternalLink size={11} />
          </a>
        ) : (
          <Chip tone="outline">Uploaded</Chip>
        )}
      </div>

      {activeHighlight ? (
        <div className="flex items-start gap-2 border-b border-amber/25 bg-amber-soft/70 px-4 py-2">
          <ShieldAlert size={13} className="mt-0.5 shrink-0 text-amber" />
          <div className="min-w-0 flex-1 text-[11px] leading-snug text-amber-900">
            <span className="font-semibold">Cited in the first read:</span> &ldquo;{truncate(activeHighlight.quote, 140)}&rdquo;
          </div>
          <button onClick={onClearHighlight} className="focus-ring rounded p-0.5 text-amber hover:bg-amber-soft" aria-label="Clear evidence highlight">
            <X size={12} />
          </button>
        </div>
      ) : null}

      <div ref={bodyRef} className="doc-paper max-h-[46vh] overflow-auto rounded-b-xl px-4 py-4">
        {doc.docType === "schedule" && doc.table ? (
          <ScheduleTable doc={doc} highlight={activeHighlight} />
        ) : (
          <HighlightedText text={doc.text} quote={activeHighlight?.quote || null} mono={doc.docType === "loss_runs"} />
        )}
        <div className="mt-4 border-t border-line/70 pt-2 text-[10px] text-muted">Received {fmtDate(doc.receivedAt)} · processed by Lynx intake</div>
      </div>
    </Card>
  );
}

export function EvidenceButton({ evidence, onOpen, label }: { evidence: EvidenceRef[]; onOpen: (ev: EvidenceRef) => void; label?: string }) {
  if (!evidence || evidence.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {evidence.slice(0, 3).map((ev, i) => (
        <button
          key={i}
          onClick={(e) => {
            e.stopPropagation();
            onOpen(ev);
          }}
          title={`Source: ${truncate(ev.quote, 160)}`}
          className="focus-ring inline-flex items-center gap-1 rounded-md border border-line bg-paper/60 px-1.5 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-copper/40 hover:bg-copper-soft hover:text-copper"
        >
          <FileText size={10} />
          {label || "Source"}
        </button>
      ))}
    </span>
  );
}
