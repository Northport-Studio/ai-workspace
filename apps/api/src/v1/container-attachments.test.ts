/**
 * A file attached to a running project (`POST /v1/containers/:id/attachments`): it is listed with the project (who
 * attached it, and when), its paths are what every later turn of the project's agent is told, and only people who
 * may change the workspace attach or remove. Against a stand-in runner that holds the uploaded files.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Container, ContainerAttachment } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { canvasSheet, container, runner, workspace } from "../db/schema/index.ts";
import { attachmentPaths, trackGiven } from "../lib/container-attachments.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let viewer: TestUser;
let vic: TestUser;
let wsId: string;
let projectId: string;
let otherProjectId: string;
let online = true;
/** What the stand-in runner holds: `<project directory>:<path>` → bytes. */
const files = new Map<string, number>([
	["menu:.yard/attachments/0a1b2c3d-brief.pdf", 48_213],
	["menu:.yard/attachments/9z8y7x6w-prices.csv", 912],
	["menu:uploads/sketch.png", 20_000],
]);
const removed: string[] = [];
const list = async (who: TestUser, id = projectId) => ((await (await who.get(`/v1/containers/${id}/attachments`)).json()) as { attachments: ContainerAttachment[] }).attachments;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const join = async (email: string, name: string, role: "member" | "viewer") => {
		const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email, role })).json()) as { url: string };
		const person = await t.signUp(email, name);
		await person.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		return person;
	};
	hannah = await join("hannah@northport.dev", "Hannah Lee", "member");
	viewer = await join("vera@northport.dev", "Vera", "viewer");
	vic = await t.signUp("vic@elsewhere.dev", "Vic");
	await vic.post("/v1/orgs", { name: "Elsewhere" });
	const d = t.deps.db;
	const [r] = await d.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0" }).returning();
	const [ws] = await d.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [ctr] = await d.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", flow: "direct", createdBy: alex.id }).returning();
	projectId = ctr!.id;
	const [other] = await d.insert(container).values({ workspaceId: wsId, slug: "cart", title: "Cart", instructions: "Cart", status: "ready", createdBy: alex.id }).returning();
	otherProjectId = other!.id;

	const links = t.deps.links;
	links.isOnline = () => online;
	links.call = (async (_runner: string, method: string, params: { root?: { scope: string; container?: string }; path?: string }) => {
		const key = `${params.root?.container}:${params.path}`;
		if (method === "fs.stat") {
			const size = params.root?.scope === "container" ? files.get(key) : undefined;
			return size === undefined ? { exists: false, entry: null } : { exists: true, entry: { path: params.path, name: params.path!.split("/").pop(), dir: false, size, mtimeMs: 0 } };
		}
		if (method === "fs.remove") {
			removed.push(key);
			files.delete(key);
			return { ok: true };
		}
		return {};
	}) as never;
});
afterAll(() => t.close());

describe("files attached to a project", () => {
	test("an uploaded file is attached, and listed with who attached it, when, and the size the runner measured", async () => {
		expect(await list(alex)).toEqual([]);
		const res = await hannah.post(`/v1/containers/${projectId}/attachments`, { path: ".yard/attachments/0a1b2c3d-brief.pdf" });
		expect(res.status).toBe(200);
		const { attachments } = (await res.json()) as { attachments: ContainerAttachment[] };
		expect(attachments).toHaveLength(1);
		expect(attachments[0]).toMatchObject({ name: "brief.pdf", size: 48_213, path: ".yard/attachments/0a1b2c3d-brief.pdf", attachedBy: { id: hannah.id, name: "Hannah Lee" } });
		expect(attachments[0]!.id.startsWith("catt_")).toBe(true);
		expect(Date.now() - Date.parse(attachments[0]!.attachedAt)).toBeLessThan(60_000);

		// A name of the person's own choosing; the same file twice is one entry.
		await alex.post(`/v1/containers/${projectId}/attachments`, { path: ".yard/attachments/9z8y7x6w-prices.csv", name: "Price list" });
		await alex.post(`/v1/containers/${projectId}/attachments`, { path: ".yard/attachments/0a1b2c3d-brief.pdf" });
		expect((await list(alex)).map((a) => [a.name, a.attachedBy?.name])).toEqual([
			["brief.pdf", "Hannah Lee"],
			["Price list", "Alex Kim"],
		]);

		// The project itself carries the list, and a viewer may read it; another project has none.
		const project = (await (await viewer.get(`/v1/containers/${projectId}`)).json()) as Container;
		expect(project.attachments.map((a) => a.name)).toEqual(["brief.pdf", "Price list"]);
		expect(await list(viewer)).toHaveLength(2);
		expect(await list(alex, otherProjectId)).toEqual([]);
		// What the project's agent is told with its next turn.
		expect(await attachmentPaths(t.deps.db, projectId)).toEqual([".yard/attachments/0a1b2c3d-brief.pdf", ".yard/attachments/9z8y7x6w-prices.csv"]);
		expect(await attachmentPaths(t.deps.db, otherProjectId)).toEqual([]);
	});

	test("only a file that is in the project's own directory is attached, and never a path that leaves it", async () => {
		expect((await alex.post(`/v1/containers/${projectId}/attachments`, { path: ".yard/attachments/nope.pdf" })).status).toBe(404);
		// Uploaded to another project: not this one's.
		expect((await alex.post(`/v1/containers/${otherProjectId}/attachments`, { path: ".yard/attachments/0a1b2c3d-brief.pdf" })).status).toBe(404);
		for (const path of ["../menu/.yard/attachments/0a1b2c3d-brief.pdf", ".yard/attachments/../../spec.md", ".yard/attachments/..", "/etc/passwd", "spec.md", "uploads/a/b.png", ".yard/attachments/"]) {
			expect({ path, status: (await alex.post(`/v1/containers/${projectId}/attachments`, { path })).status }).toEqual({ path, status: 400 });
		}
		expect(await list(alex)).toHaveLength(2);
	});

	test("nothing of another workspace can be attached, even with an id that exists", async () => {
		const d = t.deps.db;
		const [home] = await d.select().from(workspace).where(eq(workspace.id, wsId));
		const [elsewhere] = await d.insert(workspace).values({ orgId: home!.orgId, slug: "other", name: "Other", status: "ready", runnerId: home!.runnerId, createdBy: alex.id }).returning();
		const [sheet] = await d.insert(canvasSheet).values({ workspaceId: elsewhere!.id, name: "Theirs", kind: "canvas", position: 0, createdBy: alex.id }).returning();
		const linked = await alex.post(`/v1/containers/${projectId}/links`, { blockIds: ["blk_theirs"], sheetId: sheet!.id });
		expect(linked.status).toBe(404);
		expect(((await linked.json()) as { code: string }).code).toMatch(/not_found/);
		// Asking no confirmation within it is the same route: the workspace is the access scope, and only it.
		const [mine] = await d.insert(canvasSheet).values({ workspaceId: wsId, name: "Mine", kind: "canvas", position: 0, createdBy: alex.id }).returning();
		expect((await alex.post(`/v1/containers/${projectId}/links`, { blockIds: ["blk_mine"], sheetId: mine!.id })).status).not.toBe(404);
	});

	test("a member of another organization finds nothing, and a viewer may not attach or remove", async () => {
		const [first] = await list(alex);
		expect((await vic.get(`/v1/containers/${projectId}/attachments`)).status).toBe(404);
		const outside = await vic.post(`/v1/containers/${projectId}/attachments`, { path: "uploads/sketch.png" });
		expect(outside.status).toBe(404);
		expect(((await outside.json()) as { code: string }).code).toBe("container_not_found");
		expect((await vic.delete(`/v1/containers/${projectId}/attachments/${first!.id}`)).status).toBe(404);
		expect((await viewer.post(`/v1/containers/${projectId}/attachments`, { path: "uploads/sketch.png" })).status).toBe(403);
		expect((await viewer.delete(`/v1/containers/${projectId}/attachments/${first!.id}`)).status).toBe(403);
		expect(await list(alex)).toHaveLength(2);
	});

	test("attaching needs the runner; removing takes the file off the list, and off the runner when it was uploaded as an attachment", async () => {
		online = false;
		const offline = await alex.post(`/v1/containers/${projectId}/attachments`, { path: "uploads/sketch.png" });
		expect(offline.status).toBe(409);
		online = true;
		expect((await alex.post(`/v1/containers/${projectId}/attachments`, { path: "uploads/sketch.png" })).status).toBe(200);
		const [brief, prices, sketch] = await list(alex);

		// An attachment of this project cannot be removed through another project.
		expect((await alex.delete(`/v1/containers/${otherProjectId}/attachments/${brief!.id}`)).status).toBe(404);
		expect((await hannah.delete(`/v1/containers/${projectId}/attachments/${brief!.id}`)).status).toBe(200);
		expect((await hannah.delete(`/v1/containers/${projectId}/attachments/${brief!.id}`)).status).toBe(404);
		// A file under uploads/ may be on a board too: it stays on the runner.
		expect((await alex.delete(`/v1/containers/${projectId}/attachments/${sketch!.id}`)).status).toBe(200);
		expect(removed).toEqual(["menu:.yard/attachments/0a1b2c3d-brief.pdf"]);
		expect((await list(alex)).map((a) => a.id)).toEqual([prices!.id]);
		expect(await attachmentPaths(t.deps.db, projectId)).toEqual([".yard/attachments/9z8y7x6w-prices.csv"]);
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
