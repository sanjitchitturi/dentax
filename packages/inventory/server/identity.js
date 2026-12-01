import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey() {
  const encoded = process.env.DENTAX_MFA_KEY || "";
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded)
    throw Error(
      "The practice authenticator service needs a configured encryption key.",
    );
  return key;
}

export function sealSecret(secret) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce);
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    nonce.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function openSecret(value) {
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !data)
    throw Error("The practice authenticator records require migration.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function publicEnrolment() {
  return (
    process.env.DENTAX_PUBLIC_ENROLMENT !== "false" &&
    [
      "STRIPE_SECRET_KEY",
      "STRIPE_PRICE_ID",
      "STRIPE_WEBHOOK_SECRET",
      "ALERT_FROM",
      "RESEND_API_KEY",
      "EMAIL_PROOF_KEY",
      "DENTAX_ORIGIN",
      "DENTAX_MFA_KEY",
    ].every((k) => !!process.env[k])
  );
}
