import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkCompose, composeVariables, deployEnvExample } from "./env.ts";

const compose = (services: Record<string, unknown>) => ({ services }) as Parameters<typeof composeVariables>[0];

describe("compose.yml", () => {
	test("parses, and has the profiles server, runner and dev with the services each install needs", () => {
		const file = Bun.YAML.parse(readFileSync(join(import.meta.dir, "../../compose.yml"), "utf8")) as Parameters<typeof checkCompose>[0];
		expect(checkCompose(file)).toEqual([]);
		const byProfile = (p: string) => Object.keys(file.services).filter((s) => file.services[s]!.profiles?.includes(p));
		expect(byProfile("server")).toEqual(["db", "api", "web"]);
		expect(byProfile("runner")).toEqual(["runner"]);
		expect(byProfile("dev")).toEqual(["postgres"]);
	});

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

