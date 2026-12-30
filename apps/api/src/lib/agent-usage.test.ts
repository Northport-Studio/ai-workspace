/**
 * Spend caps of agent accounts (DM28): a turn's cost counts against its account's month; at the cap the account falls
 * back to the next one bound to the project (by position) or pauses until the month turns. The turn that crosses the
 * cap is not cut short: the next turn is the one that picks again.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agentAccount, agentAccountWorkspace, agentUsage, agentUsageLimit, crewRule, workspaceAgent } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { enforceCap, monthSpend, monthStart, nextMonthStart, releaseAccount } from "./agent-usage.ts";

let t: TestApp;
let alex: TestUser;
let orgId: string;
let wsId: string;

const account = async (label: string, over: Partial<typeof agentAccount.$inferInsert> = {}) => {
	const [row] = await t.deps.db.insert(agentAccount).values({ userId: alex.id, provider: "claude", label, status: "active", ...over }).returning();
	await t.deps.secrets.put("user", alex.id, `agent:${row!.id}`, `bundle-of-${label}`);
	return row!;
};
const bind = (accountId: string, position: number) => t.deps.db.insert(agentAccountWorkspace).values({ accountId, workspaceId: wsId, userId: alex.id, provider: "claude", position });
/** What a finished turn leaves behind: its cost on the account it ran on. */
const spent = (accountId: string, usd: number, at = new Date()) =>
	t.deps.db.insert(agentUsage).values({ orgId, workspaceId: wsId, userId: alex.id, provider: "claude", accountKind: "signin", accountId, costUsd: usd, durationMs: 1000, ok: "ok", at });
const pick = () => t.deps.agents.resolve(alex.id, {}, { workspaceId: wsId, containerId: null });

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@caps.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Caps");
	wsId = await t.addWorkspace(orgId, alex);
	const [a] = await t.deps.db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "claude", name: "Claude Code", model: "sonnet", position: 0 }).returning();
	await t.deps.db.insert(crewRule).values({ workspaceId: wsId, name: "Writing code", agentIds: [a!.id], isDefault: true, position: 0 });
}, 60_000);
afterAll(() => t.close());
beforeEach(async () => {
	await t.deps.db.delete(agentUsageLimit);
	await t.deps.db.delete(agentUsage);
	await t.deps.db.delete(agentAccount);
});

describe("caps", () => {
	test("month spend counts this month only, in cents", async () => {
		const a = await account("Work");
		await spent(a.id, 1.25);
		await spent(a.id, 0.5);
		await spent(a.id, 9, new Date(monthStart().getTime() - 1000));
		expect((await monthSpend(t.deps.db, [a.id])).get(a.id)).toBe(175);
	});

	test("cap reached mid-run: that turn finishes, the next falls back to the next account by position", async () => {
		const work = await account("Work", { monthlyCapCents: 100, capAction: "fallback" });
		const spare = await account("Spare");
		await bind(work.id, 0);
		await bind(spare.id, 1);
		// The first turn runs on Work, under its cap.
		expect(await pick()).toMatchObject({ accountId: work.id, noOneLeft: null });
		// It cost more than the cap: recorded when it ended, then the cap is enforced (falling back holds nothing).
		await spent(work.id, 1.5);
		expect(await enforceCap(t.deps.db, work.id)).toBe("fallback");
		expect(await t.deps.db.select().from(agentUsageLimit)).toEqual([]);
		// The next turn picks again: the same agent, on Spare.
		expect(await pick()).toMatchObject({ accountId: spare.id, noOneLeft: null });
	});

	test("at the cap with pause, its turns wait for the month to turn", async () => {
		const work = await account("Work", { monthlyCapCents: 100, capAction: "pause" });
		await account("Spare");
		await bind(work.id, 0);
		await spent(work.id, 1);
		expect(await enforceCap(t.deps.db, work.id)).toBe("paused");
		const [hold] = await t.deps.db.select().from(agentUsageLimit).where(eq(agentUsageLimit.key, work.id));
		expect(hold!.resetsAt!.getTime()).toBe(nextMonthStart().getTime());
		expect(await pick()).toMatchObject({ accountId: work.id, noOneLeft: "wait" });
		// Raising the cap lets it go again at once.
		await t.deps.db.update(agentAccount).set({ monthlyCapCents: 500 }).where(eq(agentAccount.id, work.id));
		expect(await enforceCap(t.deps.db, work.id)).toBeNull();
		expect(await t.deps.db.select().from(agentUsageLimit)).toEqual([]);
	});

	test("every account over its cap with fallback: refused, saying so", async () => {
		const work = await account("Work", { monthlyCapCents: 0, capAction: "fallback" });
		await bind(work.id, 0);
		await expect(pick()).rejects.toMatchObject({ code: "agent_over_cap" });
	});

	test("removing an account drops its holds, so what waited for it runs with the default", async () => {
		const work = await account("Work", { monthlyCapCents: 0 });
		await enforceCap(t.deps.db, work.id);
		expect(await t.deps.db.select().from(agentUsageLimit)).toHaveLength(1);
		await releaseAccount(t.deps.db, work.id);
		expect(await t.deps.db.select().from(agentUsageLimit)).toEqual([]);
	});

	test("PUT cap sets it, and the usage view shows spend and percent", async () => {
		const work = await account("Work");
		await bind(work.id, 0);
		await spent(work.id, 0.4);
		const res = await alex.put(`/v1/agent-accounts/${work.id}/cap`, { monthlyCapCents: 200, capAction: "fallback" });
		expect(res.status).toBe(200);
		const view = (await (await alex.get(`/v1/workspaces/${wsId}/agent-usage`)).json()) as { accounts: { accountId: string | null; monthSpentCents: number; projectSpentCents: number; capPercent: number | null; overCap: boolean; capAction: string | null }[] };
		expect(view.accounts.find((a) => a.accountId === work.id)).toMatchObject({ monthSpentCents: 40, projectSpentCents: 40, capPercent: 20, overCap: false, capAction: "fallback" });
		// Someone else's account: no such thing.
		const other = await t.signUp("other@caps.dev");
		expect((await other.put(`/v1/agent-accounts/${work.id}/cap`, { monthlyCapCents: 1 })).status).toBe(404);
	});
});
