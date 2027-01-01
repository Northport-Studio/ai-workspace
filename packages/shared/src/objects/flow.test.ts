import { describe, expect, test } from "bun:test";
import { ActionManifest } from "../contract/actions.ts";
import { DEFAULT_ALERT_SETTINGS, FlowStep } from "../contract/monitors.ts";
import { FLOW_SCHEMA, FlowBundle, flowFromAction, flowFromCronMonitor, flowFromMonitorFlow, flowJsonSchema, flowNameOf, flowUses, healthOfHeartbeat, healthOfSteps, parseFlow, statusPageHealth } from "./flow.ts";
import { objectSchema } from "./schemas.ts";

const minimal = { schema: FLOW_SCHEMA, name: "nightly-build", title: "Nightly build", steps: [{ id: "build", name: "Build", type: "script", run: "build.sh" }] };

describe("yard/flow@1", () => {
	test("a minimal flow parses with defaults", () => {
		const { flow, problems } = parseFlow(minimal);
		expect(problems).toEqual([]);
		expect(flow?.kind).toBe("workflow");
		expect(flow?.steps[0]).toMatchObject({ secrets: [], logins: [], alwaysRun: false });
	});

	test("problems name their field", () => {
		const r = parseFlow({ ...minimal, name: "Bad Name", steps: [...minimal.steps, { id: "build", name: "Again", type: "script", run: "x" }] });
		expect(r.flow).toBeNull();
		expect(r.problems.some((p) => p.startsWith("name:"))).toBe(true);
		expect(r.problems.some((p) => p.includes("used twice"))).toBe(true);
	});

	test("logins are lgn_ ids only, secrets are names only", () => {
		expect(parseFlow({ ...minimal, steps: [{ ...minimal.steps[0], logins: ["cookie=abc"] }] }).flow).toBeNull();
		expect(parseFlow({ ...minimal, steps: [{ ...minimal.steps[0], secrets: ["sk-live-123"] }] }).flow).toBeNull();
		const ok = parseFlow({ ...minimal, steps: [{ ...minimal.steps[0], logins: ["lgn_abc123"], secrets: ["API_KEY"] }] }).flow!;
		expect(flowUses(ok)).toEqual({ secrets: ["API_KEY"], logins: ["lgn_abc123"] });
	});

	test("a heartbeat needs a ping trigger; health may only read earlier steps", () => {
		expect(parseFlow({ ...minimal, kind: "heartbeat" }).flow).toBeNull();
		expect(parseFlow({ ...minimal, steps: [{ id: "h", name: "Health", type: "health", from: ["later"] }] }).flow).toBeNull();
	});

	test("is registered with the object schemas and has a JSON Schema", () => {
		expect(objectSchema(FLOW_SCHEMA)).toBe(FlowBundle);
		expect(flowJsonSchema().$ref).toBe("#/$defs/FlowBundle");
	});

	test("names from titles", () => {
		expect(flowNameOf("Nightly Build!")).toBe("nightly-build");
		expect(flowNameOf("123")).toBe("automation");
	});
});

describe("from what there was", () => {
	test("an action manifest", () => {
		const m = ActionManifest.parse({
			title: "Release",
			triggers: [{ kind: "tag", repo: "app", pattern: "v*" }],
			steps: [
				{ id: "build", name: "Build", kind: "script", run: "build.sh", secrets: ["NPM_TOKEN"] },
				{ id: "ok", name: "Approve", kind: "approval" },
			],
		});
		const f = flowFromAction(m, { id: "act_1", slug: "release", tool: { enabled: true, name: "release_app", description: "" } });
		expect(FlowBundle.safeParse(f).success).toBe(true);
		expect(f.triggers).toEqual([{ type: "tag", repo: "app", pattern: "v*" }]);
		expect(f.steps.map((s) => s.type)).toEqual(["script", "approval"]);
		expect(f.button?.toolName).toBe("release_app");
		expect(f.legacy).toEqual({ action: "act_1" });
	});

	test("a health-check flow ends in a health step", () => {
		const step = FlowStep.parse({ id: "home page", name: "Home", method: "GET", url: "https://example.com" });
		const f = flowFromMonitorFlow({ id: "flw_1", name: "Site up", steps: [step], schedule: "5m", timezone: "UTC", environmentId: null, alerts: DEFAULT_ALERT_SETTINGS });
		expect(FlowBundle.safeParse(f).success).toBe(true);
		expect(f.kind).toBe("healthcheck");
		expect(f.steps.map((s) => s.type)).toEqual(["http", "health"]);
		expect(f.steps[0]!.id).toBe("home-page");
		expect(f.triggers[0]).toEqual({ type: "schedule", every: "5m", timezone: "UTC" });
	});

	test("a cron monitor is a heartbeat", () => {
		const f = flowFromCronMonitor({ id: "cmon_1", name: "Backup", schedule: "0 3 * * *", timezone: "UTC", graceSeconds: 600, maxRuntimeSeconds: null, alerts: DEFAULT_ALERT_SETTINGS });
		expect(FlowBundle.safeParse(f).success).toBe(true);
		expect(f.triggers).toEqual([{ type: "ping", schedule: "0 3 * * *", timezone: "UTC", graceSeconds: 600 }]);
	});
});

describe("health", () => {
	const health = { id: "h", name: "Health", type: "health" as const, from: [], secrets: [], logins: [], alwaysRun: true };
	test("a health step reads the steps before it", () => {
		expect(healthOfSteps(health, [])).toBe("unknown");
		expect(healthOfSteps(health, [{ id: "a", status: "passed" }])).toBe("up");
		expect(healthOfSteps(health, [{ id: "a", status: "passed" }, { id: "b", status: "failed" }])).toBe("down");
		expect(healthOfSteps({ ...health, degradedMs: 100 }, [{ id: "a", status: "passed", durationMs: 500 }])).toBe("degraded");
		expect(healthOfSteps({ ...health, from: ["a"] }, [{ id: "a", status: "passed" }, { id: "b", status: "failed" }])).toBe("up");
	});
	test("heartbeats and status pages", () => {
		expect(healthOfHeartbeat("late")).toBe("degraded");
		expect(statusPageHealth(["up", "degraded", "unknown"])).toBe("degraded");
		expect(statusPageHealth(["up", "down"])).toBe("down");
		expect(statusPageHealth([])).toBe("unknown");
	});
});
