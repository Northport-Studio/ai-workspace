import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ModDetail, ModDraftDto } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import { changeModMessage, copyModFiles, makeModMessage, modChatTitle, modIdOf } from "./make-mod.ts";
import type * as DialogModule from "./make-mod-dialog.svelte.ts";
import type * as EditorModule from "./mod-editor.svelte.ts";

/*
 * Making and changing a mod in the UI: the id from a name, what the agent is asked, Make a mod (a first draft, the
 * mod's chat, the editor), and the editor's model (the newest draft under the edits, Save as draft replacing it, a
 * draft that arrives while editing). The API is faked: each call is kept, and answered from `answers` by its path.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let MakeModState: typeof DialogModule.MakeModState;
let ModEditorState: typeof EditorModule.ModEditorState;
let changesBetween: typeof EditorModule.changesBetween;
let validPath: typeof EditorModule.validPath;
beforeAll(async () => {
	({ MakeModState } = await import("./make-mod-dialog.svelte.ts"));
	({ ModEditorState, changesBetween, validPath } = await import("./mod-editor.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	answers = {};
});

const DETAIL = "GET /v1/workspaces/{ws}/mods/{mod}";
const DRAFTS = "POST /v1/workspaces/{ws}/mods/{mod}/drafts";

function draft(id: string, changes: Record<string, string | null>, status: ModDraftDto["status"] = "open"): ModDraftDto {
	return { id, modId: "payouts", status, summary: id, by: "agent:claude", byName: "claude", baseRev: 0, changes: Object.entries(changes).map(([path, after]) => ({ path, before: null, after })), newNeeds: [], problems: [], feedback: null, createdAt: "2026-12-07T10:00:00Z", decidedAt: null };
}
function detail(over: Partial<ModDetail> = {}): ModDetail {
	return { id: "payouts", name: "Payouts", description: "", by: "you", icon: null, version: "0.1.0", source: "local", home: "workspace", projectId: null, on: false, feature: null, foldedInto: null, installs: [], surfaces: [], copiedTo: null, copiedFrom: null, origin: null, openDrafts: 0, problems: [], manifest: null, files: {}, rev: 0, history: [], drafts: [], canEdit: true, canAdmin: true, ...over };
}

describe("a mod's id and what the agent is asked", () => {
	test("the id comes from the name, and nothing usable gives none", () => {
		expect(modIdOf("Stripe payouts!")).toBe("stripe-payouts");
		expect(modIdOf("Café – Menü")).toBe("cafe-menu");
		expect(modIdOf("2fa codes")).toBe("mod-2fa-codes");
		expect(modIdOf("x".repeat(60))).toHaveLength(40);
		expect(modIdOf("!!")).toBe("");
		expect(modIdOf("a")).toBe("");
	});

	test("the first message says what to build and how to hand it over as drafts", () => {
		const text = makeModMessage({ id: "payouts", name: "Payouts", what: "  Show payouts.  ", home: "user" });
		expect(text).toStartWith('Make a mod "Payouts" (id `payouts`), just for me.');
		expect(text).toContain("Show payouts.");
		expect(text).toContain("yard mod check payouts ./payouts");
		expect(text).toContain("yard mod draft payouts ./payouts");
		expect(changeModMessage("payouts", "Smaller on phones")).toStartWith("Smaller on phones\n\nThis is about the mod `payouts`.");
		expect(modChatTitle("payouts")).toBe("Mod: payouts");
	});

	test("a copy gets its own id and name, drops the feature it stood for, and renames what the old id owned", () => {
		const files = {
			"mod.json": JSON.stringify({ id: "docs", name: "Docs", feature: "docs", by: "yard", views: ["views/page.json"] }),
			"views/page.json": '{"id":"page","when":"docs.open","note":"docs-extra.open stays"}',
		};
		const out = copyModFiles(files, "docs", { id: "my-docs", name: "My docs" });
		expect(JSON.parse(out["mod.json"]!)).toEqual({ id: "my-docs", name: "My docs", views: ["views/page.json"] });
		expect(out["views/page.json"]).toBe('{"id":"page","when":"my-docs.open","note":"docs-extra.open stays"}');
		expect(copyModFiles({ "mod.json": "{ not json" }, "docs", { id: "x", name: "X" })["mod.json"]).toBe("{ not json");
	});
});

describe("Make a mod", () => {
	test("a taken id says so and starts no chat; a free one opens a first draft, starts the mod's chat with the agent and goes to the editor", async () => {
		const chats: [string, string][] = [];
		const opened: string[] = [];
		const model = new MakeModState({ workspaceId: "ws_1", startChat: async (text, title) => chats.push([text, title]), open: (id) => void opened.push(id) }, "Show payouts");
		expect(model.ready).toBe(false);
		model.name = "Checklist";
		expect(await model.make()).toBe(false);
		expect(model.error).toBeTruthy();
		expect(chats).toEqual([]);

		answers["POST /v1/workspaces/{ws}/mods"] = draft("mdd_1", { "mod.json": "{}" });
		model.name = "Stripe payouts";
		model.forWhom = "user";
		expect(model.id).toBe("stripe-payouts");
		expect(await model.make()).toBe(true);
		expect(calls.at(-1)).toMatchObject({ method: "POST", body: { id: "stripe-payouts", name: "Stripe payouts", home: "user" } });
		expect(chats[0]![1]).toBe("Mod: stripe-payouts");
		expect(chats[0]![0]).toContain("Show payouts");
		expect(opened).toEqual(["stripe-payouts"]);
	});

	test("as a project, the agent's work starts in a project and no chat; a copy sends the copied files and needs a name of its own", async () => {
		const chats: string[] = [];
		const projects: [string, string][] = [];
		const opened: string[] = [];
		const host = { workspaceId: "ws_1", startChat: async (text: string) => void chats.push(text), open: (id: string) => void opened.push(id), startProject: async (id: string, text: string) => (projects.push([id, text]), true) };
		answers["POST /v1/workspaces/{ws}/mods"] = draft("mdd_2", { "mod.json": "{}" });

		const model = new MakeModState(host, "A board of deals");
		model.name = "Deals";
		model.how = "project";
		expect(await model.make()).toBe(true);
		expect(projects[0]![0]).toBe("deals");
		expect(projects[0]![1]).toContain("A board of deals");
		expect(chats).toEqual([]);

		const copy = new MakeModState(host, "");
		copy.copyOf = { id: "docs", name: "Docs", files: { "mod.json": JSON.stringify({ id: "docs", name: "Docs", feature: "docs" }) } };
		copy.name = "Docs";
		expect(copy.ready).toBe(false);
		copy.name = "Team docs";
		expect(copy.ready).toBe(true);
		expect(await copy.make()).toBe(true);
		const body = calls.at(-1)!.body as { id: string; files: Record<string, string> };
		expect(body.id).toBe("team-docs");
		expect(JSON.parse(body.files["mod.json"]!)).toEqual({ id: "team-docs", name: "Team docs" });
		expect(chats).toEqual([]);
		expect(opened).toEqual(["team-docs"]);
	});
});

describe("the mod editor", () => {
	const toasts: string[] = [];
	const make = () => new ModEditorState({ workspaceId: "ws_1", modId: "payouts", toast: (text) => void toasts.push(text) });

	test("what a draft changes, and which paths a mod may have", () => {
		expect(changesBetween({ a: "1", b: "2" }, { a: "1", b: "3", c: "4" })).toEqual({ b: "3", c: "4" });
		expect(changesBetween({ a: "1" }, {})).toEqual({ a: null });
		expect(validPath("views/card.yaml")).toBe(true);
		for (const bad of ["", "/abs", "../up", "a//b", "a/./b", "semi;colon"]) expect(validPath(bad)).toBe(false);
	});

	test("shows the newest draft over the mod's files, and saving replaces it with a draft of all the changes", async () => {
		answers[DETAIL] = detail({ rev: 2, files: { "mod.json": "{}", "rules.md": "old" }, drafts: [draft("mdd_2", { "rules.md": "agent's" }), draft("mdd_1", { "rules.md": "first" }, "rejected")] });
		const editor = make();
		await editor.load();
		expect(editor.draft?.id).toBe("mdd_2");
		expect(editor.paths).toEqual(["mod.json", "rules.md"]);
		expect(editor.files["rules.md"]).toBe("agent's");
		expect(editor.dirty).toBe(false);

		editor.select("rules.md");
		editor.edit("mine");
		expect(editor.add("views/card.yaml")).toBe(true);
		expect(editor.add("../nope")).toBe(false);
		expect(editor.changed).toEqual(["rules.md", "views/card.yaml"]);

		answers[DRAFTS] = draft("mdd_3", {});
		expect(await editor.save()).toBe(true);
		const sent = calls.find((c) => c.method === "POST")!;
		expect(sent.body).toMatchObject({ files: { "rules.md": "mine", "views/card.yaml": "" }, baseRev: 2, replaces: "mdd_2" });
		expect((sent.body as { summary: string }).summary).toContain("Edited by hand");
	});

	test("a mod being made has only its draft; its save sends no rev", async () => {
		answers[DETAIL] = detail({ pending: true, drafts: [draft("mdd_1", { "mod.json": '{"id":"payouts"}', "rules.md": "r" })] });
		const editor = make();
		await editor.load();
		expect(editor.pending).toBe(true);
		expect(editor.open).toBe("mod.json");
		editor.remove("rules.md");
		answers[DRAFTS] = draft("mdd_2", {});
		await editor.save();
		const body = calls.find((c) => c.method === "POST")!.body as Record<string, unknown>;
		expect(body.baseRev).toBeUndefined();
		expect(body).toMatchObject({ replaces: "mdd_1", files: { "mod.json": '{"id":"payouts"}', "rules.md": null } });
	});

	test("a draft that arrives while editing keeps the edits and says so", async () => {
		answers[DETAIL] = detail({ files: { "rules.md": "old" } });
		const editor = make();
		await editor.load();
		editor.select("rules.md");
		editor.edit("mine");
		answers[DETAIL] = detail({ files: { "rules.md": "old" }, drafts: [draft("mdd_9", { "rules.md": "agent's" })] });
		await editor.load();
		expect(editor.newer).toBe(true);
		expect(editor.files["rules.md"]).toBe("mine");
		editor.discard();
		await Promise.resolve();
		await new Promise((r) => setTimeout(r, 0));
		expect(editor.newer).toBe(false);
		expect(editor.files["rules.md"]).toBe("agent's");
	});
});
