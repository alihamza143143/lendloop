import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { todayUtc } from "./lib/dates";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifySignature,
  type Purpose,
} from "./lib/hmac";

// The only public entry points for n8n. Both require a valid HMAC signature
// over the raw body (see lib/hmac.ts). Anything else gets a 401 with a generic
// message; the reason is logged on our side only.

const MAX_BODY_BYTES = 10_000;

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Reads the raw body and checks the signature. Returns the body or a Response to send back. */
async function readSigned(
  request: Request,
  purpose: Purpose,
): Promise<{ body: string } | { response: Response }> {
  const secret = process.env.LENDLOOP_HMAC_SECRET;
  if (!secret) {
    console.error("http: LENDLOOP_HMAC_SECRET is not set");
    return { response: json(500, { error: "not configured" }) };
  }
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) {
    return { response: json(413, { error: "body too large" }) };
  }
  const result = await verifySignature({
    secret,
    purpose,
    body,
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
  });
  if (!result.ok) {
    console.warn(`http: rejected ${purpose} request (${result.reason})`);
    return { response: json(401, { error: "invalid signature" }) };
  }
  return { body };
}

const http = httpRouter();

/** n8n's daily workflow asks: which loans are overdue and not reminded today? */
http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSigned(request, "overdue-loans");
    if ("response" in signed) return signed.response;
    const today = todayUtc();
    const loans = await ctx.runQuery(internal.reminders.overdueLoans, { today });
    return json(200, { date: today, loans });
  }),
});

/** n8n reports the result of one reminder. Idempotent on loanId + reminderDate. */
http.route({
  path: "/n8n/reminder-result",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSigned(request, "reminder-result");
    if ("response" in signed) return signed.response;

    let input: Record<string, unknown>;
    try {
      input = JSON.parse(signed.body);
    } catch {
      return json(400, { error: "body must be JSON" });
    }
    const { loanId, reminderDate, status, detail } = input ?? {};
    if (
      typeof loanId !== "string" ||
      typeof reminderDate !== "string" ||
      (status !== "sent" && status !== "failed") ||
      (detail !== undefined && typeof detail !== "string")
    ) {
      return json(400, { error: "expected loanId, reminderDate, status (sent|failed)" });
    }

    const result = await ctx.runMutation(internal.reminders.recordReminder, {
      loanId,
      reminderDate,
      status,
      detail: detail?.slice(0, 120),
    });
    return result.ok ? json(200, result) : json(400, { error: result.error });
  }),
});

export default http;
