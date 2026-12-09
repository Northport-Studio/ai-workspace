/**
 * Which runner an agent sign-in runs on: the one asked for, else the runner of the workspace it was started from
 * (when the person may open it and it is online), else personal before org before official.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { workspace } from "../db/schema/index.ts";
import type { RunnerStreamHandle } from "../lib/link-registry.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let personalId: string;
let orgRunnerId: string;
let wsId: string;
let accountId: string;
const offline = new Set<string>();
const startedOn: string[] = [];

const stream = (runnerId: string): RunnerStreamHandle => ({ sid: "s", runnerId, write() {}, close() {}, onData() {}, onEnd() {} });

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	sam = await t.signUp("sam@elsewhere.dev", "Sam Ortiz");
	const orgId = await t.createOrg(alex, "Northport");
	personalId = await t.addRunner(orgId, { scope: "personal", orgId: null, ownerId: alex.id, name: "alex-laptop" });
	orgRunnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId: orgRunnerId });
	const links = t.deps.links;
	links.isOnline = (id: string) => !offline.has(id);
	links.openStream = (async (runnerId: string) => {
		startedOn.push(runnerId);
		return stream(runnerId);
	}) as never;
	accountId = (await body(await alex.post("/v1/agent-accounts", { provider: "claude" }))).id;
});
afterAll(() => t.close());

const start = async (who: TestUser, payload: Record<string, string>) => body<{ runner: { id: string } | null; runners: { id: string }[] }>(await who.post(`/v1/agent-accounts/${accountId}/login`, payload));

describe("agent sign-in runner", () => {
	test("without a workspace, a personal runner comes first", async () => {
		const state = await start(alex, {});
		expect(state.runner?.id).toBe(personalId);
		expect(state.runners.map((r) => r.id).sort()).toEqual([personalId, orgRunnerId].sort());
	});

	test("from a workspace, its runner is used", async () => {
		const state = await start(alex, { workspaceId: wsId });
		expect(state.runner?.id).toBe(orgRunnerId);
		expect(startedOn.at(-1)).toBe(orgRunnerId);
	});

	test("the workspace's runner offline: falls back to the usual order", async () => {
		offline.add(orgRunnerId);
		try {
			expect((await start(alex, { workspaceId: wsId })).runner?.id).toBe(personalId);
		} finally {
			offline.delete(orgRunnerId);
		}
	});

	test("the workspace's runner offline: another runner of its org beats a personal one and other orgs' runners", async () => {
		const orgId = (await t.deps.db.select({ orgId: workspace.orgId }).from(workspace))[0]!.orgId;
		const sibling = await t.addRunner(orgId, { name: "box-02" });
		const foreign = await t.addRunner(await t.createOrg(alex, "Overiit"), { name: "overiit-1" });
		offline.add(orgRunnerId);
		try {
			const state = await start(alex, { workspaceId: wsId });
			expect(state.runner?.id).toBe(sibling);
			expect(state.runner?.id).not.toBe(foreign);
		} finally {
			offline.delete(orgRunnerId);
			offline.add(sibling);
			offline.add(foreign);
		}
	});

	test("an explicit runner wins over the workspace", async () => {
		expect((await start(alex, { workspaceId: wsId, runnerId: personalId })).runner?.id).toBe(personalId);
	});

	test("a workspace the person cannot open is only ignored", async () => {
		const samAccount = (await body(await sam.post("/v1/agent-accounts", { provider: "claude" }))).id;
		const res = await sam.post(`/v1/agent-accounts/${samAccount}/login`, { workspaceId: wsId });
		// Sam has no runner of their own, and a workspace they cannot open lends them none.
		expect(res.status).toBe(409);
		expect((await body(res)).code).toBe("no_runner_online");
	});
});
