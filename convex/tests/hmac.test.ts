import { describe, expect, test } from "vitest";
import {
  computeSignature,
  signRequest,
  timingSafeEqual,
  verifySignature,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
} from "../lib/hmac";

const secret = "test-secret";
const body = JSON.stringify({ loanId: "abc", reminderDate: "2026-12-14", status: "sent" });
const now = Date.UTC(2026, 11, 14, 9, 0, 0);

async function signed(purpose: "reminder-result" | "overdue-loans" = "reminder-result") {
  const headers = await signRequest(secret, purpose, body, now);
  return { timestamp: headers[TIMESTAMP_HEADER], signature: headers[SIGNATURE_HEADER] };
}

describe("HMAC signing", () => {
  test("a correctly signed request verifies", async () => {
    const { timestamp, signature } = await signed();
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    const result = await verifySignature({ secret, purpose: "reminder-result", body, timestamp, signature, nowMs: now });
    expect(result).toEqual({ ok: true });
  });

  test("matches a known HMAC-SHA256 value (same as n8n's Node crypto)", async () => {
    // Node: crypto.createHmac("sha256","key").update("1.loan-event.{}").digest("hex")
    const sig = await computeSignature("key", "1", "loan-event", "{}");
    expect(sig).toBe("sha256=cb0100fbbb9c268a42ed14730d53247a2380cf5c9935a7e42177bb21e2827f8a");
  });

  test("a tampered body is rejected", async () => {
    const { timestamp, signature } = await signed();
    const tampered = body.replace("sent", "failed");
    const result = await verifySignature({ secret, purpose: "reminder-result", body: tampered, timestamp, signature, nowMs: now });
    expect(result).toEqual({ ok: false, reason: "mismatch" });
  });

  test("a tampered signature is rejected", async () => {
    const { timestamp, signature } = await signed();
    const flipped = signature.slice(0, -1) + (signature.endsWith("0") ? "1" : "0");
    const result = await verifySignature({ secret, purpose: "reminder-result", body, timestamp, signature: flipped, nowMs: now });
    expect(result).toEqual({ ok: false, reason: "mismatch" });
  });

  test("the wrong secret is rejected", async () => {
    const { timestamp, signature } = await signed();
    const result = await verifySignature({ secret: "other", purpose: "reminder-result", body, timestamp, signature, nowMs: now });
    expect(result.ok).toBe(false);
  });

  test("a signature for one endpoint can't be replayed on another", async () => {
    const { timestamp, signature } = await signed("overdue-loans");
    const result = await verifySignature({ secret, purpose: "reminder-result", body, timestamp, signature, nowMs: now });
    expect(result).toEqual({ ok: false, reason: "mismatch" });
  });

  test("a stale timestamp (older than 5 minutes) is rejected", async () => {
    const { timestamp, signature } = await signed();
    const sixMinutesLater = now + 6 * 60 * 1000;
    const result = await verifySignature({ secret, purpose: "reminder-result", body, timestamp, signature, nowMs: sixMinutesLater });
    expect(result).toEqual({ ok: false, reason: "stale" });
  });

  test("a timestamp from the future beyond the window is rejected", async () => {
    const { timestamp, signature } = await signed();
    const result = await verifySignature({ secret, purpose: "reminder-result", body, timestamp, signature, nowMs: now - 6 * 60 * 1000 });
    expect(result).toEqual({ ok: false, reason: "stale" });
  });

  test("missing headers are rejected", async () => {
    const result = await verifySignature({ secret, purpose: "reminder-result", body, timestamp: null, signature: null, nowMs: now });
    expect(result).toEqual({ ok: false, reason: "missing" });
  });

  test("timingSafeEqual compares whole strings, including length", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });
});
