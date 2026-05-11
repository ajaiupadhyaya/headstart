import { NextResponse } from "next/server";

export async function GET() {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) {
    return NextResponse.json(
      { error: "Push is not configured (missing VAPID_PUBLIC_KEY)." },
      { status: 503 },
    );
  }
  return NextResponse.json({ publicKey: key });
}
