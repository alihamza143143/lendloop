import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { drill, isoDay, setup, threeUsers } from "../test.setup";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.LENDLOOP_DEV_TOOLS;
});

async function loanOut() {
  const t = setup();
  const { alice, bob } = await threeUsers(t);
  const toolId = await alice.as.mutation(api.tools.create, drill);
  const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: isoDay(1), endDate: isoDay(2) });
  await alice.as.mutation(api.loans.approve, { loanId });
  await alice.as.mutation(api.loans.markHandedOver, { loanId });
  return { t, bob };
}

test("the backdate helper refuses unless dev tools are switched on", async () => {
  const { t } = await loanOut();
  await expect(
    t.mutation(internal.dev.backdateLoan, { toolName: drill.name, daysOverdue: 2 }),
  ).rejects.toThrow(/Dev tools are off/);
});

test("with dev tools on, it makes an active loan overdue", async () => {
  const { t, bob } = await loanOut();
  process.env.LENDLOOP_DEV_TOOLS = "true";
  await t.mutation(internal.dev.backdateLoan, { toolName: drill.name, daysOverdue: 2 });
  const [loan] = (await bob.as.query(api.loans.myRequests, {}))!;
  expect(loan.overdue).toBe(true);
  expect(loan.endDate).toBe(isoDay(-2));
});

test("resetData refuses unless dev tools are on, then clears tools and loans but keeps users", async () => {
  const { t, bob } = await loanOut();
  await expect(t.mutation(internal.dev.resetData, {})).rejects.toThrow(/Dev tools are off/);
  process.env.LENDLOOP_DEV_TOOLS = "true";
  await t.mutation(internal.dev.resetData, {});
  expect(await bob.as.query(api.loans.myRequests, {})).toEqual([]);
  expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  expect((await bob.as.query(api.users.me, {}))!.firstName).toBe("Bob");
});
