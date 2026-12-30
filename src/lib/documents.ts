import * as XLSX from "xlsx";
import crypto from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";

export type ParsedDocument = {
  docType: "application" | "schedule" | "loss_runs" | "covering_note" | "financials" | "other";
  text: string;
  table?: {
    columns: string[];
    rows: (string | number | null)[][];
    totals?: (number | null)[];
  };
  pageCount?: number;
  sha256: string;
  size: number;
};

export function guessDocType(filename: string): ParsedDocument["docType"] {
  const f = filename.toLowerCase();
  if (/loss\s*run|lossrun|claims history|loss history/.test(f)) return "loss_runs";
  if (/statement of values|statement of value|\bsov\b|location schedule|schedule of locations|schedule of values/.test(f)) return "schedule";
  if (/financial|balance sheet|income statement|financials/.test(f)) return "financials";
  if (/covering note|cover note|cover email|email/.test(f)) return "covering_note";
  if (/acord|application|\bapp\b/.test(f)) return "application";
  return "other";
}

export function titleForDocType(docType: ParsedDocument["docType"], filename: string): string {
  switch (docType) {
    case "application":
      return "ACORD 125 application";
    case "schedule":
      return "Statement of values";
    case "loss_runs":
      return "Loss runs (5 years)";
    case "financials":
      return "Financial summary";
    case "covering_note":
      return "Broker covering note";
    default:
      return filename.replace(/\.[a-z0-9]+$/i, "");
  }
}

function toNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/[$,\s]/g, "");
    if (cleaned === "" || /^[-—–]+$/.test(cleaned)) return null;
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function parseWorkbookTable(rows: unknown[][]): ParsedDocument["table"] {
  // Locate header row: contains "Address" and ("Building" or "Loc")
  const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i].map(norm);
    if (cells.some((c) => c.includes("address")) && cells.some((c) => c.includes("building") || c.includes("loc"))) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return undefined;
  const headerRow = rows[headerIdx];
  let lastCol = headerRow.length;
  while (lastCol > 0 && String(headerRow[lastCol - 1] ?? "").trim() === "") lastCol--;
  const columns = headerRow.slice(0, lastCol).map((c) => String(c ?? "").trim());
  const outRows: (string | number | null)[][] = [];
  let totals: (number | null)[] | undefined;
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const raw = rows[i];
    if (!raw || raw.every((c) => c === null || c === undefined || String(c).trim() === "")) continue;
    const first = String(raw[0] ?? "").trim();
    const cells: (string | number | null)[] = [];
    for (let c = 0; c < columns.length; c++) {
      const v = raw[c];
      if (typeof v === "number") cells.push(v);
      else if (v === null || v === undefined || String(v).trim() === "") cells.push(null);
      else {
        const num = toNumber(v);
        const looksMoney = /\$/.test(String(v)) || (num !== null && Math.abs(num) >= 1000);
        cells.push(looksMoney && num !== null ? num : String(v).trim());
      }
    }
    if (/^total/i.test(first)) {
      totals = cells.map((c) => (typeof c === "number" ? c : toNumber(c)));
      continue;
    }
    if (/^loc\b|^l-\d+|^\d+$/.test(first.toLowerCase()) || cells.some((c) => typeof c === "string" && /[A-Z]{2}/.test(c))) {
      outRows.push(cells);
    }
  }
  return { columns, rows: outRows, totals };
}

export function workbookToText(rows: unknown[][]): string {
  return rows
    .map((r) => (r ?? []).map((c) => (c === null || c === undefined ? "" : String(c))).join("\t"))
    .filter((line) => line.trim().length > 0)
    .join("\n");
}

export async function parseUploadedDocument(filename: string, mime: string, buffer: Buffer, docTypeOverride?: ParsedDocument["docType"]): Promise<ParsedDocument> {
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const lower = filename.toLowerCase();
  const docType = docTypeOverride ?? guessDocType(filename);

  if (lower.endsWith(".pdf") || mime === "application/pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const result = await extractText(pdf, { mergePages: true });
    const text = (Array.isArray(result.text) ? result.text.join("\n") : result.text).trim();
    return { docType, text, pageCount: result.totalPages ?? pdf.numPages, sha256, size: buffer.length };
  }

  if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".csv") || mime.includes("spreadsheet") || mime.includes("excel") || mime === "text/csv") {
    const wb = XLSX.read(buffer, { type: "buffer" });
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
    const table = parseWorkbookTable(rows);
    return {
      docType: docType === "other" ? "schedule" : docType,
      text: workbookToText(rows),
      table,
      pageCount: wb.SheetNames.length,
      sha256,
      size: buffer.length,
    };
  }

  // plain text / email / unknown → treat as text
  const text = buffer.toString("utf8");
  return { docType, text, sha256, size: buffer.length };
}

/** Convert a parsed schedule table into text the extraction agent can read deterministically. */
export function schedulePromptPayload(doc: { id: string; title: string; filename: string; text: string; table?: { columns: string[]; rows: (string | number | null)[][]; totals?: (number | null)[] } }): string {
  const tableJson = doc.table
    ? JSON.stringify({ columns: doc.table.columns, rows: doc.table.rows, total_row: doc.table.totals ?? null }, null, 1)
    : "null";
  return `DOCUMENT ${doc.id} — ${doc.title} (${doc.filename})\n\nRAW SHEET TEXT:\n${doc.text.slice(0, 6000)}\n\nPARSED TABLE (rows aligned to columns):\n${tableJson.slice(0, 12000)}`;
}
