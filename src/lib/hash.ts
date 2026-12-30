import type { AuditActor, AuditEvent } from "./types";

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

type EventDraft = {
  id: string;
  at: string;
  actor: AuditActor;
  action: string;
  summary: string;
  detail?: string;
  meta?: Record<string, unknown>;
};

/** Append a hash-chained event to an existing trail. Each event commits to the previous hash. */
export async function appendChained(events: AuditEvent[], draft: EventDraft): Promise<AuditEvent[]> {
  const prevHash = events.length ? events[events.length - 1].hash ?? "genesis" : "genesis";
  const payload = JSON.stringify({
    id: draft.id,
    at: draft.at,
    actor: draft.actor,
    action: draft.action,
    summary: draft.summary,
    detail: draft.detail ?? null,
    meta: draft.meta ?? null,
    prevHash,
  });
  const hash = await sha256Hex(payload);
  return [...events, { ...draft, prevHash, hash }];
}

export function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

export async function verifyChain(events: AuditEvent[]): Promise<{ valid: boolean; brokenAt?: number }> {
  let prevHash = "genesis";
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const payload = JSON.stringify({
      id: e.id,
      at: e.at,
      actor: e.actor,
      action: e.action,
      summary: e.summary,
      detail: e.detail ?? null,
      meta: e.meta ?? null,
      prevHash,
    });
    const expected = await sha256Hex(payload);
    if (expected !== e.hash || e.prevHash !== prevHash) return { valid: false, brokenAt: i };
    prevHash = e.hash ?? "";
  }
  return { valid: true };
}
