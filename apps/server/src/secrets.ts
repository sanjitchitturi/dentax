import { compareSync, hashSync } from "bcryptjs";

const PASSPHRASE_ROUNDS = 10;
const PIN_ROUNDS = 8;

/** Compared when the practice or chip does not exist, so the response time stays similar. */
export const DUMMY_PASSPHRASE_HASH = hashSync(
  "dentax-passphrase-placeholder",
  PASSPHRASE_ROUNDS,
);
export const DUMMY_PIN_HASH = hashSync("000000", PIN_ROUNDS);

export function hashPassphrase(passphrase: string): string {
  return hashSync(passphrase, PASSPHRASE_ROUNDS);
}

export function hashPin(pin: string): string {
  return hashSync(pin, PIN_ROUNDS);
}

export function verifySecret(secret: string, hash: string): boolean {
  try {
    return compareSync(secret, hash);
  } catch {
    return false;
  }
}
