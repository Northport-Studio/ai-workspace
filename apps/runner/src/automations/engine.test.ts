/** A55: the engine runs a `.flow` bundle's steps in the box (process driver here), each step type, secrets masked. */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { AutomationEngine } from "./engine.ts";
import { readFlows } from "./loader.ts";

const base = tempDir("yard-automations-");
const home = join(base, "home");
const runDir = join(base, "run");
mkdirSync(join(home, ".yard/automations/release.flow/scripts"), { recursive: true });
mkdirSync(runDir);
writeFileSync(join(home, ".yard/layout.json"), '{"v":2}\n');
forgetLayoutVersion(home);
const spec: BoxSpec = { id: "ws-a", kind: "workspace", workspaceId: "ws_a", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir, gpu: false, env: {}, limits: {} };
const driver = new ProcessDriver(true);

const target = Bun.serve({ port: 0, fetch: (req) => (new URL(req.url).pathname === "/ok" ? Response.json({ ok: true }) : new Response("down", { status: 503 })) });
afterAll(() => target.stop(true));

const TOKEN = "s3cret-token-value";
const flow = (steps: string) => `schema: yard/flow@1
name: release
title: Release
triggers: [{ type: manual }]
steps:
${steps}`;
writeFileSync(join(home, ".yard/automations/release.flow/scripts/build.sh"), 'echo "building $1 for $WHO with $NPM_TOKEN"\necho \'{"version":"1.4.2"}\'\n');
const write = (yaml: string) => writeFileSync(join(home, ".yard/automations/release.flow/flow.yaml"), yaml);

const engine = new AutomationEngine({
	driver,
	box: async () => ({ home, spec }),
	open: async () => ({ NPM_TOKEN: TOKEN }),
});
const run = (runId: string, extra: Record<string, unknown> = {}) =>
	engine.run({ workspaceId: "ws_a", runId, slug: "release", inputs: { who: "Ana" }, trigger: { type: "manual" }, env: { WHO: "Ana", HOST: `http://127.0.0.1:${target.port}` }, sealedEnv: { NPM_TOKEN: {} as never }, test: false, allowPrivate: true, timeoutMs: 60_000, ...extra });

describe("automations.run", () => {
	test("script steps run scripts/ in the box with only their secrets; output feeds later steps; secrets masked", async () => {
		write(
			flow(`  - { id: build, name: Build, type: script, run: build.sh, secrets: [NPM_TOKEN] }
  - { id: echo, name: Echo, type: script, run: 'echo "v={{steps.build.version}} token=$NPM_TOKEN."' }
  - { id: tell, name: Tell, type: notify, message: "Released {{steps.build.version}} for {{inputs.who}}", to: ["#releases"] }`),
		);
		const out = await run("run_1");
		expect(out.source).toBe("bundle");
		expect(out.status).toBe("passed");
		expect(out.outcomes[0]!.output).toMatchObject({ exitCode: 0, version: "1.4.2" });
		expect(out.outcomes[0]!.log.join("")).toContain("for Ana with ••••");
		// The echo step names no secret: it does not get it.
		expect(out.outcomes[1]!.log.join("")).toContain("v=1.4.2 token=.");
		expect(out.notifications).toEqual([{ stepId: "tell", message: "Released 1.4.2 for Ana", to: ["#releases"] }]);
		expect(JSON.stringify(out)).not.toContain(TOKEN);
		const record = readFileSync(join(home, ".yard/automations/release.flow/.meta/runs/run_1.json"), "utf8");
		expect(record).not.toContain(TOKEN);
		expect(JSON.parse(readFileSync(join(home, ".yard/automations/release.flow/.meta/state.json"), "utf8")).lastRun).toMatchObject({ runId: "run_1", status: "passed" });
	});

	test("a health check: http steps in the box, then a health block; down when one fails", async () => {
		const http = (id: string, path: string) =>
			`  - { id: ${id}, name: ${id}, type: http, request: { method: GET, url: "{{env.HOST}}${path}", assertions: [{ type: status_code, expected: 200 }] } }`;
		write(flow(`${http("home", "/ok")}\n  - { id: health, name: Health, type: health, alwaysRun: true }`).replace("name: release\n", "name: release\nkind: healthcheck\n"));
		const up = await run("run_2");
		expect([up.status, up.health]).toEqual(["passed", "up"]);
		expect(up.outcomes[0]!.output.statusCode).toBe(200);
		write(flow(`${http("home", "/ok")}\n${http("api", "/down")}\n  - { id: health, name: Health, type: health, alwaysRun: true }`));
		const down = await run("run_3");
		expect([down.status, down.health]).toEqual(["failed", "down"]);
	});

	test("an approval waits; resumeFrom goes on after it; a test run's notify posts only to the tester", async () => {
		write(flow(`  - { id: ok, name: Approve, type: approval }\n  - { id: tell, name: Tell, type: notify, message: done, to: ["#ops"] }`));
		const first = await run("run_4");
		expect(first.status).toBe("waiting");
		expect(first.outcomes).toHaveLength(1);
		const second = await run("run_5", { resumeFrom: first.outcomes, test: true });
		expect(second.status).toBe("passed");
		expect(second.notifications).toEqual([{ stepId: "tell", message: "done", to: [] }]);
		expect(existsSync(join(home, ".yard/automations/release.flow/.meta/runs/run_5.json"))).toBe(true);
	});

	test("Stop kills the running script and skips the rest", async () => {
		write(flow(`  - { id: slow, name: Slow, type: script, run: "sleep 20" }\n  - { id: after, name: After, type: script, run: "echo after" }`));
		const pending = run("run_6");
		await Bun.sleep(300);
		expect(engine.stop("run_6")).toBe(true);
		const out = await pending;
		expect(out.status).toBe("stopped");
		expect(out.outcomes[1]).toMatchObject({ status: "skipped", skipReason: "stopped" });
	});

	test("the saved flow runs, not what an agent wrote over flow.yaml since", async () => {
		write(flow(`  - { id: disk, name: Written since, type: script, run: "true" }`));
		const saved = { schema: "yard/flow@1", name: "release", title: "Release", steps: [{ id: "saved", name: "Saved", type: "script", run: "true" }] };
		const out = await run("run_9", { flow: saved });
		expect([out.source, ...out.outcomes.map((o) => o.id)]).toEqual(["bundle", "saved"]);
	});

	test("a bundle that does not validate is refused; without flow.yaml the index's copy runs", async () => {
		write("schema: yard/flow@1\nname: release\ntitle: x\nsteps: []\n");
		await expect(run("run_7")).rejects.toThrow(/steps/);
		expect(readFlows(home).flows[0]!.problems.length).toBeGreaterThan(0);
		writeFileSync(join(home, ".yard/automations/release.flow/flow.yaml"), "");
		const fromIndex = await engine.run({ workspaceId: "ws_a", runId: "run_8", slug: "nightly", flow: { schema: "yard/flow@1", name: "nightly", title: "Nightly", steps: [{ id: "a", name: "A", type: "script", run: "echo hi" }] }, inputs: {}, trigger: {}, env: {}, test: false, allowPrivate: false, timeoutMs: 10_000 });
		expect([fromIndex.source, fromIndex.status]).toEqual(["index", "passed"]);
	});
});
