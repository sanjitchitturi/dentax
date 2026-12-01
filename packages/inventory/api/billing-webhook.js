import { inventoryConnection } from "../server/connection.js";
import Stripe from "stripe";
import pg from "pg";
export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET)
    return res.status(503).end();
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  let event;
  try {
    const chunks = [];
    let bytes = 0;
    for await (const c of req) {
      bytes += c.length;
      if (bytes > 1000000) return res.status(413).end();
      chunks.push(Buffer.from(c));
    }
    event = stripe.webhooks.constructEvent(
      Buffer.concat(chunks),
      req.headers["stripe-signature"],
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return res.status(400).end();
  }
  if (
    ![
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
    ].includes(event.type)
  )
    return res.status(200).end();
  const pool = new pg.Pool({
    connectionString: inventoryConnection(),
    max: 1,
  });
  let db;
  try {
    db = await pool.connect();
    await db.query("BEGIN");
    const inserted = await db.query(
      "INSERT INTO dentax_billing_events(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id",
      [event.id],
    );
    if (inserted.rowCount) {
      const incoming = event.data.object,
        customer = incoming.customer;
      const row = (
        await db.query(
          "SELECT * FROM dentax_subscriptions WHERE customer=$1 FOR UPDATE",
          [customer],
        )
      ).rows[0];
      if (!row) throw Error("Subscription lookup pending.");
      const sub = await stripe.subscriptions.retrieve(incoming.id);
      if (sub.metadata.practice !== row.practice)
        throw Error("Inconsistent practice reference.");
      if (
        !row.subscription ||
        row.subscription === sub.id ||
        (row.status === "canceled" && sub.status !== "canceled")
      )
        await db.query(
          "UPDATE dentax_subscriptions SET subscription=$1,status=$2,delinquent_since=CASE WHEN $2='past_due' THEN coalesce(delinquent_since,now()) ELSE NULL END WHERE practice=$3",
          [sub.id, sub.status, row.practice],
        );
    }
    await db.query("COMMIT");
    res.status(200).end();
  } catch {
    await db?.query("ROLLBACK").catch(() => {});
    res.status(503).end();
  } finally {
    db?.release();
    await pool.end();
  }
}
