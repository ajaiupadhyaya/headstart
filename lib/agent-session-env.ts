/** How chat is routed: classic Messages API vs Anthropic Managed Agent sessions */
export type ChatMode = "messages" | "managed_agent";

export function getChatMode(): ChatMode {
  const m = process.env.ANTHROPIC_CHAT_MODE?.trim().toLowerCase();
  if (m === "managed_agent") return "managed_agent";
  return "messages";
}

export function parseVaultIds(raw: string | undefined): string[] | undefined {
  if (!raw?.trim()) return undefined;
  const ids = raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return ids.length ? ids : undefined;
}
