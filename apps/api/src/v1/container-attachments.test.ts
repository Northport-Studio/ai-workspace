/**
 * Files attached to a project: what it is given at Start is kept live with its origin, and a file from a message is
 * copied into the project (`POST /v1/containers/:id/attachments/from-origin`) and told to its agent. Against a
 * stand-in runner.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Container, ContainerAttachment } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { canvasSheet, container, workspace } from "../db/schema/index.ts";
import { attachmentPaths, trackGiven } from "../lib/container-attachments.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let viewer: TestUser;
let vic: TestUser;
let wsId: string;
let projectId: string;
let otherProjectId: string;
/** The project carries its attachments. */
const list = async (who: TestUser, id = projectId) => ((await (await who.get(`/v1/containers/${id}`)).json()) as Container).attachments;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	viewer = await t.addMember(alex, orgId, "vera@northport.dev", "Vera", "viewer");
	vic = await t.signUp("vic@elsewhere.dev", "Vic");
	await t.createOrg(vic, "Elsewhere");
	const d = t.deps.db;
	wsId = await t.addWorkspace(orgId, alex, { runnerId: await t.addRunner(orgId) });
	const [ctr] = await d.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", flow: "direct", createdBy: alex.id }).returning();
	projectId = ctr!.id;
	const [other] = await d.insert(container).values({ workspaceId: wsId, slug: "cart", title: "Cart", instructions: "Cart", status: "ready", createdBy: alex.id }).returning();
	otherProjectId = other!.id;
	t.deps.links.isOnline = () => true;
	t.deps.links.call = (async () => ({})) as never;
});
afterAll(() => t.close());

describe("links into a project", () => {
	test("nothing of another workspace can be attached, even with an id that exists", async () => {
		const d = t.deps.db;
		const [home] = await d.select().from(workspace).where(eq(workspace.id, wsId));
		const [elsewhere] = await d.insert(workspace).values({ orgId: home!.orgId, slug: "other", name: "Other", status: "ready", runnerId: home!.runnerId, createdBy: alex.id }).returning();
		const [sheet] = await d.insert(canvasSheet).values({ workspaceId: elsewhere!.id, name: "Theirs", kind: "tab", position: 0, createdBy: alex.id }).returning();
		const linked = await alex.post(`/v1/containers/${projectId}/links`, { blockIds: ["blk_theirs"], sheetId: sheet!.id });
		expect(linked.status).toBe(404);
		expect(((await linked.json()) as { code: string }).code).toMatch(/not_found/);
		// Asking no confirmation within it is the same route: the workspace is the access scope, and only it.
		const [mine] = await d.insert(canvasSheet).values({ workspaceId: wsId, name: "Mine", kind: "tab", position: 0, createdBy: alex.id }).returning();
		expect((await alex.post(`/v1/containers/${projectId}/links`, { blockIds: ["blk_mine"], sheetId: mine!.id })).status).not.toBe(404);
	});
});

describe("what a project is given at Start", () => {
	test("a doc and a file it was given are kept Live with their origin, each once; generated files and other kinds are not", async () => {
		const links = {
			version: () => "0.66.0",
			isOnline: () => true,
			call: async (_runner: string, method: string, input: { items?: { id: string }[] }) => (method === "container.syncAttachments" ? { items: input.items!.map((item) => ({ id: item.id, originVersion: `v-${item.id}`, changed: false, localEdits: false, originMissing: false, copied: false })) } : { exists: true, entry: { size: 120, dir: false } }),
		};
		const deps = { ...t.deps, links } as unknown as typeof t.deps;
		const [project] = await t.deps.db.select().from(container).where(eq(container.id, otherProjectId));
		const plan = {
			files: ["docs/brief.md", "notes/data.csv"],
			manifest: [
				{ kind: "doc", title: "Brief", files: ["docs/brief.md"] },
				{ kind: "file", title: "data.csv", files: ["notes/data.csv"] },
				{ kind: "repo", title: "atlas", files: ["docs/brief.md"] },
				{ kind: "stat", title: "Signups", files: [".yard/run/stat.json"] },
			],
		};
		await trackGiven(deps, project!, "rnr", { id: alex.id }, plan);
		await trackGiven(deps, project!, "rnr", { id: alex.id }, plan);
		const rows = (await list(alex, otherProjectId)).filter((row) => row.originPath);
		expect(rows.map((row) => [row.path, row.keptAs, row.originPath, row.name, row.size]).sort()).toEqual([
			["docs/brief.md", "live", "docs/brief.md", "Brief", 120],
			["notes/data.csv", "live", "notes/data.csv", "data.csv", 120],
		]);
	});
});

describe("a file from a message, used in a project", () => {
	test("a picture sent in a conversation is copied into the project's .yard/attachments/ and told to its agent", async () => {
		const links = t.deps.links;
		const before = { call: links.call, version: links.version };
		const origin = "uploads/messages/conv_launch/a1b2c3d4-mock.png";
		const synced: { slug: string; items: { id: string; path: string; origin: string; version?: null; apply: string }[] }[] = [];
		links.version = () => "0.66.0";
		links.call = (async (_runner: string, method: string, params: { root?: { scope: string }; path?: string; slug: string; items: { id: string; path: string; origin: string; apply: string }[] }) => {
			if (method === "fs.stat") return params.root?.scope === "workspace" && params.path === origin ? { exists: true, entry: { path: origin, name: "a1b2c3d4-mock.png", dir: false, size: 4_096, mtimeMs: 0 } } : { exists: false, entry: null };
			if (method === "container.syncAttachments") {
				synced.push({ slug: params.slug, items: params.items });
				return { items: params.items.map((item) => ({ id: item.id, originVersion: "sha-mock", changed: false, localEdits: false, originMissing: false, copied: true })) };
			}
			return {};
		}) as never;
		try {
			const res = await alex.post(`/v1/containers/${otherProjectId}/attachments/from-origin`, { origin, name: "mock.png", keptAs: "copy", addedBecause: "From a message" });
			expect(res.status).toBe(200);
			const added = ((await res.json()) as { attachments: ContainerAttachment[] }).attachments.find((a) => a.originPath === origin)!;
			expect(added).toMatchObject({ name: "mock.png", size: 4_096, keptAs: "copy", originPath: origin, originVersion: "sha-mock", addedBecause: "From a message", attachedBy: { id: alex.id, name: "Alex Kim" } });
			expect(added.path).toMatch(/^\.yard\/attachments\/[0-9a-f]{8}-mock\.png$/);
			// The runner was asked to copy the message's file into the project's directory, at that path.
			expect(synced).toEqual([{ slug: "cart", items: [{ id: "new", path: added.path, origin, version: null, apply: "force" }] }]);
			expect(await attachmentPaths(t.deps.db, otherProjectId)).toContain(added.path);

			// A message file that is not there, or a path out of the workspace, attaches nothing; a viewer may not.
			expect((await alex.post(`/v1/containers/${otherProjectId}/attachments/from-origin`, { origin: "uploads/messages/conv_launch/gone.png" })).status).toBe(404);
			expect((await alex.post(`/v1/containers/${otherProjectId}/attachments/from-origin`, { origin: "uploads/messages/../../../etc/passwd" })).status).toBe(400);
			expect((await viewer.post(`/v1/containers/${otherProjectId}/attachments/from-origin`, { origin })).status).toBe(403);
			expect((await vic.post(`/v1/containers/${otherProjectId}/attachments/from-origin`, { origin })).status).toBe(404);
		} finally {
			Object.assign(links, before);
		}
	});
});
