import { createHash, randomBytes } from "node:crypto";
export const inviteSchema =
  "CREATE TABLE IF NOT EXISTS dentax_invites(token text PRIMARY KEY,practice text NOT NULL REFERENCES dentax_v2_practices(id),email text NOT NULL,role text NOT NULL,expires timestamptz NOT NULL,UNIQUE(practice,email));";
const digest = (v) => createHash("sha256").update(v).digest("hex");
export async function invite(db, user, email, role, deliver = fetch) {
  if (
    user.role !== "Owner" ||
    !["Owner", "Practice manager", "Dentist", "Dental nurse"].includes(role)
  )
    throw Error("Owner access and a valid staff role are required.");
  email = String(email || "")
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
    throw Error("Enter a valid staff email.");
  if (
    !process.env.RESEND_API_KEY ||
    !process.env.ALERT_FROM ||
    !process.env.DENTAX_ORIGIN
  )
    throw Error("Staff invitations require a verified practice email sender.");
  const token = randomBytes(32).toString("hex");
  await db.query(
    "INSERT INTO dentax_invites VALUES($1,$2,$3,$4,now()+interval '48 hours') ON CONFLICT(practice,email) DO UPDATE SET token=EXCLUDED.token,role=EXCLUDED.role,expires=EXCLUDED.expires",
    [digest(token), user.practice, email, role],
  );
  const address = new URL("/signup", process.env.DENTAX_ORIGIN);
  address.hash = "invite=" + token;
  const r = await deliver("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.ALERT_FROM,
      to: [email],
      subject: "Join your practice on Dentax",
      text:
        "Accept your " + role + " invitation within 48 hours: " + address.href,
    }),
  });
  if (!r.ok) throw Error("Invitation could not be delivered.");
}
export async function claim(db, token, email) {
  const result = await db.query(
    "DELETE FROM dentax_invites WHERE token=$1 AND email=$2 AND expires>now() RETURNING practice,role",
    [digest(String(token)), email],
  );
  if (!result.rowCount)
    throw Error("Invitation expired or email does not match.");
  return result.rows[0];
}
