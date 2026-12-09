import { describe, expect, test } from "bun:test";
import { FlowStep } from "@yard/shared/contract";
import { checkPath, checkProblems, parseCheck, renderCheck } from "./health-check-files.ts";

const steps = [
	FlowStep.parse({ id: "s1", name: "Log in", method: "POST", url: "{{env.HOST}}/api/login", body: '{"user":"{{env.TEST_USER}}"}', retries: 1, assertions: [{ type: "status_code", expected: 200 }] }),
	FlowStep.parse({ id: "abc", name: "Health", method: "GET", url: "{{env.HOST}}/health", captures: [{ name: "token", path: "body.token" }] }),
];
const row = { id: "flw_123456", name: "Checkout works", schedule: "5m", timezone: "UTC", active: true, liveAt: new Date(), steps };

describe("health checks as files", () => {
	test("a flow renders as short YAML and reads back as the same check", () => {
		const text = renderCheck(row, "staging");
		expect(text).toContain("id: flw_123456");
		expect(text).toContain("environment: staging");
		expect(text).toContain('post: "{{env.HOST}}/api/login"');
		// Defaults stay out of the file; the generated step id too.
		expect(text).not.toContain("timeoutMs");
		expect(text).not.toContain("id: s1");
		expect(text).toContain("id: abc");
		const back = parseCheck(text);
		expect(back).toEqual({ id: "flw_123456", name: "Checkout works", schedule: "5m", timezone: "UTC", environment: "staging", active: true, steps });
	});

	test("a draft says so, and a file without id, schedule or active is a new on-demand check that is on", () => {
		expect(renderCheck({ ...row, liveAt: null, schedule: null }, null)).toContain("draft: true");
		const check = parseCheck("name: Ping\nsteps:\n  - get: https://example.com\n    body: { a: 1 }\n");
		expect(check).toMatchObject({ id: null, schedule: null, environment: null, active: true });
		expect(check.steps[0]).toMatchObject({ id: "s1", name: "Step 1", method: "GET", url: "https://example.com", body: '{"a":1}' });
	});

	test("mistakes are said per file, in the reader's words", () => {
		const problems = checkProblems({
			"mod.json": "{}",
			"checks/a.yaml": "name: A\nretry: 1\n",
			"checks/b.yaml": "name: B\nsteps:\n  - post: /x\n    url: /y\n",
			"checks/c.yaml": "name: C\nschedule: every now and then\n",
			"checks/d.yaml": "name: D\nsteps:\n  - get: /x\n    retry: 1\n",
			"checks/e.yaml": "id: flw_1\nname: E\n",
			"checks/f.yaml": "id: flw_1\nname: F\n",
			"checks/Bad Name.yaml": "name: G\n",
		});
		expect(problems.map((p) => p.path).sort()).toEqual(["checks/Bad Name.yaml", "checks/a.yaml", "checks/b.yaml", "checks/c.yaml", "checks/d.yaml", "checks/f.yaml"]);
		expect(problems.find((p) => p.path === "checks/a.yaml")!.message).toBe("unknown field retry");
		expect(problems.find((p) => p.path === "checks/f.yaml")!.message).toContain("also in checks/e.yaml");
	});

	test("two checks with one name get two paths", () => {
		const taken = new Set<string>();
		expect(checkPath("Checkout works!", "flw_aaaaaa", taken)).toBe("checks/checkout-works.yaml");
		expect(checkPath("Checkout works", "flw_bbbbbb", taken)).toBe("checks/checkout-works-bbbbbb.yaml");
		expect(checkPath("…", "flw_cccccc", taken)).toBe("checks/check.yaml");
	});
});
