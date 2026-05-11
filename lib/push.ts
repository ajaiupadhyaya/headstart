import webpush from "web-push";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import * as schema from "@/lib/db/schema";

type Db = ReturnType<typeof getDb>;

export function configureWebPush(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:headstart@localhost";
  if (!pub || !priv) return false;
  webpush.setVapidDetails(subject, pub, priv);
  return true;
}

export async function sendReminderNotifications(
  db: Db,
  reminderText: string,
): Promise<void> {
  if (!configureWebPush()) return;

  const subs = await db.select().from(schema.pushSubscriptions);
  const payload = JSON.stringify({
    title: "Headstart reminder",
    body: reminderText.slice(0, 500),
  });

  for (const s of subs) {
    try {
      await webpush.sendNotification(
        {
          endpoint: s.endpoint,
          keys: { p256dh: s.p256dh, auth: s.auth },
        },
        payload,
      );
    } catch (e: unknown) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await db
          .delete(schema.pushSubscriptions)
          .where(eq(schema.pushSubscriptions.endpoint, s.endpoint));
      }
    }
  }
}
