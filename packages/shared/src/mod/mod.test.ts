import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ModFiles } from "../contract/mod.ts";
import { applyModChanges, checkModFiles, mergeModUpdate, modChanges, modSurfaces, newModNeeds } from "./index.ts";

const parse = (_path: string, text: string) => Bun.YAML.parse(text);

function readFolder(dir: string, prefix = ""): ModFiles {
	const out: ModFiles = {};
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) Object.assign(out, readFolder(full, `${prefix}${name}/`));
		else out[`${prefix}${name}`] = readFileSync(full, "utf8");
	}
	return out;
}

const minimal = (extra: Record<string, unknown> = {}): ModFiles => ({
	"mod.json": JSON.stringify({ id: "demo", name: "Demo", version: "1.0.0", ...extra }),
});

describe("checkModFiles: a nav row's badge query and hover", () => {
	const hover = (slot: string) => JSON.stringify({ id: "hover", title: "Hover", slot, body: [{ text: "Hi" }] });
	const nav = (badge: unknown, extra: Record<string, unknown> = {}) => [{ id: "board", label: "Board", page: "/board", badge, ...extra }];
	const messages = (files: ModFiles) => checkModFiles(files, parse).problems.map((p) => p.message).join("\n");

	test("a query of a core kind the mod reads counts", () => {
		expect(messages(minimal({ needs: ["read: project"], nav: nav({ query: { kind: "project", where: { "Review.state": ["plan", "work"] } }, tone: "warn" }) }))).toBe("");
	});
	test("a query of a kind the mod does not read is a problem", () => {
		expect(messages(minimal({ nav: nav({ query: { kind: "project" } }) }))).toContain('list "read: project" under needs');
	});
	test("a hover is one of the mod's views, in the nav.hover slot", () => {
		const badge = { query: { kind: "project" } };
		expect(messages({ ...minimal({ needs: ["read: project"], views: ["views/hover.json"], nav: nav(badge, { hover: "views/hover.json" }) }), "views/hover.json": hover("nav.hover") })).toBe("");
		expect(messages(minimal({ needs: ["read: project"], nav: nav(badge, { hover: "views/hover.json" }) }))).toContain("is not one of the mod's views");
		expect(messages({ ...minimal({ needs: ["read: project"], views: ["views/hover.json"], nav: nav(badge, { hover: "views/hover.json" }) }), "views/hover.json": hover("pane.tab") })).toContain("nav.hover slot");
	});
});

describe("checkModFiles: a mod's agents", () => {
	const messages = (files: ModFiles) => checkModFiles(files, parse).problems.map((p) => p.message).join("\n");
	const agent = (extra: Record<string, unknown> = {}) => ({ label: "Local", command: ["bun", "agent/acp.ts"], ...extra });
	const withAgent = (manifest: Record<string, unknown>) => ({ ...minimal(manifest), "agent/acp.ts": "export {};\n" });

	test("an agent listed under needs, whose command runs a file of the mod, checks clean", () => {
		expect(messages(withAgent({ needs: ["agent: local"], agents: { local: agent() } }))).toBe("");
	});
	test("an agent not under needs, or a need with no agent, is a problem", () => {
		expect(messages(withAgent({ agents: { local: agent() } }))).toContain("agent: local");
		expect(messages(withAgent({ needs: ["agent: other"] }))).toContain("other");
	});
	test("its key is one of the mod's secrets and its models one of its read actions", () => {
		expect(messages(withAgent({ needs: ["agent: local"], agents: { local: agent({ keyEnv: "LLM_KEY" }) } }))).toContain("LLM_KEY");
		expect(messages(withAgent({ needs: ["agent: local"], agents: { local: agent({ models: "llm.models" }) } }))).toContain("llm.models");
	});
	test("its env names setup boxes, and never a variable the box needs", () => {
		const env = (vars: Record<string, string>) => withAgent({ needs: ["agent: local"], agents: { local: agent({ env: vars }) } });
		expect(messages(env({ LLM_URL: "server.url" }))).toContain("names no setup field server");
		expect(messages(env({ PATH: "server.url" }))).toContain("Yard or the box sets itself");
		expect(messages(env({ LLM_URL: "server" }))).toContain("<key>.<input>");
	});
	test("a command that runs no file of the mod is a problem", () => {
		expect(messages(minimal({ needs: ["agent: local"], agents: { local: agent() } }))).toContain("runs one of the mod's files");
	});
});

describe("checkModFiles", () => {
	test("the By Yard mods in the repo check clean", () => {
		const root = join(import.meta.dir, "../../../../mods");
		for (const id of readdirSync(root).filter((name) => existsSync(join(root, name, "mod.json")))) {
			const checked = checkModFiles(readFolder(join(root, id)), parse, id);
			expect(checked.problems).toEqual([]);
			expect(checked.manifest?.id).toBe(id);
		}
	});

	test("the checklist mod has its kind, actions, view, steps and rules", () => {
		const checked = checkModFiles(readFolder(join(import.meta.dir, "../../../../mods/checklist")), parse, "checklist");
		expect(Object.keys(checked.manifest?.entities ?? {})).toEqual(["checklist.item"]);
		expect(checked.views.map((v) => v.view.id)).toEqual(["checklist"]);
		expect(checked.steps["actions/add.yaml"]?.[0]?.type).toBe("create");
		expect(checked.rules).toContain("checklist.toggle");
		expect(modSurfaces(checked)).toEqual(["agent.rules", "agent.tools", "doc.block", "project.tab", "sidebar.section"]);
	});

	test("an action that writes without asking keeps to the store", () => {
		const files = (steps: string, write = true) => ({ ...minimal({ actions: { "demo.go": { steps: "go.yaml", write, asks: false } } }), "go.yaml": steps });
		const store = "steps:\n  - type: kv\n    op: get\n    key: s\n    scope: org\n  - type: fail\n    if: \"{{ $last.level == 'off' }}\"\n    text: Off\n  - type: create\n    kind: demo.thing\n    components: {}\n";
		expect(checkModFiles(files(store), parse).problems).toEqual([]);
		expect(checkModFiles(files("steps:\n  - type: http\n    url: https://example.com\n"), parse).problems.map((p) => p.message).join("\n")).toContain("cannot run in an action with asks: false");
		expect(checkModFiles(files("steps: []", false), parse).problems[0]?.message).toContain("one that reads never asks");
	});

	test("the studio mod's actions do not ask first, and its page and Uses from Studio views are there", () => {
		const checked = checkModFiles(readFolder(join(import.meta.dir, "../../../../mods/studio")), parse, "studio");
		expect(checked.problems).toEqual([]);
		expect(Object.entries(checked.manifest?.actions ?? {}).filter(([, a]) => a.asks).map(([name]) => name)).toEqual([]);
		expect(Object.keys(checked.manifest?.entities ?? {}).sort()).toEqual(["studio.clip", "studio.output", "studio.phrase", "studio.showcase", "studio.template", "studio.video"]);
		expect(checked.views.map((v) => v.path).sort()).toEqual(["views/page.json", "views/uses.yaml"]);
		expect(checked.rules).toContain("studio.link");
	});

	test("a manifest that does not parse or does not fit is a problem with a path", () => {
		expect(checkModFiles({ "mod.json": "{" }, parse).problems[0]?.path).toBe("mod.json");
		expect(checkModFiles({}, parse).problems[0]?.message).toContain("not in the mod");
		const bad = checkModFiles(minimal({ extra: 1 }), parse);
		expect(bad.manifest).toBeNull();
		expect(bad.problems.length).toBeGreaterThan(0);
	});

	test("kinds and actions must carry the mod's prefix; the folder must match the id", () => {
		const checked = checkModFiles({ ...minimal({ entities: { "other.thing": ["Title"] }, actions: { "other.go": { steps: "a.yaml" } } }), "a.yaml": "steps: []" }, parse, "demo2");
		const messages = checked.problems.map((p) => p.message).join("\n");
		for (const message of ["other.thing must start with demo.", "other.go must start with demo.", "the folder is demo2"]) expect(messages).toContain(message);
	});

	test("files the manifest names must exist; calls to other mods need needs", () => {
		const files = {
			...minimal({ actions: { "demo.go": { steps: "go.yaml" } }, views: ["views/missing.yaml"], rules: "rules.md" }),
			"go.yaml": "steps:\n  - type: call\n    action: jira.move\n  - type: script\n    run: scripts/x.ts\n",
		};
		const messages = checkModFiles(files, parse).problems.map((p) => `${p.path}: ${p.message}`);
		expect(messages).toContain("views/missing.yaml: the manifest names this file, but it is not in the mod");
		expect(messages).toContain("rules.md: the manifest names this file, but it is not in the mod");
		expect(messages).toContain("go.yaml: calls jira.move, which the mod does not list under needs");
		expect(messages).toContain("go.yaml: script scripts/x.ts is not in the mod");
	});

	test("a view that does not fit is a problem pointing into the file", () => {
		const files = { ...minimal({ views: ["views/v.yaml"] }), "views/v.yaml": "title: V\nslot: [project.tab]\nbody:\n  - nope: {}\n" };
		const problem = checkModFiles(files, parse).problems[0];
		expect(problem?.path.startsWith("views/v.yaml")).toBe(true);
	});
});

describe("changes and merges", () => {
	test("modChanges lists only what changed; applyModChanges applies it; newModNeeds is what the new manifest asks for that the old did not", () => {
		const before = { "a.md": "1", "b.md": "2" };
		const after = { "a.md": "1", "b.md": "3", "c.md": "new", "a2.md": null };
		expect(modChanges(before, after)).toEqual([
			{ path: "b.md", before: "2", after: "3" },
			{ path: "c.md", before: null, after: "new" },
		]);
		expect(applyModChanges(before, { "a.md": null, "c.md": "x" })).toEqual({ "b.md": "2", "c.md": "x" });
		expect(newModNeeds({ needs: ["a"] }, { needs: ["a", "network: x.com"] })).toEqual(["network: x.com"]);
		expect(newModNeeds(null, { needs: ["a"] })).toEqual(["a"]);
	});

	test("a By Yard update merges under the copy's changes and shows conflicts", () => {
		const base = { "rules.md": "r1", "views/a.yaml": "a1", "old.md": "o" };
		const ours = { "rules.md": "r-ours", "views/a.yaml": "a1", "old.md": "o", "mine.md": "m" };
		const theirs = { "rules.md": "r-theirs", "views/a.yaml": "a2", "new.md": "n" };
		const { files, conflicts } = mergeModUpdate(base, ours, theirs);
		expect(files).toEqual({ "rules.md": "r-ours", "views/a.yaml": "a2", "mine.md": "m", "new.md": "n" });
		expect(conflicts).toEqual([{ path: "rules.md", ours: "r-ours", theirs: "r-theirs" }]);
	});
});

describe("view components (ui)", () => {
	test("components under ui are checked, and a view may only use its own by name when they are listed", () => {
		const files: ModFiles = {
			...minimal({ ui: { statRow: "ui/stat-row.json" }, views: ["views/home.json", "views/bad.json"] }),
			"ui/stat-row.json": JSON.stringify({ params: { label: { required: true } }, body: [{ stat: { value: "1", label: "{{ label }}" } }] }),
			"views/home.json": JSON.stringify({ title: "Home", slot: "home.card", body: [{ component: { name: "statRow", with: { label: "Open" } } }, { component: { name: "jira/issueCard" } }] }),
			"views/bad.json": JSON.stringify({ title: "Bad", slot: "home.card", body: [{ component: { name: "nope" } }] }),
		};
		const checked = checkModFiles(files, parse, "demo");
		expect(checked.ui.map((u) => u.name)).toEqual(["statRow"]);
		expect(checked.problems).toEqual([{ path: "views/bad.json", message: "uses component nope, which mod.json does not list under ui" }]);
		const broken = checkModFiles({ ...minimal({ ui: { x: "ui/x.json" } }), "ui/x.json": JSON.stringify({ body: [{ stat: { label: "no value" } }] }) }, parse, "demo");
		expect(broken.problems[0]?.path).toBe("ui/x.json#body.0.stat.value");
	});
});

describe("checkModFiles: entity kinds", () => {
	const problems = (entities: unknown) => checkModFiles(minimal({ entities }), parse).problems;

	test("the components array keeps working", () => {
		expect(problems({ "demo.issue": ["Title", "Link", "Status"] })).toEqual([]);
	});
	test("a kind may be an object with its label, icon and how it is used", () => {
		const epic = { components: ["Title", "Link", "Status"], label: "Epic", icon: "flag", contextual: true, keptAs: ["link", "copy"], accepts: ["doc", "file", "demo.issue"], inPlace: "doc" };
		expect(problems({ "demo.issue": ["Title"], "demo.epic": epic })).toEqual([]);
	});
	test("an icon outside Yard's set is a problem at its path", () => {
		const found = problems({ "demo.epic": { components: ["Title"], icon: "not-an-icon" } });
		expect(found.map((p) => p.path)).toEqual(["mod.json#entities.demo.epic.icon"]);
		expect(found[0]?.message).toContain("not an icon");
	});
	test("an unknown key is a problem at its path", () => {
		const found = problems({ "demo.epic": { components: ["Title"], colour: "red" } });
		expect(found).toEqual([{ path: "mod.json#entities.demo.epic.colour", message: "unknown key colour" }]);
	});
	test("keptAs, accepts and inPlace take only what Yard knows", () => {
		const found = problems({ "demo.epic": { keptAs: ["fold"], accepts: ["nothing"], inPlace: "sideways" } }).map((p) => p.path);
		expect(found).toEqual(expect.arrayContaining(["mod.json#entities.demo.epic.keptAs.0", "mod.json#entities.demo.epic.accepts.0", "mod.json#entities.demo.epic.inPlace"]));
	});
});
