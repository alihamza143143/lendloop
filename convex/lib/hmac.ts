// HMAC-SHA256 signing for every request between Convex and n8n, both ways.
//
// Signed string:  `${timestamp}.${purpose}.${rawBody}`
//   timestamp  unix seconds, also sent in X-LendLoop-Timestamp. Lets the
//              receiver reject old (replayed) requests.
//   purpose    a fixed label per endpoint ("loan-event", "overdue-loans",
//              "reminder-result"), so a signature captured for one endpoint
//              can't be replayed against another.
//   rawBody    the exact bytes sent ("" for GET). We sign the raw text, never
//              a re-serialised object, because JSON key order or spacing can
//              change between systems.
//
// Uses Web Crypto (crypto.subtle), which Convex's default runtime provides, so
// no "use node" is needed. The n8n side does the same thing with Node's crypto.

export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const MAX_SKEW_SECONDS = 300;

export type Purpose = "loan-event" | "overdue-loans" | "reminder-result";

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function computeSignature(
  secret: string,
  timestamp: string,
  purpose: Purpose,
  body: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${purpose}.${body}`),
  );
  return `sha256=${toHex(mac)}`;
}

/** Headers to attach to an outgoing signed request. */
export async function signRequest(
  secret: string,
  purpose: Purpose,
  body: string,
  nowMs: number = Date.now(),
): Promise<Record<string, string>> {
  const timestamp = String(Math.floor(nowMs / 1000));
  return {
    [TIMESTAMP_HEADER]: timestamp,
    [SIGNATURE_HEADER]: await computeSignature(secret, timestamp, purpose, body),
  };
}

/** Compares in time that doesn't depend on where the strings first differ. */
export function timingSafeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  // Still walk the full length on a length mismatch, then fail.
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "stale" | "mismatch" };

export async function verifySignature(opts: {
  secret: string;
  purpose: Purpose;
  body: string;
  timestamp: string | null;
  signature: string | null;
  nowMs?: number;
}): Promise<VerifyResult> {
  const { secret, purpose, body, timestamp, signature } = opts;
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) {
    return { ok: false, reason: "missing" };
  }
  const nowSeconds = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - Number(timestamp)) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "stale" };
  }
  const expected = await computeSignature(secret, timestamp, purpose, body);
  return timingSafeEqual(expected, signature)
    ? { ok: true }
    : { ok: false, reason: "mismatch" };
}
