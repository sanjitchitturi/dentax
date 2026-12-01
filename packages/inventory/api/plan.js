import { publicEnrolment } from "../server/identity.js";
import Stripe from "stripe";
export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  res.setHeader("Cache-Control", "public, s-maxage=300");
  if (!publicEnrolment()) return res.json({ available: false });
  try {
    const price = await new Stripe(
      process.env.STRIPE_SECRET_KEY,
    ).prices.retrieve(process.env.STRIPE_PRICE_ID);
    if (
      !price.active ||
      price.recurring?.interval !== "month" ||
      price.recurring.interval_count !== 1 ||
      price.currency !== "gbp" ||
      price.unit_amount == null
    )
      return res.json({ available: false });
    res.json({
      available: true,
      amount: price.unit_amount,
      currency: "GBP",
      interval: price.recurring.interval,
      count: price.recurring.interval_count,
      tax: price.tax_behavior,
    });
  } catch {
    res.status(503).json({ available: false });
  }
}
