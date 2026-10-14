/**
 * Which runner an agent sign-in runs on: the one asked for, else the runner of the workspace it was started from
 * (when the person may open it and it is online), else personal before org before official.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { runner, workspace } from "../db/schema/index.ts";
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
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [personal] = await t.deps.db.insert(runner).values({ scope: "personal", ownerId: alex.id, name: "alex-laptop", tokenHash: "h-laptop", version: "0.19.0" }).returning();
	const [shared] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.19.0" }).returning();
	personalId = personal!.id;
	orgRunnerId = shared!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: orgRunnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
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
		const otherOrgId = ((await (await alex.post("/v1/orgs", { name: "Overiit" })).json()) as { id: string }).id;
		const [sibling] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-02", tokenHash: "h-box-02", version: "0.19.0" }).returning();
		const [foreign] = await t.deps.db.insert(runner).values({ scope: "org", orgId: otherOrgId, name: "overiit-1", tokenHash: "h-overiit", version: "0.19.0" }).returning();
		offline.add(orgRunnerId);
		try {
			const state = await start(alex, { workspaceId: wsId });
			expect(state.runner?.id).toBe(sibling!.id);
			expect(state.runner?.id).not.toBe(foreign!.id);
		} finally {
			offline.delete(orgRunnerId);
			offline.add(sibling!.id);
			offline.add(foreign!.id);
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
