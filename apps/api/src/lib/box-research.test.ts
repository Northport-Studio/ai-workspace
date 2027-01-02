/**
 * `yard research …` in a box (`box.call` ops `research.*`, wave 17): search and list what the box's project may use,
 * show (records a use with the turn), file new research, revise it (a new version), cite it, share it and add an
 * example (the runner's `objects.create` / `objects.import` faked). The runner's doc rooms are in-memory documents.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { BoxCliOp, OBJECTS_FEATURE, OBJECTS_IMPORT_FEATURE } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { object, research, researchExample, researchShare, researchUse } from "../db/schema/index.ts";
import { caps, createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";
import { setFeature } from "./feature-switch.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
let shop: string;
let api: string;
let runnerId: string;
let cli: BoxCli;
const ydocs = new Map<string, Y.Doc>();
const docOf = (id: string) => {
	if (!ydocs.has(id)) ydocs.set(id, new Y.Doc());
	return ydocs.get(id)!;
};
const calls: { method: string; params: Record<string, unknown> }[] = [];
let importFails = false;

type Answer = { ok: true; data: Record<string, any> } | { ok: false; code: string; error: string };
/** A request from the box of project `projectId` (its own box: no container), as `box.call` runs it. */
function call(request: Record<string, unknown>, opts: { who?: TestUser; projectId?: string } = {}): Promise<Answer> {
	const who = opts.who ?? alex;
	const workspaceId = opts.projectId ?? shop;
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId, container: null, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId, container: null, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}
const codeOf = (a: Answer) => (a.ok ? null : a.code);

const SHADOWS = {
	op: "research.new",
	title: "Cascaded shadow maps",
	layer: "topic",
	category: "Rendering/Shadows",
	tags: ["shadows"],
	summary: "Split the view frustum and give each split its own shadow map.",
	markdown: "Shadow maps cast shadows in real time [1].\n\n## Details\n\n### Cascades\n\nSplit the frustum into 3–4 cascades.",
	sources: [{ title: "GPU Gems 3, ch. 10", url: "https://developer.nvidia.com/gpugems/gpugems3" }],
};

beforeAll(async () => {
	t = await createTestApp();
	const { links, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	runnerId = await t.addRunner(orgId);
	shop = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId, key: "SHOP" });
	api = await t.addWorkspace(orgId, alex, { slug: "api", name: "API", runnerId, key: "API" });
	expect((await alex.put(`/v1/workspaces/${shop}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);

	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => ({ ...caps, features: [OBJECTS_FEATURE, OBJECTS_IMPORT_FEATURE] });
	links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		if (method === "objects.create") return { id: `obj-${calls.length}`, path: `.yard/research/examples/x${calls.length}.yexample`, title: params.title };
		if (method === "objects.import") {
			if (importFails) throw Object.assign(new Error("No folder demos/missing in the project."), { code: "not_found" });
			return { files: 2 };
		}
		return { ok: true };
	}) as never;
	rooms.read = (async (id: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(id))) as never;
	rooms.edit = (async (id: string, _runner: string, edit: (doc: Y.Doc) => unknown) => edit(docOf(id))) as never;
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("yard research in a box", () => {
	let csm: string;

	test("new: files research in the box's project, by the agent, with its sources; a viewer cannot", async () => {
		const made = await call(SHADOWS);
		expect(made.ok && made.data.research).toMatchObject({ title: "Cascaded shadow maps", layer: "topic", category: "Rendering/Shadows", version: 1, via: "own" });
		csm = made.ok ? made.data.research.id : "";
		const [row] = await t.deps.db.select().from(research).where(eq(research.id, csm));
		expect(row).toMatchObject({ homeProjectId: shop, scope: "project", madeBy: "agent", tags: ["shadows"] });

		// A title and the text are enough; the category is one the library has, and an update can file it elsewhere.
		const bare = await call({ op: "research.new", title: "Shadows on a budget", markdown: "Short." });
		expect(bare.ok && bare.data.research).toMatchObject({ layer: "topic", category: "Rendering/Shadows" });
		const moved = await call({ op: "research.update", ref: bare.ok ? bare.data.research.id : "", markdown: "Short.", category: "Performance" });
		expect(moved.ok && moved.data.research).toMatchObject({ category: "Performance", version: 2 });
		await t.deps.db.delete(research).where(eq(research.id, bare.ok ? bare.data.research.id : ""));

		expect(codeOf(await call({ ...SHADOWS, title: "Nope" }, { who: hannah }))).toBe("forbidden");
		expect(() => BoxCliOp.parse({ ...SHADOWS, layer: "shallow" })).toThrow();
	});

	test("search and list: own research by word; list is the project's own unless --scope says; uncitable research of others is left out", async () => {
		const found = await call({ op: "research.search", query: "frustum" });
		expect(found.ok && found.data.research.map((r: { id: string }) => r.id)).toEqual([csm]);
		const deep = await call({ op: "research.search", query: "frustum", layer: "deep" });
		expect(deep.ok && deep.data.research).toEqual([]);

		// Research of api, shared with shop: one agents may cite, one they may not.
		const open = await call({ ...SHADOWS, title: "Shadow acne bias", tags: ["bias"] }, { projectId: api });
		const kept = await call({ ...SHADOWS, title: "Shadow acne private", tags: ["bias"] }, { projectId: api });
		const openId = open.ok ? open.data.research.id : "";
		const keptId = kept.ok ? kept.data.research.id : "";
		expect((await alex.put(`/v1/research/${openId}/share`, { scope: "projects", projects: [{ projectId: shop }] })).status).toBe(200);
		expect((await alex.put(`/v1/research/${keptId}/share`, { scope: "projects", projects: [{ projectId: shop }], agentsCanCite: false })).status).toBe(200);

		const mine = await call({ op: "research.list" });
		expect(mine.ok && mine.data.research.map((r: { id: string }) => r.id)).toEqual([csm]);
		const shared = await call({ op: "research.list", scope: "shared" });
		expect(shared.ok && shared.data.research.map((r: { id: string; via: string }) => [r.id, r.via]).sort()).toEqual([[csm, "own"], [openId, "shared"]].sort());
		const acne = await call({ op: "research.search", query: "acne" });
		expect(acne.ok && acne.data.research.map((r: { id: string }) => r.id)).toEqual([openId]);
		// In its own project it is the agent's to cite.
		const home = await call({ op: "research.search", query: "acne" }, { projectId: api });
		expect(home.ok && home.data.research).toHaveLength(2);
	});

	test("show: the doc and its numbered sources, recorded as used by the turn; overview is the headings; by title too", async () => {
		const shown = await call({ op: "research.show", ref: csm });
		expect(shown.ok && shown.data).toMatchObject({ research: { id: csm, version: 1 }, sources: [{ n: 1, title: "GPU Gems 3, ch. 10" }], pinnedVersion: null, newerVersion: false });
		expect(shown.ok && shown.data.markdown).toContain("Split the frustum into 3–4 cascades.");
		const [use] = await t.deps.db.select().from(researchUse).where(eq(researchUse.id, shown.ok ? shown.data.useId : ""));
		expect(use).toMatchObject({ researchId: csm, projectId: shop, runId: "turn-1", version: 1 });

		const overview = await call({ op: "research.show", ref: "cascaded shadow", depth: "overview" });
		expect(overview.ok && overview.data.research.id).toBe(csm);
		expect(overview.ok && overview.data.markdown).not.toContain("cascades.");
		expect(overview.ok && overview.data.markdown).toContain("### Cascades");

		expect(codeOf(await call({ op: "research.show", ref: "nothing like it" }))).toBe("research_not_found");
		expect(codeOf(await call({ op: "research.show", ref: "Shadow acne" }, { projectId: api }))).toBe("ambiguous");
	});

	test("update: a new version, its sources replaced; a viewer cannot change it", async () => {
		const next = await call({ op: "research.update", ref: csm, markdown: "Shadow maps, revised [1] [2].", sources: [{ title: "Real-Time Rendering, ch. 7" }, { title: "MJP blog", url: "https://therealmjp.github.io" }] });
		expect(next.ok && next.data.research).toMatchObject({ id: csm, version: 2 });
		const shown = await call({ op: "research.show", ref: csm });
		expect(shown.ok && shown.data.sources.map((s: { n: number; title: string }) => [s.n, s.title])).toEqual([
			[1, "Real-Time Rendering, ch. 7"],
			[2, "MJP blog"],
		]);
		expect(shown.ok && shown.data.markdown).toContain("revised");

		expect(codeOf(await call({ op: "research.update", ref: csm, markdown: "x" }, { who: hannah }))).toBe("forbidden");
		const [row] = await t.deps.db.select({ version: research.version }).from(research).where(eq(research.id, csm));
		expect(row?.version).toBe(2);
	});

	test("cite: a use for an item of the org or a file of the project", async () => {
		const asked = await json<{ id: string; key: string }>(await alex.post(`/v1/projects/${shop}/items`, { title: "Shadow LOD" }));
		const forItem = await call({ op: "research.cite", ref: csm, item: asked.key });
		expect(forItem.ok && forItem.data.research).toBe(csm);
		const [obj] = await t.deps.db.select().from(object).where(eq(object.id, forItem.ok ? forItem.data.objectId : ""));
		expect(obj).toMatchObject({ kind: "item", refId: asked.id });
		const [use] = await t.deps.db.select().from(researchUse).where(eq(researchUse.id, forItem.ok ? forItem.data.useId : ""));
		expect(use).toMatchObject({ runId: "turn-1", version: 2, objectId: obj!.id });

		const forFile = await call({ op: "research.cite", ref: csm, file: "./src/shadows.ts" });
		const [file] = await t.deps.db.select().from(object).where(eq(object.id, forFile.ok ? forFile.data.objectId : ""));
		expect(file).toMatchObject({ kind: "file", refId: "src/shadows.ts", projectId: shop });
		expect(codeOf(await call({ op: "research.cite", ref: csm, item: "NOPE-9" }))).toBe("item_not_found");
	});

	test("share: with projects by name, pinned; an unknown project is not found; org needs a move; a viewer cannot", async () => {
		const shared = await call({ op: "research.share", ref: csm, scope: "projects", projects: ["api"], pinned: true });
		expect(shared.ok && shared.data).toEqual({ research: csm, scope: "projects", projects: 1 });
		const [share] = await t.deps.db.select().from(researchShare).where(eq(researchShare.researchId, csm));
		expect(share).toMatchObject({ projectId: api, versionMode: "pinned", pinnedVersion: 2 });
		const seen = await call({ op: "research.show", ref: csm }, { projectId: api });
		expect(seen.ok && seen.data).toMatchObject({ research: { via: "shared" }, pinnedVersion: 2, newerVersion: false });

		expect(codeOf(await call({ op: "research.share", ref: csm, scope: "projects", projects: ["nowhere"] }))).toBe("project_not_found");
		expect(codeOf(await call({ op: "research.share", ref: csm, scope: "org" }))).toBe("move_to_org");
		expect(codeOf(await call({ op: "research.share", ref: csm, scope: "project" }, { who: hannah }))).toBe("forbidden");
	});

	test("example add: a bundle made and the project's folder imported into it; a failed import is marked failed", async () => {
		calls.length = 0;
		const params = { cascades: { value: 4, min: 1, max: 8 } };
		const made = await call({ op: "research.example.add", ref: csm, kind: "web", title: "CSM demo", dir: "./demos/csm/", entry: "index.html", params, citations: [1] });
		expect(made.ok && made.data.example).toMatchObject({ researchId: csm, kind: "web", title: "CSM demo", status: "ready", projectId: shop });
		expect(calls.map((c) => c.method)).toEqual(["objects.create", "objects.import"]);
		expect(calls[0]!.params).toMatchObject({ workspaceId: shop, kind: "example", title: "CSM demo", identity: { research: csm, kind: "web", entry: "index.html", params, citations: [1], madeBy: { run: "turn-1" } } });
		expect(calls[1]!.params).toMatchObject({ workspaceId: shop, fromWorkspaceId: shop, from: "demos/csm", bundle: expect.stringContaining(".yexample") });

		importFails = true;
		const failed = await call({ op: "research.example.add", ref: csm, kind: "scene", title: "Missing", dir: "demos/missing" });
		importFails = false;
		expect(codeOf(failed)).toBe("folder_not_found");
		const [row] = await t.deps.db.select().from(researchExample).where(eq(researchExample.title, "Missing"));
		expect(row?.status).toBe("failed");

		// A bad example.json is said for what it is; a viewer cannot add examples.
		const bad = await call({ op: "research.example.add", ref: csm, kind: "web", title: "Bad", dir: "demos/x", params: { cascades: 4 } });
		expect(bad.ok ? null : [bad.code, bad.error]).toEqual(["invalid_request", expect.stringContaining("params.cascades")]);
		expect(codeOf(await call({ op: "research.example.add", ref: csm, kind: "web", title: "Nope", dir: "demos/x" }, { who: hannah }))).toBe("forbidden");
	});

	test("the research feature turned off refuses the ops", async () => {
		await setFeature(t.deps.db, { orgId, feature: "research", project: shop, enabled: false, by: alex.id });
		expect(codeOf(await call({ op: "research.search", query: "shadow" }))).toBe("feature_off");
		await setFeature(t.deps.db, { orgId, feature: "research", project: shop, enabled: null, by: alex.id });
		expect((await call({ op: "research.search", query: "shadow" })).ok).toBe(true);
	});
});
