/**
 * The research library (steps 58–59): filing research, what each project of the org sees of it (own, shared, org),
 * versions a share is pinned to, moving research to the org's library project, and asking an agent for research.
 * The runner is stood in for by in-memory documents (`rooms.read` / `rooms.edit`) and a `links.call` that answers.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { MoveToOrgResult, OrgResearch, Research, ResearchDetail, ResearchExampleDetail, ResearchAskResult, ResearchList } from "@yard/shared/contract";
import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { getDoc } from "@yard/shared/canvas";
import * as Y from "yjs";
import { chat, chatMessage, chatQueue, item, object, project, research, searchDocument } from "../db/schema/index.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let olga: TestUser;
let orgId: string;
let shop: string;
let api: string;
let docs: string;
let other: string;
const calls: string[] = [];
const ydocs = new Map<string, Y.Doc>();
const docOf = (id: string) => {
	if (!ydocs.has(id)) ydocs.set(id, new Y.Doc());
	return ydocs.get(id)!;
};

const SHADOWS = {
	title: "Cascaded shadow maps",
	summary: "Split the view frustum and give each split its own shadow map.",
	layer: "topic",
	category: "Rendering/Shadows",
	tags: ["shadows", "csm"],
	markdown: "# Cascaded shadow maps\n\n## Splits\n\nUse a practical split scheme.",
	sources: [{ title: "GPU Gems 3, ch. 10", url: "https://developer.nvidia.com/gpugems/gpugems3" }],
};

const listOf = async (who: TestUser, projectId: string, query = "") => {
	const res = await who.get(`/v1/projects/${projectId}/research${query}`);
	expect(res.status).toBe(200);
	return json<ResearchList>(res);
};
const create = async (who: TestUser, projectId: string, body: Record<string, unknown> = SHADOWS) => {
	const res = await who.post(`/v1/projects/${projectId}/research`, body);
	expect(res.status).toBe(200);
	return json<ResearchDetail>(res);
};

/** From here on an agent can answer: the scripted one. */
const signIn = () => {
	(t.deps.env as { YARD_ENABLE_FAKE_AGENT: boolean }).YARD_ENABLE_FAKE_AGENT = true;
};

beforeAll(async () => {
	t = await createTestApp();
	const { links, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	vic = await t.addMember(alex, orgId, "vic@northport.dev", "Vic Member");
	const runnerId = await t.addRunner(orgId);
	shop = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
	api = await t.addWorkspace(orgId, alex, { slug: "api", name: "API", runnerId });
	docs = await t.addWorkspace(orgId, alex, { slug: "docs", name: "Docs", runnerId });

	olga = await t.signUp("olga@elsewhere.dev", "Olga Other");
	const otherOrg = await t.createOrg(olga, "Elsewhere");
	other = await t.addWorkspace(otherOrg, olga, { slug: "other", name: "Other", runnerId: await t.addRunner(otherOrg, { name: "box-02", tokenHash: "h-box-02" }) });

	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string) => {
		calls.push(method);
		if (method === "objects.create") return { path: ".yard/research/examples/x.yexample", identity: {} };
		return { ok: true };
	}) as never;
	rooms.read = (async (id: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(id))) as never;
	rooms.edit = (async (id: string, _runner: string, edit: (doc: Y.Doc) => unknown) => edit(docOf(id))) as never;
});

afterAll(() => t.close());

describe("research library", () => {
	test("filing research: a doc with its sources, an object and a search entry, listed as the project's own", async () => {
		const made = await create(alex, shop);
		expect(made).toMatchObject({ title: SHADOWS.title, layer: "topic", category: "Rendering/Shadows", scope: "project", version: 1, stale: false, homeProjectId: shop });
		expect(made.markdown).toContain("Use a practical split scheme.");
		expect(made.sources.map((s) => s.title)).toEqual(["GPU Gems 3, ch. 10"]);
		expect(made.objectId).toBeTruthy();

		const [entry] = await t.deps.db.select().from(searchDocument).where(and(eq(searchDocument.workspaceId, shop), eq(searchDocument.entityKey, `research:${made.id}`)));
		expect(entry?.title).toBe(SHADOWS.title);

		const list = await listOf(alex, shop);
		expect(list.research.map((r) => [r.title, r.via])).toEqual([[SHADOWS.title, "own"]]);
		expect(list.counts.total).toBe(1);
		expect(list.research[0]).toMatchObject({ sourceCount: 1, sharedWith: [] });
		expect(made).toMatchObject({ sourceCount: 1, sharedWith: [] });
		expect((await listOf(alex, shop, "?q=frustum")).research).toHaveLength(1);
		expect((await listOf(alex, shop, "?layer=deep")).research).toHaveLength(0);
	});

	test("sharing across projects: the projects named see it as shared, the others do not", async () => {
		const made = await create(alex, shop, { ...SHADOWS, title: "Shadow acne", tags: ["shadows"] });
		expect((await listOf(alex, api)).research.some((r) => r.id === made.id)).toBe(false);

		const res = await alex.put(`/v1/research/${made.id}/share`, { scope: "projects", projects: [{ projectId: api }] });
		expect(res.status).toBe(200);
		expect((await json<ResearchDetail>(res)).shares.map((s) => s.project.id)).toEqual([api]);

		const seen = (await listOf(alex, api)).research.find((r) => r.id === made.id);
		expect(seen?.via).toBe("shared");
		expect(seen?.sharedWith).toMatchObject([{ project: { id: api, name: "API" }, versionMode: "latest", pinnedVersion: null }]);
		expect(seen?.sourceCount).toBe(1);
		const home = (await listOf(alex, shop)).research.find((r) => r.id === made.id);
		expect(home?.sharedWith.map((s) => s.project.name)).toEqual(["API"]);
		expect((await listOf(alex, api, "?scope=mine")).research.some((r) => r.id === made.id)).toBe(false);
		expect((await listOf(alex, docs)).research.some((r) => r.id === made.id)).toBe(false);

		// Shared with a project of another org: refused as not found.
		expect((await alex.put(`/v1/research/${made.id}/share`, { scope: "projects", projects: [{ projectId: other }] })).status).toBe(404);
	});

	test("another org's research, project and library answer 404", async () => {
		const made = await create(alex, shop, { ...SHADOWS, title: "Contact hardening" });
		expect((await olga.get(`/v1/research/${made.id}`)).status).toBe(404);
		expect((await olga.patch(`/v1/research/${made.id}`, { tags: ["x"] })).status).toBe(404);
		expect((await olga.put(`/v1/research/${made.id}/share`, { scope: "project" })).status).toBe(404);
		expect((await olga.post(`/v1/research/${made.id}/move-to-org`)).status).toBe(404);
		expect((await olga.get(`/v1/projects/${shop}/research`)).status).toBe(404);
		expect((await olga.get(`/v1/orgs/${orgId}/research`)).status).toBe(404);
		// Recording a use in a project of another org.
		expect((await alex.post(`/v1/research/${made.id}/uses`, { projectId: other })).status).toBe(404);
	});

	test("pinned vs latest: a pinned share keeps its version and hears of a newer one; latest moves on", async () => {
		const made = await create(alex, shop, { ...SHADOWS, title: "Variance shadow maps" });
		const shared = await alex.put(`/v1/research/${made.id}/share`, {
			scope: "projects",
			projects: [
				{ projectId: api, versionMode: "pinned" },
				{ projectId: docs, versionMode: "latest" },
			],
		});
		expect(shared.status).toBe(200);

		const revised = await alex.patch(`/v1/research/${made.id}`, { markdown: "# Variance shadow maps\n\nLight bleeding fixes.", newVersion: true });
		expect(revised.status).toBe(200);
		expect((await json<ResearchDetail>(revised)).version).toBe(2);

		const pinned = (await listOf(alex, api)).research.find((r) => r.id === made.id) as Research;
		expect(pinned).toMatchObject({ via: "shared", version: 2, pinnedVersion: 1, newerVersion: true });
		const latest = (await listOf(alex, docs)).research.find((r) => r.id === made.id) as Research;
		expect(latest.via).toBe("shared");
		expect(latest.pinnedVersion ?? null).toBeNull();
		expect(latest.newerVersion ?? false).toBe(false);

		// A use recorded from the pinned project is of the version it sees.
		const use = await alex.post(`/v1/research/${made.id}/uses`, { projectId: api });
		expect(use.status).toBe(200);
		const detail = await json<ResearchDetail>(await alex.get(`/v1/research/${made.id}`));
		expect(detail.recentUses[0]).toMatchObject({ version: 1 });
	});

	test("move to org: it lives in the hidden library project, keeps where it was made, and every project sees it", async () => {
		const made = await create(alex, shop, { ...SHADOWS, title: "Shadow map filtering" });
		const res = await alex.post(`/v1/research/${made.id}/move-to-org`);
		expect(res.status).toBe(200);
		const moved = await json<MoveToOrgResult>(res);
		expect(moved.research).toMatchObject({ scope: "org", homeProjectId: moved.libraryProjectId, via: "org" });
		expect(moved.research.madeIn?.id).toBe(shop);

		const [library] = await t.deps.db.select().from(project).where(eq(project.id, moved.libraryProjectId));
		expect(library?.kind).toBe("library");
		const [row] = await t.deps.db.select().from(research).where(eq(research.id, made.id));
		expect(row?.madeInProjectId).toBe(shop);
		// The search entry moved with it.
		expect(await t.deps.db.select().from(searchDocument).where(eq(searchDocument.entityKey, `research:${made.id}`))).toHaveLength(1);
		const [entry] = await t.deps.db.select().from(searchDocument).where(eq(searchDocument.entityKey, `research:${made.id}`));
		expect(entry?.workspaceId).toBe(moved.libraryProjectId);
		// The doc is an object of the project it lives in: the new one in the library; the old one stays, archived, in its project.
		const docObject = async (docId: string) => (await t.deps.db.select().from(object).where(and(eq(object.kind, "doc"), eq(object.refId, docId))))[0];
		expect(await docObject(made.docId)).toMatchObject({ projectId: shop, title: "Shadow map filtering" });
		expect(await docObject(row!.docId)).toMatchObject({ projectId: moved.libraryProjectId, title: "Shadow map filtering", deletedAt: null, archivedAt: null });
		// The old doc is archived, not deleted: out of the project's lists, saying where it went.
		expect((await docObject(made.docId))?.archivedAt).toBeInstanceOf(Date);
		expect((await docObject(made.docId))?.deletedAt).toBeNull();
		const oldMeta = [...ydocs.values()].map((d) => getDoc(d, made.docId)).find(Boolean);
		expect(oldMeta).toMatchObject({ archived: true, movedTo: { id: row!.docId, projectId: moved.libraryProjectId } });

		// The project's objects list keeps it (its link still opens), flagged archived with where it went; a runner too
		// old to say whether a bundle is archived does not bring it back.
		{
			const { links } = t.deps;
			const before = { call: links.call, capabilities: links.capabilities };
			const oldBundle = { kind: "doc", path: ".yard/docs/shadow-map-filtering.ydoc", name: "shadow-map-filtering.ydoc", stem: "shadow-map-filtering", title: "Shadow map filtering", madeBy: null, id: made.docId, mtimeMs: 1, broken: false };
			const plain = { kind: "doc", path: ".yard/docs/plain.ydoc", name: "plain.ydoc", stem: "plain", title: "Plain", madeBy: null, id: "doc_plain0001", mtimeMs: 1, broken: false };
			let bundles: unknown[] = [];
			links.capabilities = () => ({ features: [OBJECTS_FEATURE] }) as never;
			links.call = (async (_runner: string, method: string) => (method === "objects.list" ? { bundles, truncated: false } : { ok: true })) as never;
			try {
				const listed = async () => (await json<{ objects: { refId: string; archived: boolean; movedTo: unknown }[] }>(await alex.get(`/v1/projects/${shop}/objects?kind=doc`))).objects;
				bundles = [{ ...oldBundle, archived: true, movedTo: { id: row!.docId, projectId: moved.libraryProjectId } }, { ...plain, archived: false, movedTo: null }];
				expect(await listed()).toEqual([
					expect.objectContaining({ refId: made.docId, archived: true, movedTo: { id: row!.docId, projectId: moved.libraryProjectId } }),
					expect.objectContaining({ refId: "doc_plain0001", archived: false, movedTo: null }),
				]);
				bundles = [oldBundle, plain];
				expect((await listed()).map((o) => o.archived)).toEqual([true, false]);
				// The project home's doc count and recent docs leave it out.
				const home = JSON.stringify(await json(await alex.get(`/v1/projects/${shop}/home`)));
				expect(home).toContain("Plain");
				expect(home).not.toContain("Shadow map filtering");
				// Unarchived on the runner: listed again.
				bundles = [{ ...oldBundle, archived: false, movedTo: null }];
				expect((await listed()).map((o) => o.archived)).toEqual([false]);
				await t.deps.db.update(object).set({ archivedAt: new Date() }).where(and(eq(object.kind, "doc"), eq(object.refId, made.docId)));
			} finally {
				links.call = before.call;
				links.capabilities = before.capabilities;
			}
		}

		for (const p of [shop, api, docs]) expect((await listOf(vic, p)).research.find((r) => r.id === made.id)?.via).toBe("org");
		expect((await alex.post(`/v1/research/${made.id}/move-to-org`)).status).toBe(409);

		// The library project stays out of the project lists.
		const projects = JSON.stringify(await json(await alex.get(`/v1/orgs/${orgId}/projects`)));
		expect(projects).not.toContain(moved.libraryProjectId);
		const workspaces = JSON.stringify(await json(await alex.get(`/v1/orgs/${orgId}/workspaces`)));
		expect(workspaces).not.toContain(moved.libraryProjectId);

		const org = await alex.get(`/v1/orgs/${orgId}/research`);
		expect(org.status).toBe(200);
		expect(JSON.stringify(await json(org))).toContain(made.id);
	});

	test("filing at org scope from a project goes straight to the library, made in that project", async () => {
		const made = await create(alex, api, { ...SHADOWS, title: "PCSS", scope: "org" });
		expect(made.scope).toBe("org");
		expect(made.madeIn?.id).toBe(api);
		expect(made.homeProjectId).not.toBe(api);
	});

	test("filed with no layer and no category: a topic, under the category the library has that it names, else General", async () => {
		await create(alex, docs, { title: "Spring damping", category: "Animation/Springs", markdown: "x" });
		const named = await create(alex, docs, { title: "How springs settle", summary: "Springs in interfaces.", markdown: "x" });
		expect(named).toMatchObject({ layer: "topic", category: "Animation/Springs" });
		expect((await create(alex, docs, { title: "Tea", markdown: "x" })).category).toBe("General");
		// Another project's own categories are not offered here.
		expect((await create(alex, api, { title: "Springs again", markdown: "x" })).category).toBe("General");
	});

	test("a source carries who wrote it and what it shows; a paper is known by its address", async () => {
		const made = await create(alex, docs, {
			title: "Attention",
			markdown: "x [1] [2]",
			sources: [{ title: "Attention Is All You Need | Vaswani et al., 2017 | Recurrence is not needed for translation", url: "https://arxiv.org/abs/1706.03762" }, { title: "Our notes" }, { title: "A page", url: "https://example.com/a" }],
		});
		expect(made.sources.map(({ n, title, by, note, kind }) => ({ n, title, by, note, kind }))).toEqual([
			{ n: 1, title: "Attention Is All You Need", by: "Vaswani et al., 2017", note: "Recurrence is not needed for translation", kind: "paper" },
			{ n: 2, title: "Our notes", by: null, note: null, kind: "other" },
			{ n: 3, title: "A page", by: null, note: null, kind: "web" },
		]);
	});

	test("neighbours: what the text links to, from both sides, and never research the caller cannot see", async () => {
		const near = await create(alex, docs, { title: "Gyre theory", category: "Oceans", markdown: "Neighbour." });
		const foreign = await create(olga, other, { title: "Not yours", category: "Oceans", markdown: "x" });
		const overview = await create(alex, docs, { title: "Tides", category: "Astronomy", markdown: `About tides. See [[research:${near.id}]](Gyre theory) and [Not yours](${foreign.id}).` });
		const linkedOf = async (id: string) => (await json<ResearchDetail>(await alex.get(`/v1/research/${id}`))).related.filter((r) => r.linked).map((r) => r.title);
		expect(await linkedOf(overview.id)).toEqual(["Gyre theory"]);
		expect(await linkedOf(near.id)).toEqual(["Tides"]);
	});

	test("asking for research starts a chat of the person's own at once, with their words, listed as being researched; no item is made", async () => {
		const items = async () => (await t.deps.db.select({ id: item.id }).from(item)).length;
		const before = await items();
		// Nobody can answer yet: told so, and no chat is left behind.
		const refused = await alex.post(`/v1/projects/${shop}/research/ask`, { topic: "Ray-traced soft shadows" });
		expect(refused.status).toBe(412);
		expect((await listOf(alex, shop)).asked).toEqual([]);

		signIn();
		const res = await alex.post(`/v1/projects/${shop}/research/ask`, { topic: "research ray-traced soft shadows\nfor the terrain renderer" });
		expect(res.status).toBe(200);
		const { chatId } = await json<ResearchAskResult>(res);
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, chatId));
		expect(row).toMatchObject({ workspaceId: shop, containerId: null, userId: alex.id, blockTitle: "Research: ray-traced soft shadows" });
		const queued = await t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, chatId));
		const said = await t.deps.db.select().from(chatMessage).where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.role, "user")));
		expect([...queued, ...said].map((m) => m.text)).toContain("Research: ray-traced soft shadows\nfor the terrain renderer");
		expect(await items()).toBe(before);

		// Everyone who sees the project sees it is being researched; on the org's page too; another project's page does not.
		const asked = (await listOf(vic, shop)).asked;
		expect(asked).toMatchObject([{ chatId, projectId: shop, topic: "ray-traced soft shadows", by: { id: alex.id, name: "Alex Kim" } }]);
		expect((await json<OrgResearch>(await vic.get(`/v1/orgs/${orgId}/research`))).asked.map((a) => a.chatId)).toContain(chatId);
		expect((await listOf(alex, api)).asked).toEqual([]);

		// A second one is a chat of its own.
		const second = await json<ResearchAskResult>(await alex.post(`/v1/projects/${shop}/research/ask`, { topic: "Shadow LOD" }));
		expect(second.chatId).not.toBe(chatId);

		expect((await alex.post(`/v1/projects/${shop}/research/ask`, { topic: "  " })).status).toBe(400);
		expect((await olga.post(`/v1/projects/${shop}/research/ask`, { topic: "Shadows" })).status).toBe(404);
	});

	test("how asked research stands: an answer awaited stays listed, one that ended leaves after a day", async () => {
		const at = async (set: Partial<typeof chat.$inferInsert>) => {
			const [made] = await t.deps.db.insert(chat).values({ workspaceId: docs, userId: alex.id, blockTitle: "Research: tides", ...set }).returning();
			return made!.id;
		};
		const old = new Date(Date.now() - 2 * 86_400_000);
		const asks = await at({ status: "awaiting_input", createdAt: old });
		const failed = await at({ status: "error" });
		const done = await at({ status: "idle" });
		await at({ status: "idle", createdAt: old });
		await at({ status: "idle", closedAt: new Date() });
		await at({ status: "running", blockTitle: "Something else" });
		const asked = new Map((await listOf(alex, docs)).asked.map((a) => [a.chatId, a.status]));
		expect(asked).toEqual(new Map([[asks, "asks"], [failed, "failed"], [done, "done"]]));
	});

	test("examples: the detail lists its files at the research route, read with the research's access", async () => {
		const { links } = t.deps;
		const before = { call: links.call, capabilities: links.capabilities };
		links.capabilities = () => ({ features: [OBJECTS_FEATURE] }) as never;
		links.call = (async (_runner: string, method: string, params: { path?: string }) => {
			if (method === "objects.create") return { id: "ex-1", path: ".yard/research/examples/cascades.yexample", title: "Cascades" };
			if (method === "objects.read") return params.path === "example.json" ? { content: JSON.stringify({ schema: "yard/example@1", kind: "web", title: "Cascades", entry: "index.html" }), encoding: "utf8", size: 80, truncated: false, mtimeMs: 1, schema: null } : { content: "<h1>hi</h1>", encoding: "utf8", size: 11, truncated: false, mtimeMs: 1, schema: null };
			if (method === "objects.tree") return { files: [{ path: "example.json", size: 80, dir: false }, { path: "index.html", size: 11, dir: false }] };
			return { ok: true };
		}) as never;
		try {
			const made = await create(alex, shop, { ...SHADOWS, title: "Cascade blending" });
			const ex = await json<{ id: string }>(await alex.post(`/v1/research/${made.id}/examples`, { kind: "web", title: "Cascades", entry: "index.html" }));
			const detail = await json<ResearchExampleDetail>(await alex.get(`/v1/research/examples/${ex.id}`));
			expect(detail.manifest?.entry).toBe("index.html");
			expect(detail.files.map((f) => f.url)).toEqual([`/v1/research/examples/${ex.id}/file?path=example.json`, `/v1/research/examples/${ex.id}/file?path=index.html`]);
			const file = await alex.get(detail.files[1]!.url);
			expect(file.status).toBe(200);
			expect((await json<{ content: string }>(file)).content).toBe("<h1>hi</h1>");
			// Another org's member hears not found, for the file and the example.
			expect((await olga.get(detail.files[1]!.url)).status).toBe(404);
			expect((await olga.get(`/v1/research/examples/${ex.id}`)).status).toBe(404);
		} finally {
			links.call = before.call;
			links.capabilities = before.capabilities;
		}
	});

	test("refresh: a chat that has an agent update the same doc, in a project that sees it", async () => {
		signIn();
		const sentTo = async (chatId: string) => {
			const queued = await t.deps.db.select({ text: chatQueue.text }).from(chatQueue).where(eq(chatQueue.chatId, chatId));
			const said = await t.deps.db.select({ text: chatMessage.text }).from(chatMessage).where(eq(chatMessage.chatId, chatId));
			return [...queued, ...said].map((m) => m.text).join("\n");
		};
		const made = await create(alex, shop, { ...SHADOWS, title: "Moment shadow maps", layer: "deep" });
		const res = await alex.post(`/v1/research/${made.id}/refresh`, { purpose: "Newer papers" });
		expect(res.status).toBe(200);
		const out = await json<ResearchAskResult>(res);
		const [row] = await t.deps.db.select().from(chat).where(eq(chat.id, out.chatId));
		expect(row).toMatchObject({ workspaceId: shop, userId: alex.id, blockTitle: "Research: Moment shadow maps" });
		expect(await sentTo(out.chatId)).toContain(`yard research update ${made.id}`);
		expect(await sentTo(out.chatId)).toContain("Newer papers");
		// No new research is filed; the message names the doc and the update command.
		expect((await listOf(alex, shop)).research.filter((r) => r.title === "Moment shadow maps")).toHaveLength(1);

		// A project that does not see it is refused; once shared (with edit), the work can run there.
		expect((await alex.post(`/v1/research/${made.id}/refresh`, { projectId: api })).status).toBe(409);
		await alex.put(`/v1/research/${made.id}/share`, { scope: "projects", projects: [{ projectId: api, canEdit: true }] });
		const there = await json<ResearchAskResult>(await alex.post(`/v1/research/${made.id}/refresh`, { projectId: api }));
		const [inApi] = await t.deps.db.select().from(chat).where(eq(chat.id, there.chatId));
		expect(inApi?.workspaceId).toBe(api);
		// A member who cannot see it hears 404; another org too.
		expect((await olga.post(`/v1/research/${made.id}/refresh`, {})).status).toBe(404);
	});
});
