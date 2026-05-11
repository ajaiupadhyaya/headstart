const COOKIE_NAME = "headstart_session";
const MAX_AGE_SEC = 60 * 60 * 24 * 30;

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Buffer.from(sig).toString("hex");
}

export function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.APP_PIN ||
    "dev-only-change-session-secret"
  );
}

export async function createSessionToken(secret: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_SEC;
  const expStr = String(exp);
  const sig = await hmacSha256Hex(secret, expStr);
  const payload = `${expStr}.${sig}`;
  return Buffer.from(payload, "utf8").toString("base64url");
}

function base64UrlToUtf8(token: string): string {
  const pad = token.length % 4 === 0 ? "" : "=".repeat(4 - (token.length % 4));
  const b64 = token.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  let out = "";
  for (let i = 0; i < bin.length; i++) out += String.fromCharCode(bin.charCodeAt(i));
  return out;
}

export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<boolean> {
  try {
    const raw = base64UrlToUtf8(token);
    const dot = raw.lastIndexOf(".");
    if (dot === -1) return false;
    const expStr = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
      return false;
    }
    const expected = await hmacSha256Hex(secret, expStr);
    if (sig.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) {
      diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export const sessionCookie = {
  name: COOKIE_NAME,
  maxAge: MAX_AGE_SEC,
};
