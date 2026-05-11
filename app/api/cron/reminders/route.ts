import { NextResponse } from "next/server";
import { and, eq, isNull, lte } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { reminders } from "@/lib/db/schema";
import { sendReminderNotifications } from "@/lib/push";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getDb();
    const now = new Date();

    const due = await db
      .select()
      .from(reminders)
      .where(and(isNull(reminders.deliveredAt), lte(reminders.fireAt, now)));

    let sent = 0;
    for (const r of due) {
      await sendReminderNotifications(db, r.text);
      await db
        .update(reminders)
        .set({ deliveredAt: new Date() })
        .where(eq(reminders.id, r.id));
      sent += 1;
    }

    return NextResponse.json({ processed: due.length, markedDelivered: sent });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
