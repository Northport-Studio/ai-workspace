/**
 * `yard project message` and `yard project note` from a project's box (`box.call` ops `projects.message` and
 * `projects.note`): the only ops that name another project. Refused for the box's own project, an unknown or closed
 * one, and a read-only member; a message to a project not started yet is only posted, and put on its canvas as a note; one to a started project is
 * queued as a turn marked with the sending project, except from a turn a project message started (no ping-pong);
 * both are capped per turn; a note lands on the other project's canvas.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docIds, noteFilePath, noteFragmentName, readBlocks, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { chat, chatMessage, chatQueue, container, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli, MESSAGES_PER_TURN, NOTES_PER_TURN } from "./box-cli.ts";
import { BOX_SESSION_TURN_MAX } from "./box-session.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
const ids: Record<string, string> = {};
const docs = new Map<string, Y.Doc>();
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

type Answer = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; error: string };
/** A field of an answer that worked, as text. */
const field = (answer: Answer, key: string) => String(answer.ok ? answer.data[key] : "");
/** What the runner relays from a box of project `menu`, for a turn of `who`. */
function call(turn: string, request: Record<string, unknown>, who: TestUser = alex): Promise<Answer> {
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: "menu", kind: "turn", ref: turn, ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: "menu", session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}

const chatOf = async (slug: string) => (await t.deps.db.select().from(chat).where(eq(chat.containerId, ids[slug]!)))[0];
const messagesOf = async (slug: string) => {
	const row = await chatOf(slug);
	return row ? t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, row.id)).orderBy(chatMessage.seq) : [];
};
const queueOf = async (slug: string) => {
	const row = await chatOf(slug);
	return row ? t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, row.id)) : [];
};

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	expect((await alex.put(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
	const projects = [
		{ slug: "menu", title: "Menu", status: "ready" as const },
		{ slug: "kitchen", title: "Kitchen", status: "ready" as const },
		{ slug: "pantry", title: "Pantry", status: "draft" as const, unstarted: true },
		{ slug: "cellar", title: "Cellar", status: "ready" as const, closedAt: new Date() },
	];
	for (const p of projects) {
		const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, instructions: p.title, createdBy: alex.id, ...p }).returning();
		ids[p.slug] = row!.id;
	}
	t.deps.links.capabilities = () => caps;
	// The canvas documents live on the runner: here, in memory.
	t.deps.rooms.edit = async (docId, _runnerId, change) => {
		const doc = docs.get(docId) ?? new Y.Doc();
		docs.set(docId, doc);
		let result!: ReturnType<typeof change>;
		doc.transact(() => {
			result = change(doc);
		});
		return result;
	};
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("yard project message", () => {
	test("refuses the box's own project, an unknown or closed one, and a read-only member", async () => {
		expect(await call("turn-r", { op: "projects.message", to: "menu", text: "Hi" })).toMatchObject({ ok: false, code: "same_project" });
		expect(await call("turn-r", { op: "projects.message", to: "nope", text: "Hi" })).toMatchObject({ ok: false, code: "project_not_found" });
		expect(await call("turn-r", { op: "projects.message", to: "cellar", text: "Hi" })).toMatchObject({ ok: false, code: "project_not_found" });
		expect(await call("turn-r", { op: "projects.message", to: "kitchen", text: "Hi" }, hannah)).toMatchObject({ ok: false, code: "forbidden" });
		expect(await call("turn-r", { op: "projects.note", to: "kitchen", title: "No", markdown: "No" }, hannah)).toMatchObject({ ok: false, code: "forbidden" });
		expect(await messagesOf("kitchen")).toHaveLength(0);
	});

	test("a project not started yet only gets it: no turn, no spec draft", async () => {
		const answer = await call("turn-1", { op: "projects.message", to: "pantry", text: "The importer is yours now." });
		expect(answer).toMatchObject({ ok: true, data: { project: "pantry", delivered: "posted", waiting: true } });
		const [message] = await messagesOf("pantry");
		expect(message).toMatchObject({ role: "user", userId: alex.id, text: "The importer is yours now.", meta: { fromProject: { containerId: ids.menu, slug: "menu", title: "Menu" } } });
		expect(await queueOf("pantry")).toHaveLength(0);
		const [after] = await t.deps.db.select().from(container).where(eq(container.id, ids.pantry!));
		expect(after).toMatchObject({ unstarted: true, status: "draft" });
	});

	test("to a project not started yet it lands on its canvas too, in full, for whoever starts it; that note starts nothing", async () => {
		const handover = `## Why Open in terminal shows only in popovers\n\n${"The chat header picks its actions from the popover's props. ".repeat(40)}`;
		const answer = await call("turn-3", { op: "projects.message", to: "pantry", text: handover });
		const file = field(answer, "file");
		expect(file).toMatch(/^canvas\/blk_[a-z0-9]+\.md$/);
		expect(answer).toMatchObject({ ok: true, data: { delivered: "posted", waiting: true } });
		const doc = docs.get(docIds.container(wsId, "pantry"))!;
		const note = readBlocks(doc).find((b) => b.type === "note" && noteFilePath(b) === file)!;
		expect(note).toMatchObject({ type: "note", title: "Message from Menu", by: "Alex Kim" });
		const text = fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(note.id)));
		expect(text).toStartWith("## Why Open in terminal shows only in popovers");
		expect(text).toContain("The chat header picks its actions from the popover's props. ".repeat(40).trim());
		expect(text.trim().split("\n").at(-1)).toMatch(/^From the project \[Menu\]\(.*\/c\/menu\)$/);
		// A spec.md written by hand before the note came: the edit that added the note does not start the project.
		doc.transact(() => applyMarkdownToFragment(doc.getXmlFragment(SPEC_FRAGMENT), "# Pantry\n\nImport the stock list.", "api"));
		await call("turn-3", { op: "projects.message", to: "pantry", text: "One more thing." });
		const rooms = t.deps.rooms;
		const read = rooms.read;
		rooms.read = (async (docId: string, _runnerId: string, fn: (doc: Y.Doc) => unknown) => fn(docs.get(docId)!)) as typeof rooms.read;
		try {
			// biome-ignore lint/suspicious/noExplicitAny: the private listener, as an edit of the document runs it
			await (t.deps.containers as any).startOnSpecEdit(wsId, "pantry", runnerId);
		} finally {
			rooms.read = read;
		}
		expect(await queueOf("pantry")).toHaveLength(0);
		const [after] = await t.deps.db.select().from(container).where(eq(container.id, ids.pantry!));
		expect(after).toMatchObject({ unstarted: true, status: "draft" });
	});

	test("a started project gets a turn queued, marked with the sending project; the sending chat links to it", async () => {
		const answer = await call("turn-1", { op: "projects.message", to: "kitchen", text: "Please take the oven API." });
		expect(answer).toMatchObject({ ok: true, data: { project: "kitchen", delivered: "started", waiting: false } });
		expect(field(answer, "url")).toEndWith("/c/kitchen");
		expect(await queueOf("kitchen")).toEqual([expect.objectContaining({ text: "Please take the oven API.", userId: alex.id, fromContainerId: ids.menu, mode: "chat" })]);
		// Not steerable into a running turn: it runs as a turn of its own, so its prompt names where it came from.
		expect((await t.deps.chats.queue((await chatOf("kitchen"))!.id))[0]).toMatchObject({ steerable: false });
		const sent = (await messagesOf("menu")).filter((m) => m.meta.sentTo);
		expect(sent.at(-1)).toMatchObject({ role: "system", text: "Message sent to Kitchen.", meta: { sentTo: { slug: "kitchen", title: "Kitchen", href: expect.stringContaining("/c/kitchen") } } });
		// Behind what already waits there it is queued.
		expect(await call("turn-1", { op: "projects.message", to: "kitchen", text: "And the timer." })).toMatchObject({ ok: true, data: { delivered: "queued" } });
	});

	test("--no-wake only posts it", async () => {
		const before = (await queueOf("kitchen")).length;
		expect(await call("turn-2", { op: "projects.message", to: "kitchen", text: "FYI only.", wake: false })).toMatchObject({ ok: true, data: { delivered: "posted", waiting: false } });
		expect(await queueOf("kitchen")).toHaveLength(before);
		expect((await messagesOf("kitchen")).at(-1)).toMatchObject({ text: "FYI only.", meta: { fromProject: { slug: "menu" } } });
	});

	test("a turn a project message started never wakes the other agent", async () => {
		const chats = t.deps.chats;
		const real = chats.turnFromProject.bind(chats);
		chats.turnFromProject = (turnId) => (turnId === "turn-echo" ? ids.kitchen! : real(turnId));
		try {
			const before = (await queueOf("kitchen")).length;
			const answer = await call("turn-echo", { op: "projects.message", to: "kitchen", text: "Thanks, done." });
			expect(answer).toMatchObject({ ok: true, data: { delivered: "posted" } });
			expect(field(answer, "note")).toContain("not woken");
			expect(await queueOf("kitchen")).toHaveLength(before);
		} finally {
			chats.turnFromProject = real;
		}
	});

	test(`stops after ${MESSAGES_PER_TURN} in one turn`, async () => {
		for (let i = 0; i < MESSAGES_PER_TURN; i++) expect((await call("turn-cap", { op: "projects.message", to: "pantry", text: `Note ${i}` })).ok).toBe(true);
		expect(await call("turn-cap", { op: "projects.message", to: "pantry", text: "One too many" })).toMatchObject({ ok: false, code: "message_limit" });
		expect((await call("turn-cap-2", { op: "projects.message", to: "pantry", text: "Another turn" })).ok).toBe(true);
	});
});

describe("yard project note", () => {
	test("adds a titled note ending with the sending project to the other project's canvas, without covering a block", async () => {
		const [messagesBefore, queueBefore] = [(await messagesOf("kitchen")).length, (await queueOf("kitchen")).length];
		const first = await call("turn-n", { op: "projects.note", to: "kitchen", title: "Findings", markdown: "- The oven API leaks\n- The timer drifts" });
		expect(first).toMatchObject({ ok: true, data: { project: "kitchen", file: expect.stringMatching(/^canvas\/blk_[a-z0-9]+\.md$/) } });
		const second = await call("turn-n", { op: "projects.note", to: "kitchen", title: "More", markdown: "## Hand-over\n\nThe rest." });
		expect(second.ok).toBe(true);
		const doc = docs.get(docIds.container(wsId, "kitchen"))!;
		const blocks = readBlocks(doc);
		expect(blocks).toHaveLength(2);
		const note = blocks.find((b) => b.id === field(first, "blockId"))!;
		expect(note).toMatchObject({ type: "note", title: "Findings", by: "Alex Kim" });
		const text = fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(note.id)));
		expect(text).toStartWith("# Findings");
		expect(text).toContain("The oven API leaks");
		expect(text.trim().split("\n").at(-1)).toMatch(/^From the project \[Menu\]\(.*\/c\/menu\)$/);
		const [a, b] = blocks;
		const apart = a!.y + 100 <= b!.y || b!.y + 100 <= a!.y || a!.x + a!.w <= b!.x || b!.x + b!.w <= a!.x;
		expect(apart).toBe(true);
		// Nothing in its chat, no turn.
		expect((await messagesOf("kitchen")).length).toBe(messagesBefore);
		expect((await queueOf("kitchen")).length).toBe(queueBefore);
	});

	test(`stops after ${NOTES_PER_TURN} in one turn`, async () => {
		for (let i = 0; i < NOTES_PER_TURN; i++) expect((await call("turn-notes", { op: "projects.note", to: "pantry", title: `N${i}`, markdown: "x" })).ok).toBe(true);
		expect(await call("turn-notes", { op: "projects.note", to: "pantry", title: "Too many", markdown: "x" })).toMatchObject({ ok: false, code: "note_limit" });
	});
});

describe("a turn's session past its expiry", () => {
	const lapsedCall = (turn: string) => {
		const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: "menu", kind: "turn", ref: turn, ttlMs: -60_000 });
		// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
		return (cli as any).run(runnerId, { workspaceId: wsId, container: "menu", session, request: BoxCliOp.parse({ op: "projects.list" }) }).then(
			() => "ok",
			(err: { code: string }) => err.code,
		);
	};

	test("works while the turn runs, and is refused once it has ended", async () => {
		const [row] = await t.deps.db.insert(chat).values({ workspaceId: wsId, kind: "main", userId: alex.id, status: "running", turnId: "evc_long" }).returning();
		expect(await lapsedCall("evc_long")).toBe("ok");
		await t.deps.db.update(chat).set({ status: "idle", turnId: null }).where(eq(chat.id, row!.id));
		expect(await lapsedCall("evc_long")).toBe("session_expired");
	});

	test("does not outlive the ceiling, and a forged one is unknown", async () => {
		const sessions = t.deps.boxSessions;
		const old = sessions.issue({ userId: alex.id, workspaceId: wsId, container: "menu", kind: "turn", ref: "evc_x", ttlMs: -(BOX_SESSION_TURN_MAX + 60_000) });
		expect(sessions.lapsed(old)).toBeNull();
		const recent = sessions.issue({ userId: alex.id, workspaceId: wsId, container: "menu", kind: "turn", ref: "evc_x", ttlMs: -60_000 });
		expect(sessions.verify(recent)).toBeNull();
		expect(sessions.lapsed(recent)?.ref).toBe("evc_x");
		expect(sessions.lapsed(`${recent.slice(0, -2)}00`)).toBeNull();
		expect(sessions.lapsed(sessions.issue({ userId: alex.id, workspaceId: wsId, container: "menu", kind: "terminal", ref: "t", ttlMs: -60_000 }))).toBeNull();
	});
});
