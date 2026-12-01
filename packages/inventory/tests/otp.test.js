import test from "node:test";
import assert from "node:assert/strict";
import { otp, verifyOtp, newSecret } from "../src/otp.js";
test("RFC 6238 SHA-1 vector and current-code verification", () => {
  assert.equal(otp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1), "287082");
  const key = newSecret();
  assert.equal(verifyOtp(key, otp(key)), true);
  assert.equal(verifyOtp(key, "bad"), false);
});
