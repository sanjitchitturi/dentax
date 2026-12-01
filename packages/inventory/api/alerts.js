import { inventoryConnection } from "../server/connection.js";
import pg from "pg";
import { alerts, alertPath } from "../src/alerts.js";
import { practiceView } from "../server/access.js";
import { localDay } from "../src/quantities.js";

export async function deliverStockAlerts(db, deliver = fetch) {
  const day = localDay();
  const { rows } = await db.query(
    `SELECT p.state,u.email,u.id,u.role,u.receive,u.allowed_locations,u.alert_kinds
     FROM dentax_v2_staff u JOIN dentax_v2_practices p ON p.id=u.practice
     WHERE NOT u.suspended AND cardinality(u.alert_kinds)>0
     AND NOT EXISTS(SELECT 1 FROM dentax_alert_deliveries d WHERE d.staff=u.id AND d.day=$1)`,
    [day],
  );
  let sent = 0,
    failed = 0;
  for (const user of rows) {
    const items = alerts(practiceView(user.state, user)).filter((item) =>
      user.alert_kinds.includes(item.kind),
    );
    if (!items.length) continue;
    try {
      const result = await deliver("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env.RESEND_API_KEY,
          "Content-Type": "application/json",
          "Idempotency-Key": "stock-" + user.id + "-" + day,
        },
        body: JSON.stringify({
          from: process.env.ALERT_FROM,
          to: [user.email],
          subject: "Dentax stock alerts",
          text:
            user.state.name +
            "\n\n" +
            items
              .map(
                (item) =>
                  item.kind +
                  ": " +
                  item.text +
                  (item.threshold
                    ? " · within " + item.threshold + " days"
                    : "") +
                  "\n" +
                  new URL(alertPath(item), process.env.DENTAX_ORIGIN).href,
              )
              .join("\n\n"),
        }),
      });
      if (!result.ok) throw Error("Delivery failed");
      await db.query(
        "INSERT INTO dentax_alert_deliveries(staff,day) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [user.id, day],
      );
      sent++;
    } catch {
      failed++;
    }
  }
  return { sent, failed };
}
export default async function handler(req, res) {
  if (
    !process.env.CRON_SECRET ||
    req.headers.authorization !== "Bearer " + process.env.CRON_SECRET
  )
    return res.status(401).end();
  if (!process.env.DENTAX_ORIGIN)
    return res
      .status(503)
      .json({ error: "DENTAX_ORIGIN configuration required." });
  if (!process.env.RESEND_API_KEY || !process.env.ALERT_FROM)
    return res.status(200).json({ sent: 0, failed: 0, skipped: true });
  const pool = new pg.Pool({
    connectionString: inventoryConnection(),
    max: 1,
  });
  try {
    const result = await deliverStockAlerts(pool);
    return res.status(result.failed ? 503 : 200).json(result);
  } catch {
    return res
      .status(503)
      .json({ error: "Alert delivery could not complete." });
  } finally {
    await pool.end();
  }
}
