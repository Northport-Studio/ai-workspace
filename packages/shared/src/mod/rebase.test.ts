import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ModFiles } from "../contract/mod.ts";
import { checkModFiles } from "./index.ts";
import { declaredModId, rebaseModFiles } from "./rebase.ts";

const parse = (_path: string, text: string) => Bun.YAML.parse(text);
const root = join(import.meta.dir, "../../../../mods");

function readFolder(dir: string, prefix = ""): ModFiles {
	const out: ModFiles = {};
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		// A mod's pages are code Yard builds (its module), not files a mod's checker reads.
		if (statSync(full).isDirectory()) {
			if (!(prefix === "" && name === "pages")) Object.assign(out, readFolder(full, `${prefix}${name}/`));
		}
		else out[`${prefix}${name}`] = readFileSync(full, "utf8");
	}
	return out;
}

describe("rebaseModFiles", () => {
	test("a copy of every By Yard mod under a new name checks clean and keeps none of the old names", () => {
		for (const id of readdirSync(root).filter((name) => existsSync(join(root, name, "mod.json")))) {
			const files = readFolder(join(root, id));
			const copy = rebaseModFiles(files, `my-${id}`);
			const checked = checkModFiles(copy, parse, `my-${id}`);
			expect({ id, problems: checked.problems }).toEqual({ id, problems: [] });
			const names = [...Object.keys(checked.manifest?.entities ?? {}), ...Object.keys(checked.manifest?.actions ?? {}), ...Object.keys(checked.manifest?.systems ?? {})];
			for (const name of names) expect(name.startsWith(`my-${id}.`)).toBe(true);
		}
	});

	test("renames whole declared names only", () => {
		const files: ModFiles = {
			"mod.json": JSON.stringify({ id: "jira", name: "Jira", version: "1.0.0", entities: { "jira.issue": ["Title"] }, actions: { "jira.sync": { label: "Sync", steps: "actions/sync.yaml" } } }),
			"actions/sync.yaml": "steps:\n  - type: http\n    url: https://x.jira.issue.atlassian.net/jira.md\n  - type: create\n    kind: jira.issue\n",
			"rules.md": "Use jira.sync, not jira.synced. See yard:jira.",
		};
		const out = rebaseModFiles(files, "acme-jira");
		expect(declaredModId(out)).toBe("acme-jira");
		expect(out["mod.json"]).toContain('"acme-jira.issue"');
		expect(out["mod.json"]).toContain('"acme-jira.sync"');
		expect(out["actions/sync.yaml"]).toContain("https://x.jira.issue.atlassian.net/jira.md");
		expect(out["actions/sync.yaml"]).toContain("kind: acme-jira.issue");
		expect(out["rules.md"]).toBe("Use acme-jira.sync, not jira.synced. See yard:jira.");
	});

	test("unchanged under its own name; a manifest without an id takes the name", () => {
		const files: ModFiles = { "mod.json": '{ "id": "demo", "name": "Demo", "version": "1.0.0" }' };
		expect(rebaseModFiles(files, "demo")).toBe(files);
		expect(rebaseModFiles(files, "Not An Id")).toBe(files);
		expect(declaredModId(rebaseModFiles({ "mod.json": '{ "name": "Demo", "version": "1.0.0" }' }, "demo2"))).toBe("demo2");
	});
});
