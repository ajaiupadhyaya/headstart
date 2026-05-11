import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import type { MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { getChatMode } from "@/lib/agent-session-env";
import { DEFAULT_MODEL, getAssistantSystemPrompt } from "@/lib/constants";
import { runManagedAgentChat } from "@/lib/managed-agent-chat";
import { clientIp, rateLimitChat } from "@/lib/rate-limit";

const MAX_MESSAGES = 40;
const MAX_CONTENT_CHARS = 12000;

export async function POST(req: Request) {
  const ip = clientIp(req);
  const limited = rateLimitChat(ip);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Too many requests. Try again soon.", retryAfter: limited.retryAfterSec },
      { status: 429 },
    );
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Missing ANTHROPIC_API_KEY on server." },
      { status: 500 },
    );
  }

  let body: {
    messages?: Array<{ role: string; content: string }>;
    sessionId?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const raw = body.messages;
  if (!Array.isArray(raw) || raw.length === 0) {
    return NextResponse.json({ error: "messages required" }, { status: 400 });
  }

  if (raw.length > MAX_MESSAGES) {
    return NextResponse.json({ error: "Too many messages in turn." }, { status: 400 });
  }

  const messages: MessageParam[] = [];
  let totalChars = 0;
  for (const m of raw) {
    if (m.role !== "user" && m.role !== "assistant") {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    }
    if (typeof m.content !== "string") {
      return NextResponse.json({ error: "Invalid content" }, { status: 400 });
    }
    const text = m.content.trim();
    if (!text) continue;
    totalChars += text.length;
    messages.push({ role: m.role, content: text });
  }

  if (messages.length === 0) {
    return NextResponse.json({ error: "No message content" }, { status: 400 });
  }

  if (totalChars > MAX_CONTENT_CHARS) {
    return NextResponse.json({ error: "Message too long." }, { status: 400 });
  }

  const anthropic = new Anthropic({ apiKey });
  const signal = req.signal;

  if (getChatMode() === "managed_agent") {
    let readable: ReadableStream<Uint8Array>;
    try {
      readable = await runManagedAgentChat({
        client: anthropic,
        signal,
        incomingSessionId:
          typeof body.sessionId === "string" && body.sessionId.trim()
            ? body.sessionId.trim()
            : undefined,
        messages,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Managed agent error.";
      return NextResponse.json({ error: msg }, { status: 500 });
    }

    return new NextResponse(readable, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  const stream = anthropic.messages.stream({
    model: DEFAULT_MODEL,
    max_tokens: 8192,
    system: getAssistantSystemPrompt(),
    messages,
  });

  const encoder = new TextEncoder();
  const readable = new ReadableStream({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta") {
            const d = event.delta;
            if (d.type === "text_delta" && d.text) {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ t: d.text })}\n\n`),
              );
            }
          }
        }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new NextResponse(readable, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
