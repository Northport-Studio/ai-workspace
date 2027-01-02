import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ModSetupFile, type ModSetupFieldStep, type ModSetupMappingStep } from "../contract/mod.ts";
import { answered, checkModFiles, checkSetupAnswer, mappingRows } from "./index.ts";

const parse = (_: string, text: string) => Bun.YAML.parse(text);

const field = ModSetupFile.parse({
	steps: [{ type: "field", key: "site", label: "Your Jira site", inputs: [{ name: "host", label: "Site", required: true }, { name: "projects", label: "Projects" }] }],
}).steps[0] as ModSetupFieldStep;
const mapping = ModSetupFile.parse({
	steps: [{ type: "mapping", key: "statuses", label: "Which statuses mean what", from: { label: "Jira status", options: ["To Do", "Done"] }, to: { label: "Yard status", options: ["Ready to start", "Done"] } }],
}).steps[0] as ModSetupMappingStep;

describe("field and mapping setup steps", () => {
	test("the schema reads both and refuses a bad key", () => {
		expect(field.inputs[1]!.required).toBe(false);
		expect(mapping.from.options).toEqual(["To Do", "Done"]);
		expect(ModSetupFile.safeParse({ steps: [{ type: "field", key: "Bad Key", label: "x", inputs: [{ name: "a", label: "A" }] }] }).success).toBe(false);
		expect(ModSetupFile.safeParse({ steps: [{ type: "mapping", key: "m", label: "x", from: { label: "a" }, to: { label: "b", options: [] } }] }).success).toBe(false);
	});

	test("a field's answer is trimmed, needs its required boxes and only its own; a mapping maps only to the listed targets, and to at least one", () => {
		expect(checkSetupAnswer(field, { host: " acme.atlassian.net ", projects: "" })).toEqual({ value: { host: "acme.atlassian.net" } });
		expect(checkSetupAnswer(field, { projects: "ENG" })).toEqual({ error: "Site is needed" });
		expect(checkSetupAnswer(field, { host: "a", other: "b" })).toEqual({ error: "other is not one of this step's boxes" });
		expect(checkSetupAnswer(mapping, { "To Do": "Ready to start", "In QA": "Done", Done: "" })).toEqual({ value: { "To Do": "Ready to start", "In QA": "Done" } });
		expect(checkSetupAnswer(mapping, { "To Do": "Shipped" })).toMatchObject({ error: expect.stringContaining("Shipped is not one of Yard status") });
		expect(checkSetupAnswer(mapping, {})).toEqual({ error: "Map at least one value" });
	});

	test("answered, and a mapping's rows: its own values first, then the added ones", () => {
		expect(answered(field, undefined)).toBe(false);
		expect(answered(field, { projects: "ENG" })).toBe(false);
		expect(answered(field, { host: "acme.atlassian.net" })).toBe(true);
		expect(answered(mapping, { Done: "Done" })).toBe(true);
		expect(mappingRows(mapping, { Done: "Done", "In QA": "Done" })).toEqual([
			{ from: "To Do", to: "" },
			{ from: "Done", to: "Done" },
			{ from: "In QA", to: "Done" },
		]);
	});

	test("a step must keep its answer under an org cache key, once", () => {
		const files = (kv: Record<string, unknown>) => ({
			"mod.json": JSON.stringify({ id: "jira", name: "Jira", version: "1.0.0", kv, setup: "setup.yaml" }),
			"setup.yaml": "steps:\n  - { type: field, key: site, label: Site, inputs: [{ name: host, label: Site }] }\n  - { type: mapping, key: site, label: Map, from: { label: A }, to: { label: B, options: [x] } }\n",
		});
		const messages = checkModFiles(files({ site: { scope: "member" } }), parse, "jira").problems.map((p) => p.message);
		expect(messages.some((m) => m.includes("does not list under kv with scope: org"))).toBe(true);
		expect(messages.some((m) => m.includes("site is kept by an earlier step too"))).toBe(true);
	});

	test("the Jira mod's own setup checks clean", async () => {
		const { readdir, readFile } = await import("node:fs/promises");
		const root = `${join(import.meta.dir, "../../../../mods/jira")}/`;
		const out: Record<string, string> = {};
		for (const rel of await readdir(root, { recursive: true })) {
			const text = await readFile(root + rel, "utf8").catch(() => null);
			if (text !== null) out[rel.replaceAll("\\", "/")] = text;
		}
		const checked = checkModFiles(out, parse, "jira");
		expect(checked.problems).toEqual([]);
		expect(checked.setup.map((s) => s.type)).toEqual(["field", "link", "secret", "secret", "test", "text", "webhook", "mapping"]);
	});
});
