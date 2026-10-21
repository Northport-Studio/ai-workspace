/**
 * "All chats": every chat of a workspace the caller may read, each with the place it belongs to. A chat on a
 * restricted canvas the caller is not on, one of a closed project and another workspace's are never listed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds } from "@yard/shared/canvas";
import type { ChatOverview } from "@yard/shared/contract";
import * as Y from "yjs";
import { canvasSheet, chat, chatMessage, container, goal, runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let outsider: TestUser;
let wsId: string;
const ids: Record<string, string> = {};
// The workspace's documents as the runner keeps them; `online` says whether the runner is there.
const docs = new Map<string, Y.Doc>();
const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
let online = true;

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" }));
	hannah = await t.signUp("hannah@northport.dev", "Hannah Ito");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	outsider = await t.signUp("outsider@elsewhere.dev", "Otto");
	await outsider.post("/v1/orgs", { name: "Elsewhere" });
	const [box] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.24.0" } as never).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "asset-library", name: "Asset library", status: "ready", runnerId: box!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	t.deps.links.isOnline = () => online;
	t.deps.rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
	addDoc(docOf(docIds.workspace(wsId)), { id: "doc_pricing01", title: "Pricing" });
	addDoc(docOf(docIds.workspace(wsId)), { id: "doc_blank0001" });
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: hannah.id, role: "editor" });

	const [dev] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Dev", kind: "canvas", createdBy: alex.id }).returning();
	const [secret] = await db.insert(canvasSheet).values({ workspaceId: wsId, name: "Secret", kind: "canvas", access: "restricted", createdBy: alex.id }).returning();
	const [open] = await db.insert(container).values({ workspaceId: wsId, slug: "fix-invites", title: "Fix invite emails", instructions: "", createdBy: alex.id } as never).returning();
	const [closed] = await db.insert(container).values({ workspaceId: wsId, slug: "old-work", title: "Old work", instructions: "", closedAt: new Date(), createdBy: alex.id } as never).returning();

	// Chats someone wrote in, one per place; each has a message.
	const make = async (key: string, values: Partial<typeof chat.$inferInsert>, text: string) => {
		const [row] = await db.insert(chat).values({ workspaceId: wsId, userId: alex.id, nextSeq: 2, ...values }).returning();
		await db.insert(chatMessage).values({ chatId: row!.id, seq: 1, role: "user", userId: alex.id, text });
		ids[key] = row!.id;
	};
	await make("workspace", {}, "Which projects touched the invite emails?");
	await make("doc", { docId: "doc_pricing01", scope: "doc" }, "Should Studio include SSO?");
	await make("blank", { docId: "doc_blank0001", scope: "doc" }, "What goes here?");
	await make("project", { containerId: open!.id }, "Why did the expiry link break?");
	await make("closed", { containerId: closed!.id }, "An old question");
	await make("canvas", { sheetId: dev!.id, scope: "canvas" }, "Group the onboarding blocks");
	await make("secret", { sheetId: secret!.id, scope: "canvas" }, "Not for everyone");
	await make("prototype", { blockId: "blk_onboarding", blockTitle: "Onboarding flow" }, "Make the runner step skippable");
	await make("goal", { blockId: "gol_launch" }, "Launch the team plan");
	await db.insert(goal).values({ id: "gol_launch", workspaceId: wsId, slug: "launch", title: "Launch the team plan", statement: "Ship it", chatId: ids.goal!, createdBy: alex.id } as never);
}, 60_000);
afterAll(() => t.close());

describe("GET /v1/workspaces/{ws}/chats/all", () => {
	test("lists each chat with the place it belongs to, and leaves out closed projects", async () => {
		const res = await alex.get(`/v1/workspaces/${wsId}/chats/all`);
		expect(res.status).toBe(200);
		const { chats } = await json<{ chats: ChatOverview[] }>(res);
		const by = new Map(chats.map((c) => [c.id, c]));
		expect(by.get(ids.workspace!)?.place).toEqual({ kind: "workspace", id: null, name: null, slug: null });
		expect(by.get(ids.doc!)?.place).toEqual({ kind: "doc", id: "doc_pricing01", name: "Pricing", slug: null });
		expect(by.get(ids.blank!)?.place).toMatchObject({ kind: "doc", name: "Untitled" });
		expect(by.get(ids.project!)?.place).toMatchObject({ kind: "project", name: "Fix invite emails", slug: "fix-invites" });
		expect(by.get(ids.canvas!)?.place).toMatchObject({ kind: "canvas", name: "Dev" });
		expect(by.get(ids.prototype!)?.place).toMatchObject({ kind: "prototype", id: "blk_onboarding", name: "Onboarding flow" });
		expect(by.get(ids.goal!)?.place).toMatchObject({ kind: "goal", name: "Launch the team plan", slug: "launch" });
		expect(by.get(ids.workspace!)?.last).toEqual({ who: "Alex Kim", text: "Which projects touched the invite emails?" });
		expect(by.has(ids.closed!)).toBe(false);
		// The owner may open every sheet: the restricted canvas's chat is theirs to see.
		expect(by.has(ids.secret!)).toBe(true);
	});

	test("a chat on a restricted canvas the caller is not on is not listed", async () => {
		const { chats } = await json<{ chats: ChatOverview[] }>(await hannah.get(`/v1/workspaces/${wsId}/chats/all`));
		const listed = new Set(chats.map((c) => c.id));
		expect(listed.has(ids.secret!)).toBe(false);
		expect(listed.has(ids.canvas!)).toBe(true);
		expect(listed.has(ids.project!)).toBe(true);
	});

	test("with the runner away the list still loads, its doc chats unnamed", async () => {
		online = false;
		try {
			const res = await alex.get(`/v1/workspaces/${wsId}/chats/all`);
			expect(res.status).toBe(200);
			const by = new Map((await json<{ chats: ChatOverview[] }>(res)).chats.map((c) => [c.id, c]));
			expect(by.get(ids.doc!)?.place).toEqual({ kind: "doc", id: "doc_pricing01", name: null, slug: null });
			expect(by.get(ids.project!)?.place).toMatchObject({ name: "Fix invite emails" });
		} finally {
			online = true;
		}
	});

	test("a doc's document that cannot be read leaves its chats unnamed", async () => {
		const read = t.deps.rooms.read;
		t.deps.rooms.read = (async () => {
			throw new Error("runner not answering");
		}) as never;
		try {
			const res = await alex.get(`/v1/workspaces/${wsId}/chats/all`);
			expect(res.status).toBe(200);
			const by = new Map((await json<{ chats: ChatOverview[] }>(res)).chats.map((c) => [c.id, c]));
			expect(by.get(ids.doc!)?.place.name).toBeNull();
		} finally {
			t.deps.rooms.read = read;
		}
	});

	test("another organization's member gets nothing", async () => {
		expect((await outsider.get(`/v1/workspaces/${wsId}/chats/all`)).status).toBe(404);
	});
});
