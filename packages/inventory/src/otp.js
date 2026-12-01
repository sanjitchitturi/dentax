import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const newSecret = () =>
  [...randomBytes(32)].map((b) => alphabet[b & 31]).join("");
export function otp(secret, step = Math.floor(Date.now() / 30000)) {
  const bits = [...secret]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", key).update(counter).digest(),
    offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
export function verifyOtp(secret, code) {
  if (!/^\d{6}$/.test(code || "")) return false;
  const step = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some((d) =>
    timingSafeEqual(Buffer.from(code), Buffer.from(otp(secret, step + d))),
  );
}
