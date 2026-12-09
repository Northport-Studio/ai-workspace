import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ModFix, ModRunEntry, ModSetupDto } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import { diffRows, fixAction, parseSteps, pipelinesOf, runLogLines, runResult, stepBadge, tabOf } from "./mod-page.ts";
import type * as PageModule from "./mod-page.svelte.ts";
import type * as SetupModule from "../mod-setup.svelte.ts";

/*
 * The mod page: its tabs from `?tab=`, the pipelines read from a mod's files, a draft's change as red and green lines,
 * a run's result and log, where a suggested fix goes, the runs with the newest failed one picked and read (Report
 * broken, inline), and setup's "2 of 4". The API is faked: each call is kept, and answered from `answers` by its path.
 */

interface Call {
	method: string;
	path: string;
	body?: unknown;
}
const calls: Call[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let ModPageState: typeof PageModule.ModPageState;
let ModSetupState: typeof SetupModule.ModSetupState;
beforeAll(async () => {
	({ ModPageState } = await import("./mod-page.svelte.ts"));
	({ ModSetupState } = await import("../mod-setup.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	answers = {};
});

const flush = () => new Promise((r) => setTimeout(r, 0));

function run(id: string, status: ModRunEntry["status"], over: Partial<ModRunEntry> = {}): ModRunEntry {
	return { id, name: "Fetch tasks", status, trigger: null, by: "usr_1", byName: "Priya", createdAt: "2026-12-07T11:04:00Z", ms: 400, tokens: 0, error: null, steps: [], ...over };
}

describe("the mod page's pure parts", () => {
	test("?tab= names a tab, anything else is Overview", () => {
		expect(tabOf("runs")).toBe("runs");
		expect(tabOf("manifest")).toBe("manifest");
		expect(tabOf("nope")).toBe("overview");
		expect(tabOf(null)).toBe("overview");
	});

	test("steps are read from block and flow YAML, and from JSON, each with its badge", () => {
		const steps = parseSteps(`steps:\n  - type: http\n    id: fetch\n    method: GET\n    url: https://api.stripe.com/v1/charges\n  - { type: kv, op: get, key: "stripe:charges" }\n  - type: ai\n    prompt: What changed?\n`);
		expect(steps.map((s) => [s.type, s.detail])).toEqual([
			["http", "GET https://api.stripe.com/v1/charges"],
			["kv", "get stripe:charges"],
			["ai", '"What changed?"'],
		]);
		expect(steps.map((s) => stepBadge(s.type))).toEqual(["HTTP", "Cache", "AI"]);
		expect(parseSteps('{"steps":[{"type":"script","id":"a","code":"x"}]}').map((s) => s.type)).toEqual(["script"]);
		expect(parseSteps(undefined)).toEqual([]);
	});

	test("every action and system is a pipeline with what starts it; a missing steps file says so", () => {
		const pipelines = pipelinesOf({
			manifest: { actions: { move: { label: "Move it", steps: "move.yaml", on: ["project.ready"], write: true, for: "jira.issue" } }, systems: { poll: { steps: "poll.yaml", on: ["every 5 min"] } } },
			files: { "move.yaml": "- type: http\n  method: POST\n  url: /transitions\n" },
		});
		expect(pipelines.map((p) => [p.key, p.kind, p.unreadable])).toEqual([
			["poll", "system", true],
			["move", "action", false],
		]);
		expect(pipelines[1]!.triggers).toEqual(["on project.ready", "menu of jira.issue", "⌘K · Move it", "agent tool"]);
		expect(pipelines[1]!.write).toBe(true);
		expect(pipelines[0]!.triggers).toEqual(["every 5 min", "Sync now"]);
	});

	test("a draft's change is red and green lines with a little around them; a new file is all green", () => {
		const { rows, added, removed } = diffRows({ before: "a\nb\nc\nd\ne\nf\ng\n", after: "a\nb\nc\nD\ne\nf\ng\n" }, 1);
		expect(rows.map((r) => r.op)).toEqual(["skip", "keep", "del", "add", "keep", "skip"]);
		expect([added, removed]).toEqual([1, 1]);
		const fresh = diffRows({ before: null, after: "x\ny\n" });
		expect(fresh.rows.map((r) => [r.op, r.line])).toEqual([
			["add", 1],
			["add", 2],
		]);
	});

	test("a run's result is the service's code when it failed, else how long it took; its log says each step", () => {
		expect(runResult(run("r", "failed", { error: "HTTP 401 Unauthorized" }))).toBe("401");
		expect(runResult(run("r", "failed", { error: "title is required" }))).toBe("failed");
		expect(runResult(run("r", "done", { ms: 1400 }))).toBe("1.4 s");
		expect(runResult(run("r", "done", { ms: 400 }))).toBe("400 ms");
		expect(runResult(run("r", "waiting"))).toBe("waiting");
		const log = runLogLines(run("r", "failed", { error: "401", steps: [{ type: "http", id: "fetch", ms: 120, ok: false, note: null }] }));
		expect(log).toHaveLength(2);
		expect(log[0]).toContain("fetch");
		expect(log[1]).toContain("stopped");
	});

	test("each suggested fix gets its button: a key opens its setup step, a step bug drafts a change", () => {
		const fix = (kind: ModFix["kind"], setupStep: number | null = null): ModFix => ({ kind, label: kind, secret: null, setupStep });
		expect(fixAction(fix("secret", 2))).toEqual({ label: "Set the key", go: { tab: "setup", step: 2 } });
		expect(fixAction(fix("webhook")).go).toEqual({ tab: "webhooks" });
		expect(fixAction(fix("draft")).go).toEqual({ edit: true });
		expect(fixAction(fix("retry")).go).toEqual({ again: true });
		expect(fixAction(fix("wait")).go).toBeNull();
	});
});

describe("the mod page's system", () => {
	const RUNS = "GET /v1/workspaces/{ws}/mods/{mod}/runs";
	const REPORT = "POST /v1/workspaces/{ws}/mods/{mod}/report";

	test("the newest failed run is picked and Yard reads it; a run that worked is shown without a report", async () => {
		answers[RUNS] = { runs: [run("r3", "done"), run("r2", "failed", { error: "401" }), run("r1", "failed")], failedToday: 2 };
		answers[REPORT] = { reportId: "rep_1", diagnosis: { cause: "expired_key", title: "Priya's token stopped working", detail: "", fixes: [] }, context: "", prompt: "" };
		const model = new ModPageState("ws_1", "jira");
		await model.loadRuns();
		expect(model.selectedRun).toBe("r2");
		expect(model.run?.id).toBe("r2");
		await flush();
		expect(calls.find((c) => c.path === "/v1/workspaces/{ws}/mods/{mod}/report")?.body).toEqual({ run: "r2" });
		expect(model.report?.report?.diagnosis.title).toBe("Priya's token stopped working");

		model.selectRun("r3");
		expect(model.report).toBeNull();
		expect(model.run?.status).toBe("done");
	});

	test("no runs answer as none, and nothing is picked", async () => {
		const model = new ModPageState("ws_1", "jira");
		await model.loadRuns();
		expect(model.runs).toEqual({ runs: [], failedToday: 0 });
		expect(model.selectedRun).toBeNull();
	});

	test("Clear cache asks for one owner's values and shows what is left", async () => {
		answers["DELETE /v1/workspaces/{ws}/mods/{mod}/kv"] = { entries: [], bytes: 0 };
		const model = new ModPageState("ws_1", "jira", "ctr_1");
		await model.clearKv("project");
		expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/v1/workspaces/{ws}/mods/{mod}/kv" });
		expect(model.kv).toEqual({ entries: [], bytes: 0 });
	});
});

describe("setup's progress", () => {
	test("keys set, webhooks made and tests passed count; text and links do not", () => {
		const setup = new ModSetupState("ws_1", "jira");
		setup.setup = {
			steps: [
				{ type: "text", text: "Hi" },
				{ type: "secret", name: "JIRA_TOKEN" },
				{ type: "webhook", system: "jira" },
				{ type: "test", action: "jira.me" },
			],
			secrets: [{ name: "JIRA_TOKEN", scope: "person", forOrg: false, forMe: true, ready: true, setupStep: 2 }],
			networks: [],
			rateLimitedUntil: null,
			problems: [],
			oauth: [],
		} satisfies ModSetupDto;
		expect(setup.stepDone(0)).toBeNull();
		expect(setup.stepDone(1)).toBe(true);
		expect(setup.stepDone(2)).toBe(false);
		expect(setup.progress).toEqual({ done: 1, total: 3 });
		setup.hooks = [{ id: "wh_1", system: "jira", url: "https://x", verify: "hmac-sha256", header: null, hasSecret: true, scope: "workspace", lastAt: null, failCount: 0, lastError: null, createdAt: "2026-12-07T10:00:00Z" }];
		expect(setup.progress).toEqual({ done: 2, total: 3 });
	});
});
