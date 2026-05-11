import { NextResponse } from "next/server";
import { getChatMode } from "@/lib/agent-session-env";

/**
 * Lets the UI know whether to keep a Managed Agent session id (no secrets exposed).
 */
export async function GET() {
  return NextResponse.json({ chatMode: getChatMode() });
}
