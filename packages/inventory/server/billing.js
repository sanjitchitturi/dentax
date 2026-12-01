import Stripe from "stripe";
export const billingSchema = `CREATE TABLE IF NOT EXISTS dentax_subscriptions(practice text PRIMARY KEY REFERENCES dentax_v2_practices(id),trial_end timestamptz NOT NULL DEFAULT now()+interval '14 days',customer text UNIQUE,subscription text UNIQUE,status text NOT NULL DEFAULT 'trial',delinquent_since timestamptz);
CREATE TABLE IF NOT EXISTS dentax_billing_events(id text PRIMARY KEY,processed timestamptz DEFAULT now());`;
export function access(row, now = Date.now()) {
  if (row.status === "active" || row.status === "trialing") return true;
  if (row.status === "past_due")
    return now < Date.parse(row.delinquent_since) + 7 * 86400000;
  return row.status === "trial" && now < Date.parse(row.trial_end);
}
export async function billing(db, u, op) {
  await db.query(
    "INSERT INTO dentax_subscriptions(practice) VALUES($1) ON CONFLICT DO NOTHING",
    [u.practice],
  );
  const row = (
    await db.query(
      "SELECT * FROM dentax_subscriptions WHERE practice=$1 FOR UPDATE",
      [u.practice],
    )
  ).rows[0];
  const configured = !!(
    process.env.STRIPE_SECRET_KEY &&
    process.env.STRIPE_PRICE_ID &&
    process.env.DENTAX_ORIGIN &&
    process.env.STRIPE_WEBHOOK_SECRET
  );
  if (!["checkout", "portal"].includes(op))
    return {
      status: row.status,
      trialEnd: row.trial_end,
      writable: access(row),
      configured,
      customer: !!row.customer,
    };
  if (u.role !== "Owner")
    throw Error("Only the practice owner can manage billing.");
  if (!configured) throw Error("Billing portal requires Stripe configuration.");
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY),
    base = new URL("/app", process.env.DENTAX_ORIGIN).href;
  if (
    op === "checkout" &&
    ["active", "trialing", "past_due"].includes(row.status)
  )
    throw Error("Manage the existing subscription in the billing portal.");
  if (!row.customer) {
    const c = await stripe.customers.create(
      { email: u.email, metadata: { practice: u.practice } },
      { idempotencyKey: "dentax-customer-" + u.practice },
    );
    row.customer = c.id;
    await db.query(
      "UPDATE dentax_subscriptions SET customer=$1 WHERE practice=$2",
      [c.id, u.practice],
    );
  }
  if (op === "portal" || (row.subscription && row.status !== "canceled"))
    return stripe.billingPortal.sessions.create({
      customer: row.customer,
      return_url: base,
    });
  const trialRemaining = Date.parse(row.trial_end) - Date.now();
  if (
    row.status === "trial" &&
    trialRemaining > 0 &&
    trialRemaining <= 48 * 3600000
  )
    throw Error("Your trial is still active. Checkout opens when it ends.");
  const sessions = await stripe.checkout.sessions.list({
    customer: row.customer,
    status: "open",
    limit: 10,
  });
  const open = sessions.data.find(
    (s) => s.mode === "subscription" && s.metadata?.practice === u.practice,
  );
  if (open) return open;
  return stripe.checkout.sessions.create({
    automatic_tax: { enabled: true },
    customer_update: { address: "auto" },
    customer: row.customer,
    mode: "subscription",
    line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
    metadata: { practice: u.practice },
    subscription_data: {
      metadata: { practice: u.practice },
      ...(Date.parse(row.trial_end) > Date.now() + 48 * 3600000
        ? { trial_end: Math.floor(Date.parse(row.trial_end) / 1000) }
        : {}),
    },
    success_url: base,
    cancel_url: base,
  });
}
