import { describe, expect, test } from "bun:test";
import { maskSecrets, planStepExecution, runFlow, testStep } from "./run-flow";
import type { ExecStep, ExecutionContext } from "./types";
import { nextFireAt, scheduleProblem, tightestGapSeconds } from "./schedule";
import { InsightSqlError, validateSelectSql } from "./sql";
import { parseHtmlToTree } from "./parsers";

const emptyCtx: ExecutionContext = { steps: [], env: {} };

function step(overrides: Partial<ExecStep> = {}): ExecStep {
  return {
    method: "GET",
    url: "https://example.com",
    headers: {},
    bodyType: "json",
    body: null,
    bodyWrapped: false,
    assertions: [],
    timeoutMs: 15000,
    ...overrides,
  };
}

describe("planStepExecution", () => {
  test("a legacy step with neither field, no prior failure -> executes, not cleanup (backward compatible)", () => {
    const plan = planStepExecution(step(), false, emptyCtx);
    expect(plan).toEqual({ action: "execute", isCleanup: false });
  });

  test("a legacy step with neither field, after a prior failure -> skipped as previous_failure (backward compatible)", () => {
    const plan = planStepExecution(step(), true, emptyCtx);
    expect(plan).toEqual({ action: "skip", reason: "previous_failure" });
  });

  test("a false condition skips the step even with no prior failure", () => {
    const plan = planStepExecution(step({ runIf: "1 equals 2" }), false, emptyCtx);
    expect(plan.action).toBe("skip");
    if (plan.action === "skip") expect(plan.reason).toBe("condition");
  });

  test("a true condition executes the step", () => {
    const plan = planStepExecution(step({ runIf: "1 equals 1" }), false, emptyCtx);
    expect(plan).toEqual({ action: "execute", isCleanup: false });
  });

  test("after a failed assertion (or a timeout — both just set failedSoFar), a plain next step is skipped as previous_failure", () => {
    // planStepExecution only cares about the boolean "did something fail
    // earlier", not which terminal status caused it — timeout and failed
    // both reach here identically via runJob's overallStatus tracking.
    const plan = planStepExecution(step(), true, emptyCtx);
    expect(plan).toEqual({ action: "skip", reason: "previous_failure" });
  });

  test("alwaysRun bypasses a prior failure and executes as cleanup", () => {
    const plan = planStepExecution(step({ alwaysRun: true }), true, emptyCtx);
    expect(plan).toEqual({ action: "execute", isCleanup: true });
  });

  test("alwaysRun with no prior failure executes but is NOT marked cleanup", () => {
    const plan = planStepExecution(step({ alwaysRun: true }), false, emptyCtx);
    expect(plan).toEqual({ action: "execute", isCleanup: false });
  });

  test("multiple cleanup steps in a row all execute after a failure", () => {
    const cleanup1 = planStepExecution(step({ alwaysRun: true, name: "c1" }), true, emptyCtx);
    const cleanup2 = planStepExecution(step({ alwaysRun: true, name: "c2" }), true, emptyCtx);
    const cleanup3 = planStepExecution(step({ alwaysRun: true, name: "c3" }), true, emptyCtx);
    expect(cleanup1).toEqual({ action: "execute", isCleanup: true });
    expect(cleanup2).toEqual({ action: "execute", isCleanup: true });
    expect(cleanup3).toEqual({ action: "execute", isCleanup: true });
  });

  test("a cleanup step's own failure doesn't suppress a later cleanup step (failedSoFar stays true, still alwaysRun)", () => {
    // Simulates: step 2 fails -> failedSoFar=true. Cleanup step 3 runs and
    // itself fails -> overallStatus stays failed (still true). Cleanup step 4
    // must still execute.
    const afterFirstFailure = true;
    const cleanupStep3 = planStepExecution(step({ alwaysRun: true }), afterFirstFailure, emptyCtx);
    expect(cleanupStep3).toEqual({ action: "execute", isCleanup: true });
    // Step 3's own result failing doesn't change the boolean passed in for
    // step 4 — it was already true and stays true.
    const cleanupStep4 = planStepExecution(step({ alwaysRun: true }), true, emptyCtx);
    expect(cleanupStep4).toEqual({ action: "execute", isCleanup: true });
  });

  test("a cleanup step's own runIf can still skip it, even though alwaysRun bypassed the failure gate", () => {
    const plan = planStepExecution(step({ alwaysRun: true, runIf: "1 equals 2" }), true, emptyCtx);
    expect(plan.action).toBe("skip");
    if (plan.action === "skip") expect(plan.reason).toBe("condition");
  });

  test("condition templating resolves against prior step context", () => {
    const ctx: ExecutionContext = {
      steps: [{ status: 200, headers: {}, body: { ready: true } }],
      env: {},
    };
    const plan = planStepExecution(step({ runIf: "{{steps.0.body.ready}}" }), false, ctx);
    expect(plan).toEqual({ action: "execute", isCleanup: false });
  });
});

/** A stand-in target: answers by path, counting calls. */
function target(routes: Record<string, (req: Request) => Response | Promise<Response>>) {
	const calls: string[] = [];
	const fetcher = async (url: string, init: RequestInit) => {
		const u = new URL(url);
		calls.push(`${init.method ?? "GET"} ${u.pathname}`);
		const handler = routes[u.pathname];
		if (!handler) throw new Error("Unable to connect. Is the computer able to access the url?");
		return handler(new Request(url, init));
	};
	return { calls, fetcher };
}

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const noSleep = async () => {};

describe("runFlow", () => {
	test("resolves env templates, captures and step references", async () => {
		const t = target({
			"/login": () => json({ token: "tok-123", user: { id: 7 } }),
			"/me": (req) => json({ auth: req.headers.get("authorization"), id: 7 }),
		});
		const result = await runFlow(
			{
				steps: [
					step({ url: "{{env.HOST}}/login", method: "POST", body: "{}", captures: [{ name: "token", path: "body.token" }] }),
					step({
						url: "{{env.HOST}}/me",
						headers: { authorization: "Bearer {{captures.token}}" },
						assertions: [
							{ type: "status_code", expected: 200 },
							{ type: "condition", left: "{{response.body.id}}", operator: "equals", right: "{{steps.0.body.user.id}}" },
						],
					}),
				],
			},
			{ HOST: "http://api.test" },
			{ fetch: t.fetcher, sleep: noSleep },
		);
		expect(result.status).toBe("passed");
		expect(t.calls).toEqual(["POST /login", "GET /me"]);
		expect(JSON.parse(result.steps[1]!.responseBody!).auth).toBe("Bearer tok-123");
		expect(result.steps[0]!.logOutput).toContain("captured: token");
	});

	test("a failed step skips the rest except cleanup steps", async () => {
		const t = target({ "/a": () => json({}, 500), "/b": () => json({}), "/cleanup": () => json({}) });
		const result = await runFlow(
			{
				steps: [
					step({ url: "http://x/a", assertions: [{ type: "status_code", expected: 200 }] }),
					step({ url: "http://x/b" }),
					step({ url: "http://x/cleanup", alwaysRun: true }),
				],
			},
			{},
			{ fetch: t.fetcher, sleep: noSleep },
		);
		expect(result.status).toBe("failed");
		expect(result.steps.map((s) => s.status)).toEqual(["failed", "skipped", "passed"]);
		expect(result.steps[1]!.skipReason).toBe("previous_failure");
		expect(result.steps[2]!.isCleanup).toBe(true);
		expect(t.calls).toEqual(["GET /a", "GET /cleanup"]);
	});

	test("retries a failing step up to its retry count", async () => {
		let n = 0;
		const t = target({ "/flaky": () => (++n < 3 ? json({}, 503) : json({})) });
		const result = await runFlow(
			{ steps: [step({ url: "http://x/flaky", retries: 2, assertions: [{ type: "status_code", expected: 200 }] })] },
			{},
			{ fetch: t.fetcher, sleep: noSleep },
		);
		expect(result.status).toBe("passed");
		expect(result.steps[0]!.attempts).toBe(3);
	});

	test("a network fault blamed on the runner ends inconclusive, not failed", async () => {
		const t = target({});
		const result = await runFlow(
			{ steps: [step({ url: "http://x/down" })] },
			{},
			{ fetch: t.fetcher, sleep: noSleep, probeEgress: async () => false },
		);
		expect(result.status).toBe("inconclusive");
		expect(result.steps[0]!.failureSource).toBe("runner");
		// one extra attempt for a runner fault
		expect(result.steps[0]!.attempts).toBe(2);
	});

	test("the same fault with working egress is the target's failure", async () => {
		const t = target({});
		const result = await runFlow(
			{ steps: [step({ url: "http://x/down" })] },
			{},
			{ fetch: t.fetcher, sleep: noSleep, probeEgress: async () => true },
		);
		expect(result.status).toBe("failed");
	});

	test("blocks private and metadata addresses when private networks are not allowed", async () => {
		const t = target({ "/": () => json({}) });
		for (const url of ["http://169.254.169.254/", "http://10.0.0.1/", "http://127.0.0.1/"]) {
			const result = await runFlow({ steps: [step({ url })] }, {}, { fetch: t.fetcher, networkPolicy: { allowPrivate: false }, sleep: noSleep });
			expect(result.status).toBe("failed");
			expect(result.steps[0]!.error).toContain("Blocked request");
		}
		expect(t.calls).toEqual([]);
		const allowed = await runFlow({ steps: [step({ url: "http://10.0.0.1/" })] }, {}, { fetch: t.fetcher, networkPolicy: { allowPrivate: true }, sleep: noSleep });
		expect(allowed.status).toBe("passed");
	});

	test("secret values never appear in results", async () => {
		const t = target({ "/echo": (req) => json({ seen: req.headers.get("x-key") }) });
		const result = await runFlow(
			{ steps: [step({ url: "http://x/echo", headers: { "x-key": "{{env.KEY}}" }, logs: ["key is {{env.KEY}}"] })] },
			{ KEY: "s3cret-value" },
			{ fetch: t.fetcher, secrets: ["s3cret-value"], sleep: noSleep },
		);
		expect(JSON.stringify(result)).not.toContain("s3cret-value");
		expect(result.steps[0]!.logOutput[0]).toBe("key is ••••••");
	});

	test("sensitive bodies are censored", async () => {
		const t = target({ "/tok": () => json({ token: "abcdefghijklmnop" }) });
		const result = await runFlow({ steps: [step({ url: "http://x/tok", sensitiveBody: true })] }, {}, { fetch: t.fetcher, sleep: noSleep });
		expect(result.steps[0]!.responseBody).not.toContain("efghijkl");
	});

	test("onStep reports every step as it finishes", async () => {
		const t = target({ "/a": () => json({}) });
		const seen: number[] = [];
		await runFlow({ steps: [step({ url: "http://x/a" }), step({ url: "http://x/a" })] }, {}, { fetch: t.fetcher, onStep: (s) => seen.push(s.index), sleep: noSleep });
		expect(seen).toEqual([0, 1]);
	});

	test("testStep runs one step against earlier contexts", async () => {
		const t = target({ "/u/7": () => json({ ok: true }) });
		const result = await testStep(
			{ step: step({ url: "http://x/u/{{steps.0.body.id}}" }), previousSteps: [{ status: 200, headers: {}, body: { id: 7 } }] },
			{},
			{ fetch: t.fetcher },
		);
		expect(result.status).toBe("passed");
		expect(result.index).toBe(1);
	});
});

describe("maskSecrets", () => {
	test("ignores very short values", () => {
		expect(maskSecrets("a b abc", ["a", "abc"])).toBe("a b abc");
		expect(maskSecrets("x=longer", ["longer"])).toBe("x=••••••");
	});
});

describe("schedule", () => {
	test("intervals and cron expressions", () => {
		const from = new Date("2026-01-01T10:00:30Z");
		expect(nextFireAt("1m", { from })!.toISOString()).toBe("2026-01-01T10:01:30.000Z");
		expect(nextFireAt("*/15 * * * *", { from })!.toISOString()).toBe("2026-01-01T10:15:00.000Z");
		expect(nextFireAt("0 9 * * mon", { from })!.toISOString()).toBe("2026-01-05T09:00:00.000Z");
		expect(nextFireAt("0 9 * * *", { from, timezone: "Europe/Berlin" })!.toISOString()).toBe("2026-01-02T08:00:00.000Z");
		expect(nextFireAt("0 0 29 2 *", { from })!.toISOString()).toBe("2028-02-29T00:00:00.000Z");
	});

	test("refuses bad schedules and the sub-30s floor", () => {
		expect(scheduleProblem("10s")).toContain("30 seconds");
		expect(scheduleProblem("* * * * * *")).not.toBeNull();
		expect(scheduleProblem("61 * * * *")).not.toBeNull();
		expect(scheduleProblem("5m")).toBeNull();
		expect(scheduleProblem("0,1 * * * *")).toBeNull();
		expect(tightestGapSeconds("*/5 * * * *")).toBe(300);
	});
});

describe("validateSelectSql", () => {
	test("allows one SELECT or CTE", () => {
		expect(() => validateSelectSql("select count(*) from users")).not.toThrow();
		expect(() => validateSelectSql("WITH x AS (select 1) SELECT * FROM x;")).not.toThrow();
		expect(() => validateSelectSql("select 'delete from users' as note")).not.toThrow();
	});

	test("refuses writes, several statements and DO blocks", () => {
		expect(() => validateSelectSql("DELETE FROM users")).toThrow(InsightSqlError);
		expect(() => validateSelectSql("select 1; delete from users")).toThrow(InsightSqlError);
		expect(() => validateSelectSql("with d as (delete from users returning *) select * from d")).toThrow(InsightSqlError);
		expect(() => validateSelectSql("")).toThrow(InsightSqlError);
	});
});

describe("parseHtmlToTree", () => {
	test("builds a tree from loose HTML", () => {
		const tree = parseHtmlToTree("<!doctype html><html><head><title>Hi &amp; bye</title></head><body><h1 class=x>Title</h1><p>a<br>b<p>c</body></html>");
		expect(tree!.tag).toBe("html");
		const body = tree!.children.find((c) => c.tag === "body")!;
		expect(body.children[0]!.attrs.class).toBe("x");
		expect(body.children[0]!.text).toBe("Title");
		expect(tree!.children[0]!.children[0]!.text).toBe("Hi & bye");
	});
});
