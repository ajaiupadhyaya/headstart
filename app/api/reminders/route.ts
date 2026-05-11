import { NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { reminders } from "@/lib/db/schema";

export async function GET() {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(reminders)
      .where(isNull(reminders.deliveredAt))
      .orderBy(asc(reminders.fireAt))
      .limit(100);
    return NextResponse.json({
      reminders: rows.map((r) => ({
        id: r.id,
        text: r.text,
        fireAt: r.fireAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Database error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    let body: { text?: string; fireAt?: string };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const text = typeof body.text === "string" ? body.text.trim() : "";
    const fireRaw = typeof body.fireAt === "string" ? body.fireAt : "";
    if (!text || !fireRaw) {
      return NextResponse.json({ error: "text and fireAt required" }, { status: 400 });
    }

    const fireAt = new Date(fireRaw);
    if (Number.isNaN(fireAt.getTime())) {
      return NextResponse.json({ error: "Invalid fireAt" }, { status: 400 });
    }

    const db = getDb();
    const [row] = await db
      .insert(reminders)
      .values({ text, fireAt })
      .returning();

    return NextResponse.json({
      reminder: {
        id: row.id,
        text: row.text,
        fireAt: row.fireAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Database error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "id query required" }, { status: 400 });
    }

    const db = getDb();
    await db.delete(reminders).where(and(eq(reminders.id, id), isNull(reminders.deliveredAt)));

    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Database error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
