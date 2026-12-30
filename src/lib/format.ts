export function fmtMoney(n: number | null | undefined, opts?: { compact?: boolean }): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  if (opts?.compact) {
    const abs = Math.abs(n);
    if (abs >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1)}B`;
    if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(abs >= 100_000_000 ? 0 : 1)}M`;
    if (abs >= 1_000) return `$${(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  }
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

export function fmtNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return n.toLocaleString("en-US");
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function fmtDateLong(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "long", day: "numeric", year: "numeric" });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) +
    " · " +
    d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  );
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function timeAgo(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const diff = Math.max(0, now - t);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return fmtDate(iso);
}

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

// ── Working-day SLA (first response target: 3 working days) ────────────────
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from.getTime());
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d;
}

export type SlaInfo = {
  due: Date;
  hoursLeft: number;
  tone: "ok" | "warn" | "late";
  label: string;
  dayOf: string;
};

export function slaInfo(receivedAt: string, now: number = Date.now()): SlaInfo {
  const received = new Date(receivedAt);
  const due = addBusinessDays(received, 3);
  const msLeft = due.getTime() - now;
  const hoursLeft = msLeft / 3600000;
  let tone: SlaInfo["tone"] = "ok";
  if (hoursLeft <= 0) tone = "late";
  else if (hoursLeft <= 24) tone = "warn";
  let label: string;
  if (hoursLeft <= 0) {
    const over = Math.abs(hoursLeft);
    label = over >= 24 ? `Overdue ${Math.floor(over / 24)}d` : `Overdue ${Math.max(1, Math.round(over))}h`;
  } else if (hoursLeft < 24) {
    label = `Due in ${Math.max(1, Math.round(hoursLeft))}h`;
  } else {
    label = `Due in ${Math.floor(hoursLeft / 24)}d`;
  }
  // count business days elapsed (1-based "Day X of 3")
  let elapsed = 0;
  const cursor = new Date(received.getTime());
  const limit = new Date(Math.min(now, due.getTime()));
  while (elapsed < 3) {
    const next = addBusinessDays(cursor, 1);
    if (next.getTime() <= limit.getTime()) {
      elapsed++;
      cursor.setTime(next.getTime());
    } else break;
  }
  const dayOf = tone === "late" ? "Past SLA" : `Day ${Math.min(3, elapsed + 1)} of 3`;
  return { due, hoursLeft, tone, label, dayOf };
}

export const STATUS_META: Record<string, { label: string; description: string; className: string; dot: string }> = {
  new: {
    label: "New",
    description: "Received from broker — first read not run",
    className: "bg-sky-50 text-sky-800 border-sky-200",
    dot: "bg-sky-500",
  },
  processing: {
    label: "In first read",
    description: "Agents are preparing the submission",
    className: "bg-indigo-50 text-indigo-800 border-indigo-200",
    dot: "bg-indigo-500",
  },
  needs_info: {
    label: "Awaiting broker",
    description: "Information requested from the broker",
    className: "bg-amber-50 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
  },
  ready: {
    label: "Ready for decision",
    description: "First read prepared — waiting for an underwriter",
    className: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dot: "bg-emerald-500",
  },
  referred: {
    label: "Referred",
    description: "Referred to a higher authority",
    className: "bg-violet-50 text-violet-800 border-violet-200",
    dot: "bg-violet-500",
  },
  decided: {
    label: "Decided",
    description: "Quoted or declined by an underwriter",
    className: "bg-stone-100 text-stone-800 border-stone-300",
    dot: "bg-stone-500",
  },
};

export const OUTCOME_META: Record<string, { label: string; className: string; tone: string }> = {
  quote: { label: "Quote", className: "bg-emerald-50 text-emerald-800 border-emerald-200", tone: "emerald" },
  refer: { label: "Refer", className: "bg-amber-50 text-amber-900 border-amber-200", tone: "amber" },
  decline: { label: "Decline", className: "bg-red-50 text-red-800 border-red-200", tone: "red" },
  request_info: { label: "Request info", className: "bg-sky-50 text-sky-800 border-sky-200", tone: "sky" },
};

export function recommendationLabel(outcome: string, authority?: string): string {
  if (outcome === "refer" && authority === "senior") return "Refer to Senior UW";
  if (outcome === "refer" && authority === "cuo") return "Refer to CUO";
  if (outcome === "request_info") return "Request info";
  if (outcome === "quote") return "Quote";
  if (outcome === "decline") return "Decline";
  return outcome;
}

export function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n - 1).trimEnd() + "…";
}

export function titleCase(s: string): string {
  return s.replace(/(^|\s)\w/g, (c) => c.toUpperCase());
}
