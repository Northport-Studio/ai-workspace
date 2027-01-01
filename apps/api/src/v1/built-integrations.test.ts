/**
 * Integrations built by agents (A64), against a stand-in runner: creating one sends the agent its prompt in a chat of
 * the project; when the turn ends the API reads `.yard/integrations/<name>/integration.yaml` (`fs.read`), records a
 * version and runs the tests in the box (`actions.step`), once more when they fail so a flaky run is told from a
 * failing one. A manifest that does not parse fails the build. Someone from another organization sees nothing.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BuiltIntegration, BuiltIntegrationDetail, BuiltIntegrationList, BuiltIntegrationVersions } from "@yard/shared/contract";
import { parseBunTest, testsOutcome } from "../lib/integrations/built.ts";
import { fakeRunner, until, type FakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let orgId: string;
let wsId: string;
let prompts: string[];
let ends: FakeRunner["ends"];
const steps: { run: string; runId: string }[] = [];
/** What `fs.read` answers, by integration name. */
const manifests = new Map<string, string>();
/** What each `actions.step` answers, in order; when empty, everything passes. */
const stepLogs: { exitCode: number; log: string }[] = [];

const manifest = (name: string) => `schema: yard/integration@1\nname: ${name}\ntitle: Shop orders\nversion: 1\nentry: script.ts\nsecrets: [SHOP_TOKEN]\n`;

const detail = async (id: string) => json<BuiltIntegrationDetail>(await alex.get(`/v1/built-integrations/${id}`));
const settled = (id: string) => until(async () => {
	const d = await detail(id);
	return d.buildState !== "building" && d.tests.state !== "writing";
}, "the build and tests to finish");
const endTurn = async (n: number) => {
	await until(() => ends.length > n, "a turn to start");
	ends[n]!();
};

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
	({ prompts, ends } = fakeRunner(t, runnerId, (method, params: Record<string, unknown>) => {
		if (method === "fs.read") {
			const name = String(params.path).split("/")[2]!;
			const content = manifests.get(name);
			if (content === undefined) throw new Error("no such file");
			return { content, encoding: "utf8", truncated: false, size: content.length };
		}
		if (method === "actions.step") {
			steps.push({ run: String(params.run), runId: String(params.runId) });
			return { ...(stepLogs.shift() ?? { exitCode: 0, log: "tests/orders.test.ts:\n(pass) lists orders\n\n 3 pass\n 0 fail\n" }), durationMs: 10 };
		}
		return { ok: true };
	}));
});
afterAll(() => t.close());

describe("reading bun test", () => {
	test("counts and outcomes", () => {
		expect(parseBunTest(" 5 pass\n 1 fail\n")).toEqual({ passed: 5, failed: 1 });
		expect(parseBunTest("no tests here")).toBeNull();
		expect(testsOutcome({ passed: 3, failed: 0 }, null).testsState).toBe("passing");
		expect(testsOutcome({ passed: 5, failed: 1 }, { passed: 6, failed: 0 }).testsState).toBe("flaky");
		expect(testsOutcome({ passed: 1, failed: 5 }, { passed: 1, failed: 5 }).testsState).toBe("failing");
	});
});

describe("built integrations", () => {
	let id: string;

	test("creating one asks an agent in the project, then records version 1 with passing tests", async () => {
		manifests.set("shop-orders", manifest("shop-orders"));
		const res = await alex.post(`/v1/orgs/${orgId}/built-integrations`, { project: wsId, name: "shop-orders", title: "Shop orders", prompt: "Read today's orders from the shop's API." });
		expect(res.status).toBe(200);
		const made = await json<BuiltIntegration>(res);
		id = made.id;
		expect(made.buildState).toBe("building");
		expect(made.path).toBe(".yard/integrations/shop-orders");
		await until(() => prompts.length > 0, "the prompt to reach the agent");
		expect(prompts[0]).toContain("Read today's orders");
		expect(prompts[0]).toContain(".yard/integrations/shop-orders");
		await endTurn(0);
		await settled(id);
		const d = await detail(id);
		expect(d.version).toBe(1);
		expect(d.buildState).toBe("idle");
		expect(d.tests).toMatchObject({ state: "passing", total: 3, passed: 3 });
		expect(d.secrets).toEqual(["SHOP_TOKEN"]);
		expect(steps.at(-1)!.run).toContain("bun test tests");
		const list = await json<BuiltIntegrationList>(await alex.get(`/v1/orgs/${orgId}/built-integrations`));
		expect(list.integrations.map((i) => i.name)).toEqual(["shop-orders"]);
		const versions = await json<BuiltIntegrationVersions>(await alex.get(`/v1/built-integrations/${id}/versions`));
		expect(versions.versions.map((v) => [v.number, v.testsPassed])).toEqual([[1, 3]]);
	});

	test("the same name twice is a conflict", async () => {
		const res = await alex.post(`/v1/orgs/${orgId}/built-integrations`, { project: wsId, name: "shop-orders", title: "Again", prompt: "Again." });
		expect(res.status).toBe(409);
	});

	test("a test that fails once and passes on the retry is flaky", async () => {
		stepLogs.push({ exitCode: 1, log: " 5 pass\n 1 fail\n" }, { exitCode: 0, log: " 6 pass\n 0 fail\n" });
		const before = steps.length;
		const res = await alex.post(`/v1/built-integrations/${id}/test`);
		expect(res.status).toBe(200);
		const d = await json<BuiltIntegration>(res);
		expect(d.tests).toMatchObject({ state: "flaky", total: 6, passed: 6, flaky: 1 });
		expect(steps.length - before).toBe(2);
	});

	test("asking for a change builds version 2", async () => {
		const res = await alex.post(`/v1/built-integrations/${id}/build`, { prompt: "Also read refunds." });
		expect(res.status).toBe(200);
		await until(() => prompts.length > 1, "the change to reach the agent");
		expect(prompts[1]).toContain("Also read refunds.");
		expect((await alex.post(`/v1/built-integrations/${id}/build`, {})).status).toBe(409);
		await endTurn(1);
		await settled(id);
		expect((await detail(id)).version).toBe(2);
	});

	test("a manifest that does not parse fails the build", async () => {
		manifests.set("broken", "schema: yard/integration@1\nname: broken\n");
		const made = await json<BuiltIntegration>(await alex.post(`/v1/orgs/${orgId}/built-integrations`, { project: wsId, name: "broken", title: "Broken", prompt: "Try." }));
		await endTurn(2);
		await until(async () => (await detail(made.id)).buildState === "failed", "the build to fail");
		const d = await detail(made.id);
		expect(d.version).toBe(0);
		expect(d.buildError).toContain("integration.yaml");
		expect((await alex.post(`/v1/built-integrations/${made.id}/test`)).status).toBe(409);
	});

	test("someone from another organization gets 404", async () => {
		const sam = await t.signUp("sam@elsewhere.dev", "Sam");
		await t.createOrg(sam, "Elsewhere");
		expect((await sam.get(`/v1/built-integrations/${id}`)).status).toBe(404);
		expect((await sam.post(`/v1/built-integrations/${id}/test`)).status).toBe(404);
		expect((await sam.get(`/v1/orgs/${orgId}/built-integrations`)).status).toBe(404);
	});
});
