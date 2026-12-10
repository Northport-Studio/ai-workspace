/**
 * `yard flow|cron|env` in a box: an agent writes a flow, runs it, reads why a step failed, fixes it and runs it again,
 * in one turn, through the runner's link and its box session; a viewer can read but not run.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BoxSpec } from "./box/driver.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let hannah: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
let box: BoxSpec;
const releases: (() => void)[] = [];

const target = Bun.serve({
	port: 0,
	fetch(req) {
		const url = new URL(req.url);
		if (url.pathname === "/health") return Response.json({ status: "ok", version: 3 });
		return new Response("missing", { status: 404 });
	},
});

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Checks", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
	box = runner.test.runner.boxes.spec(runner.test.runner.account(wsId), null);
	releases.push(runner.test.runner.boxCli.hold(box));
	mkdirSync(join(box.runDir, "cli"), { recursive: true });
}, 60_000);

afterAll(async () => {
	for (const release of releases) release();
	target.stop(true);
	await stack?.stop();
});

const yard = async (who: Person, argv: string[]) => {
	const session = stack.api.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: null, kind: "turn", ref: "evc_test", ttlMs: 60_000 });
	const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], {
		env: { ...process.env, YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir },
		cwd: box.home,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, out, err };
};

describe("yard flow, env and cron in a box", () => {
	test("an agent writes a flow, runs it, reads the failing step, fixes it and runs it again", async () => {
		expect((await yard(alex, ["env", "set", "staging", "HOST", `http://127.0.0.1:${target.port}`, "--create"])).code).toBe(0);
		const file = join(box.home, "flow.json");
		writeFileSync(file, JSON.stringify({ name: "Health", environmentId: "staging", steps: [{ id: "s1", name: "Health", method: "GET", url: "{{env.HOST}}/healthz", assertions: [{ type: "status_code", expected: 200 }] }] }));
		const created = await yard(alex, ["flow", "create", file, "--json"]);
		expect(created.code).toBe(0);
		const id = JSON.parse(created.out).data.flow.id as string;

		const failed = await yard(alex, ["flow", "run", id]);
		expect(failed.code).toBe(1);
		expect(failed.out).toContain("FAILED");
		expect(failed.out).toContain(`/healthz → 404`);
		expect(failed.out).toContain("assertion status_code: expected 200, got 404");

		writeFileSync(file, JSON.stringify({ steps: [{ id: "s1", name: "Health", method: "GET", url: "{{env.HOST}}/health", assertions: [{ type: "status_code", expected: 200 }, { type: "field_equals", path: "status", expected: "ok" }] }] }));
		expect((await yard(alex, ["flow", "update", id, file])).code).toBe(0);
		const passed = await yard(alex, ["flow", "run", id]);
		expect(passed.code).toBe(0);
		expect(passed.out).toContain("PASSED");

		const shown = await yard(alex, ["flow", "show", id]);
		expect(shown.out).toContain("Last run");
		const runs = await alex.json<{ runs: { triggeredBy: string }[] }>(`/v1/monitors/flows/${id}/runs`);
		expect(runs.runs.map((r) => r.triggeredBy)).toEqual(["agent", "agent"]);
	}, 60_000);

	test("a secret is set by name and never printed", async () => {
		expect((await yard(alex, ["env", "set", "staging", "TOKEN", "s3cret-token-1", "--secret"])).code).toBe(0);
		const listed = await yard(alex, ["env", "list"]);
		expect(listed.out).toContain("TOKEN = •••••• (secret)");
		expect(listed.out).not.toContain("s3cret-token-1");
	});

	test("a cron monitor is created with its ping URL", async () => {
		const file = join(box.home, "cron.json");
		writeFileSync(file, JSON.stringify({ name: "Nightly backup", schedule: "0 3 * * *" }));
		const created = await yard(alex, ["cron", "create", file]);
		expect(created.code).toBe(0);
		expect(created.out).toMatch(/\/v1\/ping\/\S{16,}/);
		expect((await yard(alex, ["cron", "list"])).out).toContain("Nightly backup");
	});

	test("a viewer reads flows but cannot run or change them", async () => {
		const listed = await yard(hannah, ["flow", "list", "--json"]);
		const flows = JSON.parse(listed.out).data.flows as { id: string; webhookToken: string | null }[];
		expect(flows[0]!.webhookToken).toBeNull();
		const run = await yard(hannah, ["flow", "run", flows[0]!.id]);
		expect(run.code).toBe(1);
		expect(run.err).toContain("only read this workspace");
	});
});
