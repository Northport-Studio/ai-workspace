/**
 * O19–O22, O26: machines and billing. A machine code works once and for 15 minutes, its redeeming is rate-limited and
 * makes the right kind of machine; another org's machine is 404; the storage mode and keep list are stored per org;
 * a low disk warns once; with no billing provider, buying answers 404 and backup 402; run minutes count a run once.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { isLowSpace } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import { machine, machineCode, machineOrg, notification, runMinuteUsage } from "../db/schema/index.ts";
import { keyRefusal } from "../lib/api-keys.ts";
import { meterRun, minutesOf, periodOf } from "../lib/billing/metering.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { modeOf, roleOf, storagePolicy } from "./machines.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrg: string;
let boxId: string;
let foreignBox: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@machines.dev");
	orgId = await t.createOrg(owner, "Machines");
	member = await t.addMember(owner, orgId, "member@machines.dev");
	outsider = await t.signUp("outsider@machines.dev");
	otherOrg = await t.createOrg(outsider, "Elsewhere");
	boxId = await t.addRunner(orgId, { name: "studio-box" });
	foreignBox = await t.addRunner(otherOrg, { name: "their-box" });
}, 60_000);
afterAll(() => t.close());

const redeem = (code: string, name: string, ip = "10.0.0.1") => t.request("/v1/machine-codes/redeem", { method: "POST", json: { code, name }, ip, cookie: undefined });

describe("machine codes", () => {
	test("a code works once, and an admin's makes an org machine", async () => {
		const made = (await (await owner.post(`/v1/orgs/${orgId}/machine-codes`, { name: "render-01" })).json()) as { code: string; command: string; expiresAt: string };
		expect(made.command).toContain(`yard machines add render-01 --code ${made.code}`);
		expect(new Date(made.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(15 * 60_000);
		// Only the hash is kept.
		const rows = await t.deps.db.select().from(machineCode).where(eq(machineCode.orgId, orgId));
		expect(rows.some((r) => r.codeHash === made.code)).toBe(false);

		const first = await redeem(made.code, "render-01");
		expect(first.status).toBe(200);
		const got = (await first.json()) as { runnerId: string; setupToken: string };
		expect(got.setupToken).toStartWith("yrs_");
		const [row] = await t.deps.db.select().from(machine).where(eq(machine.id, got.runnerId));
		expect(row).toMatchObject({ scope: "org", orgId, name: "render-01" });

		const again = await redeem(made.code, "render-02");
		expect(again.status).toBe(404);
		expect(((await again.json()) as { code: string }).code).toBe("code_invalid");
	});

	test("a member's code makes a personal machine of theirs", async () => {
		const made = (await (await member.post(`/v1/orgs/${orgId}/machine-codes`, {})).json()) as { code: string };
		const got = (await (await redeem(made.code, "laptop", "10.0.0.2")).json()) as { runnerId: string };
		const [row] = await t.deps.db.select().from(machine).where(eq(machine.id, got.runnerId));
		expect(row).toMatchObject({ scope: "personal", ownerId: member.id, orgId: null });
	});

	test("an expired code is refused like an unknown one", async () => {
		const made = (await (await owner.post(`/v1/orgs/${orgId}/machine-codes`, {})).json()) as { code: string };
		await t.deps.db.update(machineCode).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(machineCode.orgId, orgId));
		const res = await redeem(made.code, "late-box", "10.0.0.3");
		expect(res.status).toBe(404);
	});

	test("redeeming is rate-limited per address", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) statuses.push((await redeem(`ymc_guess_${i}_aaaaaaaa`, "guess", "10.9.9.9")).status);
		expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true);
		expect(statuses.at(-1)).toBe(429);
	});

	test("an API key cannot make a code or buy anything; only a person's key sets a project secret", () => {
		const user = { ownerKind: "user", scopes: ["read", "write", "admin"] } as never;
		const orgKey = { ownerKind: "org", scopes: ["read", "write", "admin"] } as never;
		for (const [method, path] of [["POST", `/v1/orgs/${orgId}/machine-codes`], ["POST", `/v1/orgs/${orgId}/billing/checkout`], ["POST", `/v1/orgs/${orgId}/billing/portal`], ["PUT", `/v1/orgs/${orgId}/backup`]] as const) {
			expect(keyRefusal(user, true, method, path)?.code).toBe("key_not_allowed");
		}
		expect(keyRefusal(user, true, "PUT", "/v1/projects/wsp_x/secrets/API_KEY")).toBeNull();
		expect(keyRefusal(orgKey, true, "PUT", "/v1/projects/wsp_x/secrets/API_KEY")?.code).toBe("key_not_allowed");
	});
});

describe("storage", () => {
	test("modes map to a role and back", () => {
		for (const mode of ["full", "newest", "on_demand", "runner_only"] as const) expect(modeOf(roleOf(mode))).toBe(mode);
		expect(modeOf(undefined)).toBe("full");
	});

	test("the list has the org's machines, not another org's", async () => {
		const list = (await (await owner.get(`/v1/orgs/${orgId}/machines`)).json()) as { machines: { id: string; mode: string; canManage: boolean }[]; policy: { warnGb: number }; backup: { available: boolean } };
		expect(list.machines.map((m) => m.id)).toContain(boxId);
		expect(list.machines.map((m) => m.id)).not.toContain(foreignBox);
		expect(list.policy.warnGb).toBe(50);
		expect(list.backup.available).toBe(false);
		expect((await outsider.get(`/v1/orgs/${orgId}/machines`)).status).toBe(404);
	});

	test("another org's machine is 404; a member may not change an org machine", async () => {
		expect((await owner.patch(`/v1/runners/${foreignBox}/storage`, { org: orgId, mode: "newest" })).status).toBe(404);
		expect((await member.patch(`/v1/runners/${boxId}/storage`, { org: orgId, mode: "newest" })).status).toBe(403);
		const ok = await owner.patch(`/v1/runners/${boxId}/storage`, { org: orgId, mode: "newest" });
		expect(ok.status).toBe(200);
		const [mo] = await t.deps.db.select().from(machineOrg).where(and(eq(machineOrg.machineId, boxId), eq(machineOrg.orgId, orgId)));
		expect(mo).toMatchObject({ role: "primary", copyMode: "newest" });
	});

	test("the keep list takes only the org's projects", async () => {
		const ws = await t.addWorkspace(orgId, owner, { slug: "keepme", name: "Keep me" });
		const theirs = await t.addWorkspace(otherOrg, outsider, { slug: "theirs", name: "Theirs" });
		expect((await owner.put(`/v1/runners/${boxId}/keep`, { org: orgId, projectIds: [theirs] })).status).toBe(404);
		const list = (await (await owner.put(`/v1/runners/${boxId}/keep`, { org: orgId, projectIds: [ws] })).json()) as { machines: { id: string; keepProjectIds: string[] }[] };
		expect(list.machines.find((m) => m.id === boxId)?.keepProjectIds).toEqual([ws]);
	});

	test("the policy is admins' to change", async () => {
		expect((await member.patch(`/v1/orgs/${orgId}/machine-policy`, { warnGb: 20 })).status).toBe(403);
		const res = await owner.patch(`/v1/orgs/${orgId}/machine-policy`, { warnGb: 20, fillPolicy: "stop_and_warn", onDemandKeepDays: 7 });
		expect(await res.json()).toEqual({ fillPolicy: "stop_and_warn", warnGb: 20, onDemandKeepDays: 7, cellular: false });
		expect((await owner.patch(`/v1/orgs/${orgId}/machine-policy`, { warnGb: 30 })).status).toBe(400);
	});
});

describe("warn threshold", () => {
	const GB = 1024 ** 3;
	test("low below the threshold, not at or above it, nothing when unknown", () => {
		expect(isLowSpace(19 * GB, 20)).toBe(true);
		expect(isLowSpace(20 * GB, 20)).toBe(false);
		expect(isLowSpace(60 * GB, 50)).toBe(false);
		expect(isLowSpace(null, 50)).toBe(false);
	});

	test("newest keeps the free space above the threshold as its budget", () => {
		expect(storagePolicy("newest", { kept: false, freeBytes: 30 * GB, warnGb: 20, keepDays: 14, openedAt: null }).budgetBytes).toBe(10 * GB);
		expect(storagePolicy("newest", { kept: false, freeBytes: 5 * GB, warnGb: 20, keepDays: 14, openedAt: null }).budgetBytes).toBe(0);
		expect(storagePolicy("on_demand", { kept: true, freeBytes: 5 * GB, warnGb: 20, keepDays: 14, openedAt: null }).mode).toBe("full");
	});

	test("a low disk warns admins once, and settles when space is back", async () => {
		// The registry's handlers, called as a runner's `runner.disk` frame would be.
		const handlers = (t.deps.links as unknown as { eventHandlers: Map<string, ((id: string, p: unknown) => Promise<void>)[]> }).eventHandlers.get("runner.disk") ?? [];
		const send = async (freeBytes: number) => {
			for (const h of handlers) await h(boxId, { totalBytes: 500 * GB, freeBytes, at: new Date().toISOString() });
		};
		const warnings = async () => (await t.deps.db.select().from(notification).where(and(eq(notification.userId, owner.id), eq(notification.subject, `low_space:${boxId}`)))).filter((n) => !n.settledAt);
		await send(5 * GB);
		await send(4 * GB);
		expect(await warnings()).toHaveLength(1);
		const [row] = await t.deps.db.select().from(machine).where(eq(machine.id, boxId));
		expect(row?.diskFreeBytes).toBe(4 * GB);
		await send(200 * GB);
		expect(await warnings()).toHaveLength(0);
	});
});

describe("billing with no provider", () => {
	test("pricing is public; the org's billing is admins'", async () => {
		const pricing = await t.request("/v1/pricing");
		expect(pricing.status).toBe(200);
		expect(((await pricing.json()) as { plans: unknown[] }).plans.length).toBeGreaterThan(1);
		expect((await member.get(`/v1/orgs/${orgId}/billing`)).status).toBe(403);
		const billing = (await (await owner.get(`/v1/orgs/${orgId}/billing`)).json()) as { configured: boolean; plan: string; provider: string };
		expect(billing).toMatchObject({ configured: false, plan: "beta", provider: "none" });
	});

	test("buying is 404 and backup is 402 billing_disabled", async () => {
		expect((await owner.post(`/v1/orgs/${orgId}/billing/checkout`, { plan: "studio", interval: "month" })).status).toBe(404);
		expect((await owner.post(`/v1/orgs/${orgId}/billing/portal`)).status).toBe(404);
		expect((await t.request("/v1/billing/webhook", { method: "POST", json: {} })).status).toBe(404);
		const on = await owner.put(`/v1/orgs/${orgId}/backup`, { on: true });
		expect(on.status).toBe(402);
		expect(((await on.json()) as { code: string }).code).toBe("billing_disabled");
		expect((await owner.put(`/v1/orgs/${orgId}/backup`, { on: false })).status).toBe(200);
	});

	test("a run's minutes count once", async () => {
		const startedAt = new Date("2026-12-01T10:00:00Z");
		const endedAt = new Date("2026-12-01T10:02:30Z");
		expect(minutesOf(startedAt, endedAt)).toBe(3);
		expect(await meterRun(t.deps.db, { runId: "rrn_authz_once", orgId, startedAt, endedAt, onBox: true })).toBe(true);
		expect(await meterRun(t.deps.db, { runId: "rrn_authz_once", orgId, startedAt, endedAt, onBox: true })).toBe(false);
		const [usage] = await t.deps.db.select().from(runMinuteUsage).where(and(eq(runMinuteUsage.orgId, orgId), eq(runMinuteUsage.period, periodOf(startedAt))));
		expect(usage).toMatchObject({ minutes: 3, boxMinutes: 3 });
		const history = (await (await owner.get(`/v1/orgs/${orgId}/usage/run-minutes`)).json()) as { periods: { period: string; minutes: number }[] };
		expect(history.periods.find((p) => p.period === periodOf(startedAt))?.minutes).toBe(3);
	});
});
