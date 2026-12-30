import { NextResponse } from "next/server";
import { runPipeline } from "@/lib/agents/pipeline";
import { guessDocType, parseUploadedDocument, titleForDocType } from "@/lib/documents";
import { newId } from "@/lib/hash";
import type { PipelineEvent, SubmissionDocument } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

function extMime(filename: string): string {
  const f = filename.toLowerCase();
  if (f.endsWith(".pdf")) return "application/pdf";
  if (f.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (f.endsWith(".xls")) return "application/vnd.ms-excel";
  if (f.endsWith(".csv")) return "text/csv";
  return "text/plain";
}

export async function POST(req: Request) {
  const contentType = req.headers.get("content-type") || "";
  const encoder = new TextEncoder();

  try {
    let email: { fromName: string; fromEmail: string; to: string; subject: string; body: string };
    let broker: { agency: string; contactName: string; email: string; phone: string };
    let ref: string;
    let receivedAt: string;
    let requestedId: string | undefined;
    let documents: SubmissionDocument[];

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const metaRaw = form.get("meta");
      const meta = metaRaw ? JSON.parse(String(metaRaw)) : {};
      email = meta.email;
      broker = meta.broker;
      ref = meta.ref || `TS-26-${String(Math.floor(Math.random() * 9000) + 1000)}`;
      receivedAt = meta.receivedAt || new Date().toISOString();
      const files = form.getAll("files").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
      if (!files.length) {
        return NextResponse.json({ error: "Attach at least one document (PDF, XLSX, CSV or TXT)." }, { status: 400 });
      }
      documents = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const buffer = Buffer.from(await file.arrayBuffer());
        const parsed = await parseUploadedDocument(file.name, extMime(file.name) || file.type, buffer);
        documents.push({
          id: `${ref}-doc${i + 1}`,
          title: titleForDocType(parsed.docType, file.name),
          filename: file.name,
          docType: parsed.docType,
          mime: extMime(file.name) || file.type || "application/octet-stream",
          receivedAt,
          pageCount: parsed.pageCount,
          size: parsed.size,
          sha256: parsed.sha256,
          text: parsed.text,
          table: parsed.table,
          originalUrl: undefined,
        });
      }
    } else {
      const body = await req.json();
      email = body.email;
      broker = body.broker;
      ref = body.ref;
      receivedAt = body.receivedAt || new Date().toISOString();
      requestedId = typeof body.id === "string" && body.id ? body.id : undefined;
      const rawDocs = Array.isArray(body.documents) ? body.documents : [];
      if (!rawDocs.length) return NextResponse.json({ error: "No documents supplied." }, { status: 400 });
      documents = rawDocs.map((d: any, i: number) => ({
        id: d.id || `${ref}-doc${i + 1}`,
        title: d.title || titleForDocType(guessDocType(d.filename || "document"), d.filename || "document"),
        filename: d.filename || `document-${i + 1}`,
        docType: d.docType || guessDocType(d.filename || "document"),
        mime: d.mime || "application/octet-stream",
        receivedAt,
        pageCount: d.pageCount,
        size: d.size,
        sha256: d.sha256,
        text: String(d.text || ""),
        table: d.table,
        originalUrl: d.originalUrl,
      }));
    }

    if (!email?.subject || !email?.body) {
      return NextResponse.json({ error: "Broker email subject and body are required." }, { status: 400 });
    }
    if (!broker?.agency || !broker?.contactName) {
      broker = { agency: broker?.agency || "Unknown agency", contactName: broker?.contactName || "Broker", email: broker?.email || "", phone: broker?.phone || "" };
    }

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (e: PipelineEvent) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
          } catch {
            // stream closed
          }
        };
        try {
          const submission = await runPipeline({
            id: requestedId || newId("sub"),
            ref,
            receivedAt,
            email,
            broker,
            documents,
            onEvent: send,
          });
          // runPipeline emits the final "done" event through onEvent; nothing more to send.
          void submission;
        } catch (e) {
          send({ type: "error", message: e instanceof Error ? e.message : String(e) });
        } finally {
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to start the agents" }, { status: 500 });
  }
}
