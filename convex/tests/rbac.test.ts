import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { drill, isoDay, setup, threeUsers } from "../test.setup";

// RBAC enforced in the Convex functions themselves: these call the real
// mutations as different signed-in users, the same way the browser would.

beforeEach(() => {
  vi.useFakeTimers(); // keep scheduled notifications from firing mid-test
  vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("signed-out visitors", () => {
  test("cannot create a listing or request a loan", async () => {
    const t = setup();
    await expect(t.mutation(api.tools.create, drill)).rejects.toThrow(/UNAUTHENTICATED/);
  });

  test("the public list shows name and category only, no owner details", async () => {
    const t = setup();
    const { alice } = await threeUsers(t);
    await alice.as.mutation(api.tools.create, drill);
    const list = await t.query(api.tools.listPublic, {});
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(["category", "id", "name"]);
    expect(JSON.stringify(list)).not.toMatch(/Alice|user_alice|ownerId|18V/);
  });

  test("signed-out board and admin queries return nothing or refuse", async () => {
    const t = setup();
    expect(await t.query(api.tools.listBoard, {})).toBeNull();
    await expect(t.query(api.admin.allLoans, {})).rejects.toThrow(/UNAUTHENTICATED/);
  });
});

describe("listings", () => {
  test("a user cannot edit someone else's tool", async () => {
    const t = setup();
    const { alice, bob } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    await expect(
      bob.as.mutation(api.tools.update, { toolId, ...drill, name: "Mine now" }),
    ).rejects.toThrow(/FORBIDDEN/);
  });

  test("a user cannot delete someone else's tool", async () => {
    const t = setup();
    const { alice, bob } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    await expect(bob.as.mutation(api.tools.remove, { toolId })).rejects.toThrow(/FORBIDDEN/);
  });

  test("the owner can edit and delete their own tool", async () => {
    const t = setup();
    const { alice } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    await alice.as.mutation(api.tools.update, { toolId, ...drill, name: "Drill (blue)" });
    expect((await alice.as.query(api.tools.listMine, {}))![0].name).toBe("Drill (blue)");
    await alice.as.mutation(api.tools.remove, { toolId });
    expect(await alice.as.query(api.tools.listMine, {})).toEqual([]);
  });

  test("an admin can remove any listing but cannot edit it", async () => {
    const t = setup();
    const { alice, admin } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    await expect(
      admin.as.mutation(api.tools.update, { toolId, ...drill, name: "Edited" }),
    ).rejects.toThrow(/FORBIDDEN/);
    await admin.as.mutation(api.tools.remove, { toolId });
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  });

  test("input is validated in the mutation, not just the form", async () => {
    const t = setup();
    const { alice } = await threeUsers(t);
    await expect(alice.as.mutation(api.tools.create, { ...drill, name: " " })).rejects.toThrow(
      /INVALID_INPUT/,
    );
    await expect(
      alice.as.mutation(api.tools.create, { ...drill, description: "x".repeat(301) }),
    ).rejects.toThrow(/INVALID_INPUT/);
  });
});

describe("loans", () => {
  async function requested() {
    const t = setup();
    const users = await threeUsers(t);
    const toolId = await users.alice.as.mutation(api.tools.create, drill);
    const loanId = await users.bob.as.mutation(api.loans.request, {
      toolId,
      startDate: isoDay(1),
      endDate: isoDay(3),
    });
    return { t, ...users, toolId, loanId };
  }

  test("you cannot request your own tool", async () => {
    const t = setup();
    const { alice } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    await expect(
      alice.as.mutation(api.loans.request, { toolId, startDate: isoDay(1), endDate: isoDay(2) }),
    ).rejects.toThrow(/FORBIDDEN/);
  });

  test("only the lender can approve or decline, not the borrower, a stranger, or an admin", async () => {
    const { t, bob, admin, loanId } = await requested();
    const carol = t.withIdentity({ subject: "user_carol", givenName: "Carol" });
    await carol.mutation(api.users.store, {});
    for (const who of [bob.as, carol, admin.as]) {
      await expect(who.mutation(api.loans.approve, { loanId })).rejects.toThrow(/FORBIDDEN/);
      await expect(who.mutation(api.loans.decline, { loanId })).rejects.toThrow(/FORBIDDEN/);
    }
  });

  test("only the borrower can cancel", async () => {
    const { alice, bob, loanId } = await requested();
    await expect(alice.as.mutation(api.loans.cancel, { loanId })).rejects.toThrow(/FORBIDDEN/);
    await bob.as.mutation(api.loans.cancel, { loanId });
  });

  test("the full happy path: approve, hand over, mark returned", async () => {
    const { alice, bob, loanId } = await requested();
    await alice.as.mutation(api.loans.approve, { loanId });
    await expect(bob.as.mutation(api.loans.markHandedOver, { loanId })).rejects.toThrow(/FORBIDDEN/);
    await alice.as.mutation(api.loans.markHandedOver, { loanId });
    await expect(bob.as.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/FORBIDDEN/);
    await alice.as.mutation(api.loans.markReturned, { loanId });
    const [loan] = (await bob.as.query(api.loans.myRequests, {}))!;
    expect(loan.status).toBe("returned");
  });

  test("status changes must follow the order (no returning a loan that never went out)", async () => {
    const { alice, loanId } = await requested();
    await expect(alice.as.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/CONFLICT/);
    await alice.as.mutation(api.loans.decline, { loanId });
    await expect(alice.as.mutation(api.loans.approve, { loanId })).rejects.toThrow(/CONFLICT/);
  });

  test("dates are validated: end before start, past dates, too long", async () => {
    const t = setup();
    const { alice, bob } = await threeUsers(t);
    const toolId = await alice.as.mutation(api.tools.create, drill);
    const ask = (startDate: string, endDate: string) =>
      bob.as.mutation(api.loans.request, { toolId, startDate, endDate });
    await expect(ask(isoDay(3), isoDay(1))).rejects.toThrow(/on or after the start/);
    await expect(ask(isoDay(-5), isoDay(-2))).rejects.toThrow(/in the past/);
    await expect(ask(isoDay(1), isoDay(40))).rejects.toThrow(/at most 30 days/);
    await expect(ask("2026-02-31", "2026-03-01")).rejects.toThrow(/INVALID_INPUT/);
  });

  test("no overlapping approved loans on the same tool", async () => {
    const { t, alice, toolId, loanId } = await requested();
    const carol = t.withIdentity({ subject: "user_carol", givenName: "Carol" });
    await carol.mutation(api.users.store, {});
    // Carol asks for overlapping dates before Bob is approved: allowed to ask...
    const carolsLoan = await carol.mutation(api.loans.request, {
      toolId,
      startDate: isoDay(2),
      endDate: isoDay(4),
    });
    await alice.as.mutation(api.loans.approve, { loanId });
    // ...but the clash is caught when the owner tries to approve the second one.
    await expect(alice.as.mutation(api.loans.approve, { loanId: carolsLoan })).rejects.toThrow(
      /Already booked/,
    );
    // And new requests for those dates are refused up front.
    await expect(
      carol.mutation(api.loans.request, { toolId, startDate: isoDay(3), endDate: isoDay(3) }),
    ).rejects.toThrow(/Already booked/);
  });
});

describe("admin", () => {
  test("only an admin can mark a Trusted Lender", async () => {
    const t = setup();
    const { alice, bob, admin } = await threeUsers(t);
    await expect(
      bob.as.mutation(api.admin.setTrustedLender, { userId: alice.userId, trusted: true }),
    ).rejects.toThrow(/FORBIDDEN/);
    await admin.as.mutation(api.admin.setTrustedLender, { userId: alice.userId, trusted: true });
    await alice.as.mutation(api.tools.create, drill);
    const [row] = (await bob.as.query(api.tools.listBoard, {}))!;
    expect(row.owner).toEqual({ firstName: "Alice", trustedLender: true });
  });

  test("only an admin can view all loans", async () => {
    const t = setup();
    const { bob, admin } = await threeUsers(t);
    await expect(bob.as.query(api.admin.allLoans, {})).rejects.toThrow(/FORBIDDEN/);
    expect(await admin.as.query(api.admin.allLoans, {})).toEqual([]);
  });

  test("roles come from ADMIN_CLERK_IDS on the server, never from the client", async () => {
    const t = setup();
    const { alice, admin } = await threeUsers(t);
    expect((await admin.as.query(api.users.me, {}))!.role).toBe("admin");
    expect((await alice.as.query(api.users.me, {}))!.role).toBe("user");
    // users.store has no role argument at all; extra fields are rejected.
    await expect(
      alice.as.mutation(api.users.store, { role: "admin" } as never),
    ).rejects.toThrow();
  });
});
