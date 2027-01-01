import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ModDetail, ModSetupDto } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import type * as EditorModule from "../mod-editor.svelte.ts";
import type * as WorkbenchModule from "./mod-workbench.svelte.ts";
import { declaredEvents, fileTree, foldersOf, keyNeeds, manifestOf, previewViews, withKeyScope } from "./workbench.ts";

/*
 * The mod editor's right column: the views it previews from the edited files, the bus events its files declare, its
 * keys with whose key each is (a change edits mod.json), and Install's target. The API is faked by path.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let ModEditorState: typeof EditorModule.ModEditorState;
let ModWorkbenchState: typeof WorkbenchModule.ModWorkbenchState;
beforeAll(async () => {
	({ ModEditorState } = await import("../mod-editor.svelte.ts"));
	({ ModWorkbenchState } = await import("./mod-workbench.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	answers = {};
});

const manifest = {
	id: "payouts",
	name: "Payouts",
	version: "0.1.0",
	views: ["views/card.json", "views/list.yaml"],
	needs: ["secret: STRIPE_KEY org", "secret: STRIPE_USER person", "network: api.stripe.com"],
	actions: { "payouts.lookup": { steps: "steps/lookup.yaml", on: ["project.ready"] } },
	systems: { sync: { steps: "steps/sync.yaml", on: ["webhook", "every 10 min"] } },
};
const card = { title: "Payout", slot: "chat.card", body: [{ text: "Paid out" }] };
const files = { "mod.json": JSON.stringify(manifest, null, "\t"), "views/card.json": JSON.stringify(card), "views/list.yaml": "title: List\n" };

describe("what the right column reads from the files", () => {
	test("the manifest (null while it does not parse), and the events its actions and systems run on", () => {
		expect(manifestOf(files)?.id).toBe("payouts");
		expect(manifestOf({ "mod.json": "{ nope" })).toBeNull();
		expect(declaredEvents(files)).toEqual([
			{ event: "project.ready", runs: "action payouts.lookup" },
			{ event: "webhook", runs: "system sync" },
			{ event: "every 10 min", runs: "system sync" },
		]);
	});

	test("JSON views are drawn from the edits; YAML ones are named; a missing file is a problem", () => {
		const out = previewViews({ ...files, "mod.json": JSON.stringify({ ...manifest, views: [...manifest.views, "views/gone.json"] }) });
		expect(out[0]).toMatchObject({ path: "views/card.json", view: { title: "Payout", slots: ["chat.card"] } });
		expect(out[1]).toEqual({ path: "views/list.yaml", yaml: true });
		expect(out[2]).toMatchObject({ path: "views/gone.json", problem: expect.stringContaining("no such file") });
	});

	test("its keys and whose each is; a change rewrites only that need", () => {
		expect(keyNeeds(files)).toEqual([
			{ name: "STRIPE_KEY", scope: "org" },
			{ name: "STRIPE_USER", scope: "person" },
		]);
		const next = withKeyScope(files["mod.json"], "STRIPE_KEY", "member-optional")!;
		expect(next).toBe(files["mod.json"].replace('"secret: STRIPE_KEY org"', '"secret: STRIPE_KEY member-optional"'));
		expect(withKeyScope(files["mod.json"], "NOPE", "org")).toBeNull();
		expect(withKeyScope("{", "STRIPE_KEY", "org")).toBeNull();
	});
});

const detail = (over: Partial<ModDetail> = {}): ModDetail => ({ id: "payouts", name: "Payouts", description: "", by: "you", icon: null, version: "0.1.0", source: "local", home: "workspace", projectId: null, on: false, feature: null, foldedInto: null, installs: [], surfaces: [], copiedTo: null, copiedFrom: null, origin: null, openDrafts: 0, problems: [], manifest, files, rev: 1, history: [], drafts: [], canEdit: true, canAdmin: true, ...over });
const setup: ModSetupDto = { steps: [], networks: [], rateLimitedUntil: null, problems: [], oauth: [], secrets: [{ name: "STRIPE_KEY", scope: "org", forOrg: true, forMe: false, ready: true, setupStep: null }] };

async function made(over: Partial<ModDetail> = {}, orgAdmin = true) {
	answers["GET /v1/workspaces/{ws}/mods/{mod}"] = detail(over);
	answers["GET /v1/workspaces/{ws}/mods/{mod}/setup"] = setup;
	const toasts: string[] = [];
	const editor = new ModEditorState({ workspaceId: "w1", modId: "payouts", toast: (t) => toasts.push(t) });
	await editor.load();
	const bench = new ModWorkbenchState({ workspaceId: "w1", modId: "payouts", editor, orgAdmin, toast: (t) => toasts.push(t), approvedViews: () => [{ title: "List", slots: ["pane.tab"], needs: [], data: {}, body: [] }], now: () => new Date(2026, 0, 1, 14, 2, 11) });
	await bench.load();
	return { editor, bench, toasts };
}

describe("the workbench", () => {
	test("the preview: the edited JSON view, then the approved YAML ones", async () => {
		const { bench } = await made();
		expect(bench.preview.map((p) => ("view" in p ? [p.view.title, p.approved] : p.problem))).toEqual([
			["Payout", false],
			["List", true],
		]);
	});

	test("a key's status, its value set for the org or for me, and changing whose it is edits mod.json (a draft to save)", async () => {
		const { bench, editor } = await made();
		expect(bench.keyStatus(bench.keys[0]!)).toBe("set for the org · nobody can read it");
		answers["PUT /v1/workspaces/{ws}/mods/{mod}/secrets/{name}"] = setup;
		bench.type("STRIPE_USER", " tok ");
		await bench.saveKey(bench.keys[1]!);
		expect(calls.at(-1)).toMatchObject({ method: "PUT", body: { scope: "person", value: "tok" } });
		bench.setScope("STRIPE_USER", "org");
		expect(editor.changed).toEqual(["mod.json"]);
		expect(bench.keys[1]).toEqual({ name: "STRIPE_USER", scope: "org" });
	});

	test("the bus log keeps this mod's events", async () => {
		const { bench } = await made();
		bench.record({ name: "mods.changed", payload: { modId: "other" } });
		bench.record({ name: "mod.kv.changed", payload: { modId: "payouts", key: "seen", scope: "member", projectId: null } });
		expect(bench.log).toEqual([{ at: "14:02:11", event: "mod.kv.changed", text: "key: seen · scope: member" }]);
	});

	test("Install: for the org (an admin), the workspace otherwise; a mod being made waits for approval", async () => {
		const { bench } = await made();
		expect(bench.target).toBe("org");
		answers["PUT /v1/workspaces/{ws}/mods/{mod}/enabled"] = detail();
		await bench.install();
		expect(calls.find((c) => c.path.endsWith("/enabled"))?.body).toEqual({ scope: "org", enabled: true, withNeeded: true });

		const notAdmin = await made({}, false);
		expect(notAdmin.bench.target).toBe("workspace");
		const pending = await made({ pending: true, files: {}, drafts: [] });
		expect(pending.bench.installBlocked).toContain("Approve its draft first");
	});

	test("installed where it is on", async () => {
		const { bench } = await made({ installs: [{ scope: "org", scopeId: "o1", enabled: true, version: "0.1.0", settings: null }] });
		expect(bench.installed).toBe(true);
		bench.target = "user";
		expect(bench.installed).toBe(false);
	});
});

describe("the files tree", () => {
	test("mod.json first, then folders, then files; a folder's id ends in /", () => {
		const tree = fileTree(["views/list.yaml", "README.md", "mod.json", "views/cards/a.json", "actions/move.yaml"]);
		expect(tree.map((n) => n.id)).toEqual(["mod.json", "actions/", "views/", "README.md"]);
		expect(tree[0]).toEqual({ id: "mod.json", label: "mod.json", icon: "file-json" });
		expect(tree[2]!.children!.map((n) => n.id)).toEqual(["views/cards/", "views/list.yaml"]);
		expect(tree[2]!.children![0]!.children).toEqual([{ id: "views/cards/a.json", label: "a.json", icon: "file-json" }]);
		expect(tree[3]!.icon).toBe("file-text");
	});

	test("foldersOf names every folder that holds a path", () => {
		expect(foldersOf("views/cards/a.json")).toEqual(["views/", "views/cards/"]);
		expect(foldersOf("mod.json")).toEqual([]);
		expect(foldersOf(null)).toEqual([]);
	});
});
