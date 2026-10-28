/**
 * View-only links to docs: who may make, copy, reset and stop one, and what the page a link opens shows to someone
 * outside the organization (docs/public/features/sharing-and-roles.md → Share a doc outside the organization).
 * The runner is stood in for by in-memory documents: `rooms.read` reads them, `fs.read` answers the pictures.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, blocksMap, docIds, docsMap, pageFragment } from "@yard/shared/canvas";
import type { DocShareState } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { and, eq } from "drizzle-orm";
import * as Y from "yjs";
import { auditEvent, canvasSheet, canvasSheetMember, docShare, runner, secret, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let vera: TestUser;
let eve: TestUser;
let orgId: string;
let wsId: string;
let docId: string;
let restrictedSheet: string;
let restrictedDoc: string;
let online = true;
const reads: string[] = [];
const docs = new Map<string, Y.Doc>();
const docOf = (id: string) => {
	if (!docs.has(id)) docs.set(id, new Y.Doc());
	return docs.get(id)!;
};
const json = async <T>(res: Response) => (await res.json()) as T;
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const IMAGE_BLOCK = "blk_0123456789abcdefghjkmnpqrs";
const PROTO_BLOCK = "blk_1123456789abcdefghjkmnpqrs";

const PAGE = [
	"Our plan for the **spring launch**, see [[doc:doc_otherdoc1]](Pricing notes) and [[link:https://example.com/brief]](the brief).",
	"",
	`[[block:${IMAGE_BLOCK}]](Sketch)`,
	"",
	`[[block:${PROTO_BLOCK}]](Checkout prototype)`,
	"",
	"```cards",
	"- [[doc:doc_otherdoc1]](Pricing notes)",
	"```",
	"",
	"```question",
	"id: q1",
	"chat: cht_secretchat",
	"Which day do we ship?",
	"- Monday",
	"```",
	"",
	"- [ ] write the post",
	"",
].join("\n");

/** Puts a doc with `markdown` into the document `store`. */
function placeDoc(store: string, title: string, markdown: string): string {
	const doc = docOf(store);
	const meta = addDoc(doc, { title, by: "Alex Kim", byId: alex.id });
	applyMarkdownToFragment(pageFragment(doc, meta.id), markdown);
	return meta.id;
}

const share = (who: TestUser, doc = docId) => `/v1/workspaces/${wsId}/docs/${doc}/share`;
const page = (url: string) => t.request(new URL(url).pathname, { origin: null });
const tokenOf = (url: string) => new URL(url).pathname.split("/").pop()!;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const join = async (email: string, name: string) => {
		const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email, role: "member" }));
		const who = await t.signUp(email, name);
		await who.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		return who;
	};
	vic = await join("vic@northport.dev", "Vic Editor");
	vera = await join("vera@northport.dev", "Vera Viewer");
	eve = await t.signUp("eve@elsewhere.dev", "Eve");
	await eve.post("/v1/orgs", { name: "Elsewhere" });
	const [host] = await db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash-of-a-token", version: "0.30.0" }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: vera.id, role: "viewer" });

	links.isOnline = () => online;
	links.call = (async (_runner: string, method: string, params: { path?: string }) => {
		if (method !== "fs.read") return { ok: true };
		reads.push(params.path!);
		return { content: PNG.toString("base64") };
	}) as never;
	rooms.read = (async (id: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(id))) as never;

	const store = docIds.workspace(wsId);
	docId = placeDoc(store, "Spring launch", PAGE);
	blocksMap(docOf(store)).set(IMAGE_BLOCK, { id: IMAGE_BLOCK, type: "image", title: "Sketch", file: "uploads/sketch.png", x: 0, y: 0, w: 230, h: 200 });
	blocksMap(docOf(store)).set(PROTO_BLOCK, { id: PROTO_BLOCK, type: "prototype", title: "Checkout prototype", dir: "prototypes/checkout", round: 0, screens: [], x: 0, y: 0, w: 300, h: 200 } as never);

	// A doc kept apart, in a restricted document only Alex (who made it) and Vic (as an editor on its list) open.
	const [sheet] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Board", kind: "tab", access: "restricted", createdBy: alex.id }).returning();
	restrictedSheet = sheet!.id;
	await db.insert(canvasSheetMember).values({ sheetId: restrictedSheet, userId: vic.id, role: "editor" });
	restrictedDoc = placeDoc(docIds.sheet(wsId, restrictedSheet), "Board notes", "Kept apart.");
});
afterAll(() => t.close());

describe("making and managing a link", () => {
	test("an editor shares a doc, copies the same link again, resets it, and stops it", async () => {
		const before = await json<DocShareState>(await vic.get(share(vic)));
		expect(before).toEqual({ share: null, canManage: true, allowed: true });

		const made = await json<DocShareState>(await vic.put(share(vic)));
		expect(made.share?.url).toMatch(/\/d\/[A-Za-z0-9_-]{43}$/);
		expect(made.share?.createdBy?.name).toBe("Vic Editor");
		const first = made.share!.url!;
		expect((await page(first)).status).toBe(200);

		// Opening the dialog again (or asking to share again) gives the same link.
		expect((await json<DocShareState>(await vic.get(share(vic)))).share?.url).toBe(first);
		expect((await json<DocShareState>(await alex.put(share(alex)))).share?.url).toBe(first);
		// A viewer of the workspace learns it is shared, not the link.
		const seen = await json<DocShareState>(await vera.get(share(vera)));
		expect(seen.canManage).toBe(false);
		expect(seen.share?.url).toBeNull();
		expect(seen.share?.viewCount).toBe(1);

		// Only a hash of the token and a sealed copy are stored.
		const [row] = await t.deps.db.select().from(docShare).where(eq(docShare.docId, docId));
		expect(JSON.stringify(row)).not.toContain(tokenOf(first));
		const sealed = await t.deps.db.select().from(secret).where(eq(secret.ownerId, row!.id));
		expect(sealed).toHaveLength(1);
		expect(JSON.stringify(sealed)).not.toContain(tokenOf(first));

		const reset = await json<DocShareState>(await vic.post(`${share(vic)}/reset`));
		const second = reset.share!.url!;
		expect(second).not.toBe(first);
		expect((await page(first)).status).toBe(404);
		expect((await page(second)).status).toBe(200);

		expect(await json<DocShareState>(await vic.delete(share(vic)))).toEqual({ share: null, canManage: true, allowed: true });
		expect((await page(second)).status).toBe(404);
		expect(await t.deps.db.select().from(secret).where(eq(secret.ownerId, row!.id))).toHaveLength(0);

		const audited = await t.deps.db.select({ action: auditEvent.action, actorId: auditEvent.actorId }).from(auditEvent).where(eq(auditEvent.targetId, docId));
		expect(audited.map((a) => a.action).sort()).toEqual(["doc_share.created", "doc_share.reset", "doc_share.stopped"]);
		expect(audited.every((a) => a.actorId === vic.id)).toBe(true);
	});

	test("a workspace viewer cannot make, reset or stop a link; another organization does not see the doc", async () => {
		expect((await vera.put(share(vera))).status).toBe(403);
		expect((await vera.post(`${share(vera)}/reset`)).status).toBe(403);
		expect((await vera.delete(share(vera))).status).toBe(403);
		for (const res of [await eve.get(share(eve)), await eve.put(share(eve))]) expect(res.status).toBe(404);
	});

	test("on a doc kept apart, only people who may change its access manage the link", async () => {
		const hannah = await (async () => {
			const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" }));
			const who = await t.signUp("hannah@northport.dev", "Hannah");
			await who.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
			return who;
		})();
		// Hannah may edit the workspace but is not on the list: the doc is not there for her.
		expect((await hannah.get(share(hannah, restrictedDoc))).status).toBe(404);
		expect((await hannah.put(share(hannah, restrictedDoc))).status).toBe(404);
		// Vic is on the list as an editor, but did not make it.
		expect((await json<DocShareState>(await vic.get(share(vic, restrictedDoc)))).canManage).toBe(false);
		expect((await vic.put(share(vic, restrictedDoc))).status).toBe(403);
		// Alex made it.
		const made = await json<DocShareState>(await alex.put(share(alex, restrictedDoc)));
		expect((await page(made.share!.url!)).status).toBe(200);
		expect((await vic.delete(share(vic, restrictedDoc))).status).toBe(403);
		expect((await json<{ docIds: string[] }>(await hannah.get(`/v1/workspaces/${wsId}/doc-shares`))).docIds).not.toContain(restrictedDoc);
		expect((await json<{ docIds: string[] }>(await vic.get(`/v1/workspaces/${wsId}/doc-shares`))).docIds).toContain(restrictedDoc);
		await alex.delete(share(alex, restrictedDoc));
	});

	test("an API key cannot open a doc to the public", async () => {
		const made = await json<{ secret: string }>(await alex.post("/v1/me/api-keys", { name: "script", scopes: ["read", "write"] }));
		const res = await t.request(share(alex), { method: "PUT", origin: null, headers: { authorization: `Bearer ${made.secret}` } });
		expect(res.status).toBe(403);
		expect((await json<{ code: string }>(res)).code).toBe("key_not_allowed");
	});

	test("deleting the doc ends its link", async () => {
		const id = placeDoc(docIds.workspace(wsId), "Short-lived", "Soon gone.");
		const url = (await json<DocShareState>(await alex.put(share(alex, id)))).share!.url!;
		docsMap(docOf(docIds.workspace(wsId))).delete(id);
		expect((await page(url)).status).toBe(404);
		const [row] = await t.deps.db.select().from(docShare).where(eq(docShare.docId, id));
		expect(row!.revokedAt).not.toBeNull();
	});

	test("archiving the workspace ends its links", async () => {
		const id = placeDoc(docIds.workspace(wsId), "Archived later", "Text.");
		const url = (await json<DocShareState>(await alex.put(share(alex, id)))).share!.url!;
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		await t.deps.workspaces.archive(ws!);
		expect((await page(url)).status).toBe(404);
		expect((await t.deps.db.select().from(docShare).where(and(eq(docShare.docId, id))))[0]!.revokedAt).not.toBeNull();
		await t.deps.db.update(workspace).set({ status: "ready", archivedAt: null }).where(eq(workspace.id, wsId));
	});

	test("turning public links off for the organization ends them all and refuses new ones", async () => {
		const url = (await json<DocShareState>(await alex.put(share(alex)))).share!.url!;
		expect(await json<{ live: number }>(await alex.get(`/v1/orgs/${orgId}/doc-shares`))).toEqual({ live: 1 });
		expect((await vic.get(`/v1/orgs/${orgId}/doc-shares`)).status).toBe(403);
		expect((await alex.patch(`/v1/orgs/${orgId}`, { allowPublicDocLinks: false })).status).toBe(200);
		expect((await page(url)).status).toBe(404);
		const off = await json<DocShareState>(await alex.get(share(alex)));
		expect(off).toEqual({ share: null, canManage: true, allowed: false });
		const refused = await alex.put(share(alex));
		expect(refused.status).toBe(403);
		expect((await json<{ code: string }>(refused)).code).toBe("public_links_disabled");
		await alex.patch(`/v1/orgs/${orgId}`, { allowPublicDocLinks: true });
	});
});

describe("the page a link opens", () => {
	let url: string;
	beforeAll(async () => {
		url = (await json<DocShareState>(await alex.put(share(alex)))).share!.url!;
	});

	test("shows the doc's title and current text, without anything that leads back into the workspace", async () => {
		const res = await page(url);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/html");
		const html = await res.text();
		expect(html).toContain('<h1 class="title">Spring launch</h1>');
		expect(html).toContain("<strong>spring launch</strong>");
		expect(html).toContain("Pricing notes");
		expect(html).not.toContain("doc_otherdoc1");
		expect(html).toContain('<a href="https://example.com/brief" rel="noopener noreferrer nofollow">the brief</a>');
		expect(html).toContain("☐ write the post");
		expect(html).toContain("Shared from Shop · View only · Made with Yard");
		// Prototypes and cards are named, their content is not sent; a question to the chat is left out.
		expect(html).toContain("Checkout prototype — not included in the shared view");
		expect(html).toContain("Cards — not included in the shared view");
		expect(html).not.toContain("prototypes/checkout");
		expect(html).not.toContain("Which day do we ship");
		expect(html).not.toContain("cht_secretchat");
		// Nobody is named: not who made the doc or the link, nor anyone's address.
		for (const leak of ["Alex Kim", "Vic Editor", "@northport.dev", "<script", "<form", "<input", "/v1/"]) expect(html).not.toContain(leak);
	});

	test("an edit in Yard shows on the next load", async () => {
		const doc = docOf(docIds.workspace(wsId));
		applyMarkdownToFragment(pageFragment(doc, docId), `${PAGE}\nAdded after sharing.\n`);
		expect(await (await page(url)).text()).toContain("Added after sharing.");
		applyMarkdownToFragment(pageFragment(doc, docId), PAGE);
	});

	test("carries headers that keep it out of search, frames, caches and referrers, with no script allowed", async () => {
		const res = await page(url);
		expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
		expect(res.headers.get("referrer-policy")).toBe("no-referrer");
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		const csp = res.headers.get("content-security-policy")!;
		expect(csp).toContain("default-src 'none'");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).not.toContain("script-src");
		expect(res.headers.get("set-cookie")).toBeNull();
	});

	test("serves the doc's pictures and no other file", async () => {
		const html = await (await page(url)).text();
		const src = /<img src="([^"]+)" alt="Sketch"/.exec(html)?.[1];
		expect(src).toBe(`${tokenOf(url)}/files/uploads/sketch.png`);
		const picture = await page(`${url}/files/uploads/sketch.png`);
		expect(picture.status).toBe(200);
		expect(picture.headers.get("content-type")).toBe("image/png");
		expect(picture.headers.get("content-security-policy")).toContain("sandbox");
		expect(Buffer.from(await picture.arrayBuffer()).equals(PNG)).toBe(true);
		reads.length = 0;
		for (const other of ["uploads/other.png", "docs/plan.md", "../../etc/passwd", "uploads/sketch.png/../../.env"]) expect((await page(`${url}/files/${other}`)).status).toBe(404);
		expect(reads).toEqual([]);
	});

	test("an unknown, stopped and turned-off link all answer the same 404 page", async () => {
		const unknown = await page(url.replace(/[A-Za-z0-9_-]{43}$/, "A".repeat(43)));
		const garbage = await page(url.replace(/[A-Za-z0-9_-]{43}$/, "nope"));
		const body = await unknown.text();
		expect(unknown.status).toBe(404);
		expect(body).toContain("This link isn&#39;t valid any more");
		expect(garbage.status).toBe(404);
		expect(await garbage.text()).toBe(body);
		const stopped = (await json<DocShareState>(await alex.put(share(alex)))).share!.url!;
		await alex.post(`${share(alex)}/reset`);
		const after = await page(stopped);
		expect(after.status).toBe(404);
		expect(await after.text()).toBe(body);
		url = (await json<DocShareState>(await alex.get(share(alex)))).share!.url!;
	});

	test("with the runner offline it says so, without an error", async () => {
		online = false;
		const res = await page(url);
		online = true;
		expect(res.status).toBe(503);
		expect(await res.text()).toContain("This doc can&#39;t be shown right now");
	});

	test("reads are limited per address", async () => {
		const ip = "203.0.113.9";
		let last = 0;
		for (let i = 0; i < 121; i++) last = (await t.request(new URL(url).pathname, { origin: null, ip })).status;
		expect(last).toBe(429);
		expect((await t.request(new URL(url).pathname, { origin: null, ip: "203.0.113.10" })).status).toBe(200);
	});
});
