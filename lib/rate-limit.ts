type Entry = { count: number; resetAt: number };

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 40;
const buckets = new Map<string, Entry>();

export function rateLimitChat(ip: string): { ok: boolean; retryAfterSec?: number } {
  const now = Date.now();
  let e = buckets.get(ip);
  if (!e || now > e.resetAt) {
    e = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(ip, e);
  }
  if (e.count >= MAX_REQUESTS) {
    return { ok: false, retryAfterSec: Math.ceil((e.resetAt - now) / 1000) };
  }
  e.count += 1;
  return { ok: true };
}

export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  if (xf) return xf.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip") || "unknown";
}
