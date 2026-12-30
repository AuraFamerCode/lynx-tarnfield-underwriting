import { NextResponse } from "next/server";
import { draftBrokerReply } from "@/lib/agents/pipeline";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const draft = await draftBrokerReply({
      insuredName: String(body.insuredName || ""),
      ref: String(body.ref || ""),
      brokerContact: String(body.brokerContact || ""),
      brokerAgency: String(body.brokerAgency || ""),
      outcome: String(body.outcome || "quote"),
      rationale: String(body.rationale || ""),
      conditions: Array.isArray(body.conditions) ? body.conditions.map(String) : [],
      quotedPremium: typeof body.quotedPremium === "number" ? body.quotedPremium : null,
      effectiveDate: body.effectiveDate ? String(body.effectiveDate) : null,
      lines: Array.isArray(body.lines) ? body.lines.map(String) : [],
      underwriterName: String(body.underwriterName || "Underwriting Desk"),
      underwriterTitle: String(body.underwriterTitle || "Tarnfield Commercial Insurance"),
    });
    return NextResponse.json(draft);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not draft broker email" }, { status: 500 });
  }
}
