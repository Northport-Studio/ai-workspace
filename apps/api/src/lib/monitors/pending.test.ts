/**
 * What a draft still needs: the `{{env.X}}` names of a flow that its environment gives no value, and an
 * environment's variables without one. A secret counts by whether it was given, never by what it holds.
 */
import { describe, expect, test } from "bun:test";
import { FlowStep } from "@yard/shared/contract";
import { envNamesIn, flowEnvNames, missingForEnvironment, missingForFlow, missingSentence, varIsSet } from "./pending.ts";

const step = (input: Record<string, unknown>) => FlowStep.parse({ id: "s", name: "Step", method: "GET", url: "https://example.com", ...input });

describe("what a draft needs", () => {
	test("env names are read from templates only, each once, whatever the spacing", () => {
		expect(envNamesIn("{{env.HOST}}/v1/{{ env.VERSION }}?h={{env.HOST}}")).toEqual(["HOST", "VERSION"]);
		expect(envNamesIn("env.HOST and {{captures.token}} and {{steps.0.body.id}}")).toEqual([]);
		expect(envNamesIn("{{env.}} {{env.1BAD}} {{environment.X}}")).toEqual([]);
		expect(envNamesIn(null)).toEqual([]);
	});

	test("a flow's names come from every field the engine resolves", () => {
		const steps = [
			step({
				url: "{{env.HOST}}/login",
				headers: { authorization: "Bearer {{env.TOKEN}}" },
				body: '{"user":"{{env.USER}}"}',
				runIf: "{{env.ENABLED}} equals true",
				logs: ["region {{env.REGION}}"],
				captures: [{ name: "id", path: "{{env.CAPTURE_FROM}}" }],
				assertions: [
					{ type: "condition", left: "{{response.body.tenant}}", operator: "equals", right: "{{env.TENANT}}" },
					{ type: "field_equals", path: "plan", expected: "{{env.PLAN}}" },
					{ type: "status_code", expected: 200 },
				],
			}),
			step({ url: "{{env.HOST}}/health" }),
		];
		expect(flowEnvNames(steps)).toEqual(["HOST", "USER", "ENABLED", "TOKEN", "REGION", "CAPTURE_FROM", "TENANT", "PLAN"]);
	});

	test("missing is exactly what the environment does not give a value", () => {
		const steps = [step({ url: "{{env.HOST}}/x", headers: { authorization: "{{env.TOKEN}}" } })];
		expect(missingForFlow(steps, null)).toEqual(["HOST", "TOKEN"]);
		expect(missingForFlow(steps, [{ name: "HOST", set: true }, { name: "TOKEN", set: false }, { name: "OTHER", set: false }])).toEqual(["TOKEN"]);
		expect(missingForFlow(steps, [{ name: "HOST", set: true }, { name: "TOKEN", set: true }])).toEqual([]);
		expect(missingForFlow([step({})], null)).toEqual([]);
	});

	test("an environment misses its variables without a value; a secret made empty is one of them", () => {
		const vars = [
			{ name: "TOKEN", secret: true, value: null, empty: true },
			{ name: "HOST", secret: false, value: "https://api.example", empty: false },
			{ name: "REGION", secret: false, value: "", empty: false },
			{ name: "KEY", secret: true, value: null, empty: false },
		];
		expect(missingForEnvironment(vars.map((v) => ({ name: v.name, set: varIsSet(v) })))).toEqual(["REGION", "TOKEN"]);
	});

	test("the refusal names them", () => {
		expect(missingSentence(["HOST"])).toBe("HOST has no value yet.");
		expect(missingSentence(["HOST", "TOKEN", "KEY"])).toBe("HOST, TOKEN and KEY have no value yet.");
	});
});
