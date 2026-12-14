import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { signRequest, verifySignature } from "../lib/hmac";
import { drill, isoDay, setup, threeUsers, type T } from "../test.setup";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function events(t: T) {
  return await t.run((ctx) => ctx.db.query("automationEvents").collect());
}

describe("Convex -> n8n loan notifications", () => {
  async function requestLoan(t: T) {
    const { alice, bob } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    const loanId = await bob.as.mutation(api.loans.request, {
      toolId,
      startDate: isoDay(1),
      endDate: isoDay(2),
    });
    return { alice, bob, loanId };
  }

  test("sends a signed, minimal payload and records it as sent", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      async () => new Response("ok"),
    );
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    await requestLoan(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://n8n.test/webhook/lendloop-loan-event");
    const headers = init.headers as Record<string, string>;
    const body = init.body as string;
    // n8n can verify it with the shared secret.
    const check = await verifySignature({
      secret: "test-secret",
      purpose: "loan-event",
      body,
      timestamp: headers["X-LendLoop-Timestamp"],
      signature: headers["X-LendLoop-Signature"],
    });
    expect(check.ok).toBe(true);
    // Data minimisation: first names and ids only, no Clerk ids, no descriptions.
    const payload = JSON.parse(body);
    expect(payload.type).toBe("loan.requested");
    expect(payload.recipient).toMatchObject({ firstName: "Alice", role: "lender" });
    expect(payload.counterpart).toEqual({ firstName: "Bob" });
    expect(body).not.toMatch(/user_alice|user_bob|18V|@/);

    const [event] = await events(t);
    expect(event).toMatchObject({ kind: "notification", status: "sent" });
  });

  test("retries a failing n8n with backoff, then records the failure (never silent)", async () => {
    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    await requestLoan(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const all = await events(t);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ status: "failed" });
    expect(all[0].detail).toMatch(/503.*4 attempts/);
  });

  test("a rejected signature (401) is not retried and is recorded as failed", async () => {
    const fetchMock = vi.fn(async () => new Response("bad sig", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    await requestLoan(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await events(t))[0].detail).toMatch(/401/);
  });

  test("recovers if n8n comes back during the retries", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    await requestLoan(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const all = await events(t);
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("sent");
  });

  test("the loan shows its latest automation activity (bonus)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));
    const t = setup();
    const { bob, alice } = await requestLoan(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [incoming] = (await alice.as.query(api.loans.incoming, {}))!;
    expect(incoming.activity[0]).toMatchObject({ kind: "notification", status: "sent" });
    const [mine] = (await bob.as.query(api.loans.myRequests, {}))!;
    expect(mine.activity).toHaveLength(1);
  });
});

describe("n8n -> Convex HTTP endpoints", () => {
  async function overdueLoan(t: T) {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));
    const { alice, bob } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    // Put a loan directly into the "out and overdue" state.
    return await t.run(async (ctx) =>
      ctx.db.insert("loans", {
        toolId,
        borrowerId: bob.userId,
        lenderId: alice.userId,
        startDate: isoDay(-5),
        endDate: isoDay(-2),
        status: "active",
        createdAt: Date.now(),
      }),
    );
  }

  async function signedFetch(t: T, path: string, purpose: "overdue-loans" | "reminder-result", body = "") {
    const headers = await signRequest("test-secret", purpose, body);
    return t.fetch(path, {
      method: body ? "POST" : "GET",
      headers: { ...headers, "Content-Type": "application/json" },
      body: body || undefined,
    });
  }

  test("overdue-loans returns only what a reminder needs", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    const res = await signedFetch(t, "/n8n/overdue-loans", "overdue-loans");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.loans).toEqual([
      {
        loanId,
        toolName: "Cordless drill",
        endDate: isoDay(-2),
        daysOverdue: 2,
        borrower: { userId: expect.any(String), firstName: "Bob" },
      },
    ]);
  });

  test("an unsigned or wrongly signed request is rejected with 401", async () => {
    const t = setup();
    await overdueLoan(t);
    const unsigned = await t.fetch("/n8n/overdue-loans", { method: "GET" });
    expect(unsigned.status).toBe(401);
    const wrong = await t.fetch("/n8n/overdue-loans", {
      method: "GET",
      headers: await signRequest("not-the-secret", "overdue-loans", ""),
    });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: "invalid signature" });
  });

  test("a tampered write-back body is rejected", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    const body = JSON.stringify({ loanId, reminderDate: isoDay(0), status: "sent" });
    const headers = await signRequest("test-secret", "reminder-result", body);
    const res = await t.fetch("/n8n/reminder-result", {
      method: "POST",
      headers,
      body: body.replace("sent", "failed"),
    });
    expect(res.status).toBe(401);
    expect(await events(t)).toHaveLength(0);
  });

  test("the same reminder write-back twice creates one record", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    const body = JSON.stringify({ loanId, reminderDate: isoDay(0), status: "sent" });

    const first = await signedFetch(t, "/n8n/reminder-result", "reminder-result", body);
    expect(await first.json()).toEqual({ ok: true, duplicate: false });
    const second = await signedFetch(t, "/n8n/reminder-result", "reminder-result", body);
    expect(await second.json()).toEqual({ ok: true, duplicate: true });

    const reminders = (await events(t)).filter((e) => e.kind === "reminder");
    expect(reminders).toHaveLength(1);
  });

  test("after a reminder is recorded, a second run the same day gets no loans", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    const body = JSON.stringify({ loanId, reminderDate: isoDay(0), status: "sent" });
    await signedFetch(t, "/n8n/reminder-result", "reminder-result", body);
    const res = await signedFetch(t, "/n8n/overdue-loans", "overdue-loans");
    expect((await res.json()).loans).toEqual([]);
  });

  test("bad write-back input gets a 400, not a crash", async () => {
    const t = setup();
    await overdueLoan(t);
    const cases = [
      "not json",
      JSON.stringify({ loanId: "nope", reminderDate: isoDay(0), status: "sent" }),
      JSON.stringify({ loanId: "x", reminderDate: isoDay(0), status: "maybe" }),
    ];
    for (const body of cases) {
      const res = await signedFetch(t, "/n8n/reminder-result", "reminder-result", body);
      expect(res.status).toBe(400);
    }
    expect(await events(t)).toHaveLength(0);
  });

  test("reminder ids must be real loans (no writing events onto other tables)", async () => {
    const t = setup();
    const { alice } = await threeUsers(t);
    const toolId: Id<"tools"> = await alice.as.mutation(api.tools.create, drill);
    const body = JSON.stringify({ loanId: toolId, reminderDate: isoDay(0), status: "sent" });
    const res = await signedFetch(t, "/n8n/reminder-result", "reminder-result", body);
    expect(res.status).toBe(400);
  });
});
