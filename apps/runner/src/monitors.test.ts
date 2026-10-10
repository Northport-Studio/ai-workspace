import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import type { StepResult } from "@yard/shared/contract";
import type { BoxSpec } from "./box/driver.ts";
import { ProcessDriver } from "./box/process.ts";
import { scrub } from "./log.ts";
import { runMonitor } from "./monitors.ts";

const base = mkdtempSync(join(tmpdir(), "yard-monitors-"));
const home = join(base, "home");
const runDir = join(base, "run");
mkdirSync(home);
mkdirSync(runDir);
const spec: BoxSpec = { id: "ws-t", kind: "workspace", workspaceId: "ws_t", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir, gpu: false, env: {}, limits: {} };
const driver = new ProcessDriver(true);

const seen: string[] = [];
const target = Bun.serve({
	port: 0,
	fetch(req) {
		const url = new URL(req.url);
		seen.push(`${req.method} ${url.pathname} ${req.headers.get("x-key") ?? ""}`);
		if (url.pathname === "/ok") return Response.json({ ok: true, echo: req.headers.get("x-key") });
		return new Response("down", { status: 503 });
	},
});
afterAll(() => target.stop(true));

const step = (id: string, path: string) => ({
	id,
	name: id,
	method: "GET" as const,
	url: `{{env.HOST}}${path}`,
	headers: { "x-key": "{{env.KEY}}" },
	bodyType: "json" as const,
	body: null,
	bodyWrapped: false,
	sensitiveBody: false,
	assertions: [{ type: "status_code" as const, expected: 200 }],
	logs: [],
	timeoutMs: 5000,
	retries: 0,
	retryDelayMs: 0,
	runIf: null,
	alwaysRun: false,
	captures: [],
});

describe("monitor.run", () => {
	test("runs the flow through yard-check in the box, step by step, with secrets masked", async () => {
		const steps: StepResult[] = [];
		const secret = "key-0123456789";
		const result = await runMonitor(
			driver,
			spec,
			{ workspaceId: "ws_t", runId: "frn_1", steps: [step("a", "/ok"), step("b", "/down")], env: { HOST: `http://127.0.0.1:${target.port}`, KEY: secret }, secretNames: ["KEY"], allowPrivate: true, timeoutMs: 30_000 },
			(s) => {
				steps.push(s);
				// while the call runs, the secret is scrubbed from the runner's log lines
				expect(scrub(`x ${secret}`)).toBe("x [redacted]");
			},
		);
		expect(result.status).toBe("failed");
		expect(steps.map((s) => s.status)).toEqual(["passed", "failed"]);
		expect(seen).toContain(`GET /ok ${secret}`);
		expect(JSON.stringify(result)).not.toContain(secret);
		expect(scrub(`x ${secret}`)).toBe(`x ${secret}`);
	});

	test("on an official runner, metadata and private addresses are blocked before any request", async () => {
		const before = seen.length;
		const result = await runMonitor(
			driver,
			spec,
			{ workspaceId: "ws_t", runId: "frn_2", steps: [{ ...step("m", "/"), url: "http://169.254.169.254/" }, { ...step("p", "/"), url: "http://10.0.0.1/", alwaysRun: true }, { ...step("l", "/ok"), alwaysRun: true }], env: { HOST: `http://127.0.0.1:${target.port}`, KEY: "k" }, secretNames: [], allowPrivate: false, timeoutMs: 30_000 },
			() => {},
		);
		expect(result.steps.map((s) => s.error?.slice(0, 15))).toEqual(["Blocked request", "Blocked request", "Blocked request"]);
		expect(seen.length).toBe(before);
	});

	test("one step on its own, after the steps before it", async () => {
		const result = await runMonitor(
			driver,
			spec,
			{ workspaceId: "ws_t", runId: "frn_3", steps: [step("a", "/ok"), step("b", "/ok")], only: 1, withPrevious: true, env: { HOST: `http://127.0.0.1:${target.port}`, KEY: "k" }, secretNames: [], allowPrivate: true, timeoutMs: 30_000 },
			() => {},
		);
		expect(result.status).toBe("passed");
		expect(result.steps).toHaveLength(1);
		expect(result.steps[0]!.index).toBe(1);
	});
});

describe("a box built before yard-check", () => {
	test("gets the check inline from the runner's own copy", async () => {
		const old = new ProcessDriver(true, { toolsDir: join(base, "no-tools-here") });
		const result = await runMonitor(
			old,
			spec,
			{ workspaceId: "ws_t", runId: "frn_old", steps: [step("a", "/ok")], env: { HOST: `http://127.0.0.1:${target.port}`, KEY: "k" }, secretNames: [], allowPrivate: true, timeoutMs: 30_000 },
			() => {},
		);
		expect(result.status).toBe("passed");
	});
});
