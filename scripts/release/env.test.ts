import { describe, expect, test } from "bun:test";
import { checkCompose, composeVariables, deployEnvExample } from "./env.ts";

const compose = (services: Record<string, unknown>) => ({ services }) as Parameters<typeof composeVariables>[0];

// The real compose.yml is checked by `bun run check:env`; these cover the rules on made-up files.
describe("compose.yml", () => {
	test("a service outside the profiles, or a profile with no service, is reported", () => {
		const problems = checkCompose(compose({ api: { profiles: ["server"] }, extra: {} }) as Parameters<typeof checkCompose>[0]);
		expect(problems.some((p) => p.includes("service extra"))).toBe(true);
		expect(problems.some((p) => p.includes("profile runner has no service"))).toBe(true);
	});
});

describe("the variables compose reads", () => {
	test("required, with a fallback, or plain; a $$ is a literal dollar", () => {
		const vars = composeVariables(compose({ api: { environment: { A: "${A:?set A}", B: "${B:-x}", C: "${A}", D: "$${NOT_ONE}" }, ports: ["${P:-127.0.0.1:1}:1"] } }));
		expect(vars).toEqual([
			{ name: "A", required: true, fallback: null, service: "api" },
			{ name: "B", required: false, fallback: "x", service: "api" },
			{ name: "P", required: false, fallback: "127.0.0.1:1", service: "api" },
		]);
	});

	test("a variable no schema describes stops the generation, naming it", () => {
		expect(() => deployEnvExample(compose({ api: { profiles: ["server"], environment: { X: "${UNDESCRIBED_THING:-1}" } } }))).toThrow("UNDESCRIBED_THING");
	});
});

