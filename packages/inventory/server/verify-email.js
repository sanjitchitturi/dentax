import { randomInt, createHmac, timingSafeEqual } from "node:crypto";
export const emailSchema =
  "CREATE TABLE IF NOT EXISTS dentax_email_challenges(email text PRIMARY KEY,proof text NOT NULL,expires timestamptz NOT NULL,attempts integer NOT NULL DEFAULT 0);";
const proof = (email, code) =>
  createHmac("sha256", process.env.EMAIL_PROOF_KEY)
    .update(email + "|" + code)
    .digest("hex");
export async function emailCode(db, email, deliver = fetch) {
  if (
    !process.env.EMAIL_PROOF_KEY ||
    !process.env.RESEND_API_KEY ||
    !process.env.ALERT_FROM
  )
    throw Error(
      "Email verification is awaiting sender configuration. You can explore the sample practice.",
    );
  const code = String(randomInt(100000, 1000000));
  const added = await db.query(
    "INSERT INTO dentax_email_challenges VALUES($1,$2,now()+interval '10 minutes',0) ON CONFLICT(email) DO UPDATE SET proof=EXCLUDED.proof,expires=EXCLUDED.expires,attempts=0 WHERE dentax_email_challenges.expires < now()+interval '9 minutes' RETURNING email",
    [email, proof(email, code)],
  );
  if (!added.rowCount) return;
  const response = await deliver("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.ALERT_FROM,
      to: [email],
      subject: "Verify your Dentax email",
      text:
        "Your verification code is " + code + ". It expires in ten minutes.",
    }),
  });
  if (!response.ok) throw Error("Verification email could not be sent.");
}
export async function verifyEmail(db, email, code) {
  if (!process.env.EMAIL_PROOF_KEY) return false;
  const row = (
    await db.query(
      "UPDATE dentax_email_challenges SET attempts=attempts+1 WHERE email=$1 AND expires>now() AND attempts<6 RETURNING proof",
      [email],
    )
  ).rows[0];
  if (
    !row ||
    !timingSafeEqual(
      Buffer.from(row.proof),
      Buffer.from(proof(email, String(code))),
    )
  )
    return false;
  await db.query("DELETE FROM dentax_email_challenges WHERE email=$1", [email]);
  return true;
}
