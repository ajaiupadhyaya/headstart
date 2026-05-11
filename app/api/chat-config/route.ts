import { NextResponse } from "next/server";
import { getChatMode } from "@/lib/agent-session-env";

export type PromptSource = "managed_agent" | "env" | "bundled";

function getPromptSource(): PromptSource {
  if (getChatMode() === "managed_agent") return "managed_agent";
  if (process.env.ANTHROPIC_SYSTEM_PROMPT?.trim()) return "env";
  return "bundled";
}

/**
 * Lets the UI know chat routing and which “agent” definition is active (no secrets).
 */
export async function GET() {
  return NextResponse.json({
    chatMode: getChatMode(),
    promptSource: getPromptSource(),
  });
}
