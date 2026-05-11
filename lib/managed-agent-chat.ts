import Anthropic from "@anthropic-ai/sdk";
import { parseVaultIds } from "@/lib/agent-session-env";

function errorSummary(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function textFromAgentBlocks(
  content: ReadonlyArray<{ type: string; text?: string }>,
): string {
  return content
    .filter((b): b is { type: "text"; text: string } => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("");
}

/**
 * Streams Managed Agent session events into SSE payloads compatible with the chat UI (`t`, `done`, `sessionId`, `needsAction`).
 */
export async function runManagedAgentChat(options: {
  client: Anthropic;
  signal: AbortSignal;
  incomingSessionId: string | undefined;
  messages: ReadonlyArray<{ role: string; content: unknown }>;
}): Promise<ReadableStream<Uint8Array>> {
  const agentId = process.env.ANTHROPIC_AGENT_ID?.trim();
  const environmentId = process.env.ANTHROPIC_ENVIRONMENT_ID?.trim();
  if (!agentId || !environmentId) {
    throw new Error(
      "managed_agent mode requires ANTHROPIC_AGENT_ID and ANTHROPIC_ENVIRONMENT_ID.",
    );
  }

  const last = [...options.messages].reverse().find((m) => m.role === "user");
  const userMessage =
    last && typeof last.content === "string" ? last.content.trim() : "";
  if (!last || !userMessage) {
    throw new Error("Latest message must be a non-empty user message.");
  }

  const vaultIds = parseVaultIds(process.env.ANTHROPIC_VAULT_IDS);
  const encoder = new TextEncoder();

  let sessionId = options.incomingSessionId?.trim() || "";

  async function consumeSessionStream(forSessionId: string, controller: ReadableStreamDefaultController<Uint8Array>) {
    const stream = await options.client.beta.sessions.events.stream(forSessionId, {}, {
      signal: options.signal,
    });

    for await (const event of stream) {
      if (options.signal.aborted) break;

      if (event.type === "agent.message") {
        const text = textFromAgentBlocks(event.content);
        if (text) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ t: text })}\n\n`));
        }
      }

      if (event.type === "session.error") {
        const inner = event.error as { message?: string };
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              error: typeof inner.message === "string" ? inner.message : "Session error",
            })}\n\n`,
          ),
        );
      }

      if (event.type === "session.status_idle") {
        const sr = event.stop_reason;
        if (sr?.type === "requires_action") {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                needsAction: true,
                message:
                  "The agent needs confirmation or input in Claude’s environment (tool / MCP approval). Open the session in the Anthropic Console or approve tools there if your setup requires it.",
              })}\n\n`,
            ),
          );
          return;
        }
        if (sr?.type === "end_turn") {
          return;
        }
        if (sr?.type === "retries_exhausted") {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ error: "The agent exhausted retries." })}\n\n`,
            ),
          );
          return;
        }
      }

      if (event.type === "session.status_terminated") {
        return;
      }
    }
  }

  return new ReadableStream({
    async start(controller) {
      try {
        if (!sessionId) {
          const session = await options.client.beta.sessions.create(
            {
              agent: agentId,
              environment_id: environmentId,
              ...(vaultIds ? { vault_ids: vaultIds } : {}),
            },
            { signal: options.signal },
          );
          sessionId = session.id;
        }

        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ sessionId })}\n\n`),
        );

        await options.client.beta.sessions.events.send(
          sessionId,
          {
            events: [
              {
                type: "user.message",
                content: [{ type: "text", text: userMessage }],
              },
            ],
          },
          { signal: options.signal },
        );

        await consumeSessionStream(sessionId, controller);

        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
        controller.close();
      } catch (err) {
        if (options.signal.aborted) {
          try {
            controller.close();
          } catch {
            /* ignore */
          }
          return;
        }
        const msg = errorSummary(err);
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ error: msg })}\n\n`),
          );
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
          controller.close();
        } catch {
          controller.error(err);
        }
      }
    },
    cancel() {
      /* client disconnected; Request signal should abort fetches */
    },
  });
}
