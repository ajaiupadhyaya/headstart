import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import {
  createSessionToken,
  getSessionSecret,
  sessionCookie,
} from "@/lib/session";

export async function POST(req: Request) {
  const expected = process.env.APP_PIN;
  if (!expected) {
    return NextResponse.json(
      { error: "Server missing APP_PIN configuration." },
      { status: 500 },
    );
  }

  let body: { pin?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const pin = body.pin ?? "";
  const a = Buffer.from(pin, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Incorrect code." }, { status: 401 });
  }

  const secret = getSessionSecret();
  const token = await createSessionToken(secret);
  const jar = await cookies();
  jar.set(sessionCookie.name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: sessionCookie.maxAge,
  });

  return NextResponse.json({ ok: true });
}
