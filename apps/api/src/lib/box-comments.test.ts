/**
 * Diff comments and the project's agent: "Send to <agent>" records on each thread that it was sent (who, when, the
 * chat and queued message), and `yard comments list|resolve|reply` (`box.call` ops `comments.*`) read and resolve
 * only the box's own project's diff threads: never another project's, never from the workspace's box, never as a
 * viewer. A thread resolved from a turn is resolved by the turn's agent, with its note as the agent's comment, and
 * is announced like the web's Resolve.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { commentThread, container, containerRepo, repo, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
const ids: Record<string, string> = {};
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
/** The diff the runner answers for every worktree: `AssetGrid.svelte` with line 43 added. */
const DIFF = ["diff --git a/src/AssetGrid.svelte b/src/AssetGrid.svelte", "--- a/src/AssetGrid.svelte", "+++ b/src/AssetGrid.svelte", "@@ -42,1 +42,2 @@", " <AssetCard {asset} />", "+onselect={select}", ""].join("\n");

type Answer = { ok: true; data: Record<string, any> } | { ok: false; code: string; error: string };
type Thread = { id: string; resolved: boolean; resolvedBy: { name: string; agent?: boolean } | null; sent: { agent: string; chatId: string | null; messageId: string | null; by: { id: string } | null } | null; comments: { body: string; author: { name: string } | null }[] };

/** What the runner relays from a box (`container`: its project; null: the workspace's box), for a turn or terminal of `who`. */
function call(request: Record<string, unknown>, opts: { who?: TestUser; container?: string | null; kind?: "turn" | "terminal"; ref?: string } = {}): Promise<Answer> {
	const who = opts.who ?? alex;
	const project = opts.container === undefined ? "menu" : opts.container;
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: project, kind: opts.kind ?? "turn", ref: opts.ref ?? "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: project, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}

const startThread = async (project: string, line: number, quote: string, body: string) => {
	const res = await alex.post(`/v1/workspaces/${wsId}/comments`, { container: project, anchor: { kind: "diff", repo: "atlas", path: "src/AssetGrid.svelte", line, side: "new", quote }, body });
	expect(res.status).toBe(200);
	return ((await res.json()) as Thread).id;
};
const threadOf = async (id: string) => ((await (await alex.get(`/v1/workspaces/${wsId}/comments?container=menu`)).json()) as { threads: Thread[] }).threads.find((x) => x.id === id)!;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.53.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	expect((await alex.put(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
	for (const p of [
		{ slug: "menu", title: "Menu" },
		{ slug: "kitchen", title: "Kitchen" },
	]) {
		const [row] = await db.insert(container).values({ workspaceId: wsId, instructions: p.title, createdBy: alex.id, status: "ready", ...p }).returning();
		ids[p.slug] = row!.id;
	}
	// The repository both projects have a worktree of.
	const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git", defaultBranch: "main" }).returning();
	for (const slug of ["menu", "kitchen"]) await db.insert(containerRepo).values({ containerId: ids[slug]!, repoId: rp!.id, mode: "worktree", branch: `ctr/${slug}`, base: "origin/main" });
	links.isOnline = () => true;
	links.version = () => "0.53.0";
	links.capabilities = () => caps;
	// The runner: every worktree's branch diff is `DIFF`; a chat turn never ends (the message stays queued or running).
	links.call = (async (_runner: string, method: string) => (method === "git.diff" ? { diff: DIFF } : { ok: true })) as never;
	links.openStream = (async () => ({ sid: "s1", runnerId, write() {}, close() {}, onData() {}, onEnd() {} })) as never;
	agents.resolve = (async () => ({ provider: "claude", model: null, effort: null, agentId: null, agentName: null })) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	cli = new BoxCli(t.deps);
}, 60_000);
afterAll(() => t.close());

describe("sent to the agent", () => {
	test("a project chat message naming threads records them as sent, with the chat and the message", async () => {
		const id = await startThread("menu", 43, "onselect={select}", "Shift-click should select a range.");
		const ctr = (await t.deps.db.select().from(container).where(eq(container.id, ids.menu!)))[0]!;
		const chatRow = await t.deps.chats.primary(wsId, ctr.id, alex.id);
		const res = await alex.post(`/v1/chats/${chatRow.id}/messages`, { text: "A review comment on the diff", commentThreads: [id] });
		expect(res.status).toBe(200);
		const item = (await res.json()) as { id: string };
		const thread = await threadOf(id);
		expect(thread.sent).toMatchObject({ agent: "Claude Code", chatId: chatRow.id, messageId: item.id, by: { id: alex.id } });
	});

	test("a thread of another project is refused, and nothing is sent", async () => {
		const other = await startThread("kitchen", 43, "onselect={select}", "Not this project's.");
		const ctr = (await t.deps.db.select().from(container).where(eq(container.id, ids.menu!)))[0]!;
		const chatRow = await t.deps.chats.primary(wsId, ctr.id, alex.id);
		const res = await alex.post(`/v1/chats/${chatRow.id}/messages`, { text: "Sneaky", commentThreads: [other] });
		expect(res.status).toBe(404);
		const [row] = await t.deps.db.select().from(commentThread).where(eq(commentThread.id, other));
		expect(row!.sentAt).toBeNull();
	});
});

describe("yard comments", () => {
	test("list shows only the box's project's open diff threads, with outdated from the diff", async () => {
		const current = await startThread("menu", 43, "onselect={select}", "Range select, please.");
		const stale = await startThread("menu", 43, "onselect={(range) => toggle(range)}", "This line changed since.");
		await startThread("kitchen", 43, "onselect={select}", "Kitchen's own.");
		const answer = await call({ op: "comments.list" });
		expect(answer.ok).toBe(true);
		const threads = (answer as { data: { threads: { id: string; outdated: boolean | null; repo: string; path: string; line: number; comments: { author: string; text: string }[]; url: string }[] } }).data.threads;
		const mine = new Set((await t.deps.db.select().from(commentThread).where(eq(commentThread.containerId, ids.menu!))).map((r) => r.id));
		expect(threads.every((x) => mine.has(x.id))).toBe(true);
		expect(threads.find((x) => x.id === current)).toMatchObject({ outdated: false, repo: "atlas", path: "src/AssetGrid.svelte", line: 43, comments: [{ author: "Alex Kim", text: "Range select, please." }] });
		expect(threads.find((x) => x.id === stale)?.outdated).toBe(true);
		expect(threads.find((x) => x.id === current)?.url).toContain("tab=changes");
	});

	test("refused in the workspace's box, for another project's thread, and for a viewer", async () => {
		const kitchen = await startThread("kitchen", 43, "onselect={select}", "Another project's.");
		const menu = await startThread("menu", 43, "onselect={select}", "Ours.");
		expect(await call({ op: "comments.list" }, { container: null })).toMatchObject({ ok: false, code: "project_box_only" });
		expect(await call({ op: "comments.resolve", thread: menu }, { container: null })).toMatchObject({ ok: false, code: "project_box_only" });
		expect(await call({ op: "comments.resolve", thread: kitchen })).toMatchObject({ ok: false, code: "comment_thread_not_found" });
		expect(await call({ op: "comments.reply", thread: kitchen, text: "hi" })).toMatchObject({ ok: false, code: "comment_thread_not_found" });
		expect(await call({ op: "comments.resolve", thread: menu }, { who: hannah })).toMatchObject({ ok: false, code: "forbidden" });
		// A viewer still reads them.
		expect((await call({ op: "comments.list" }, { who: hannah })).ok).toBe(true);
		const [k] = await t.deps.db.select().from(commentThread).where(eq(commentThread.id, kitchen));
		const [m] = await t.deps.db.select().from(commentThread).where(eq(commentThread.id, menu));
		expect(k!.resolvedAt).toBeNull();
		expect(m!.resolvedAt).toBeNull();
	});

	test("resolve from a turn: resolved by the turn's agent, its note as the agent's comment, announced live", async () => {
		const id = await startThread("menu", 43, "onselect={select}", "Shift-click should select a range.");
		const published: { name: string; payload: Thread }[] = [];
		t.deps.broker.subscribe(`ws:${wsId}`, { send: (text) => published.push(JSON.parse(text)) });
		const turnOf = t.deps.chats.turnOf.bind(t.deps.chats);
		t.deps.chats.turnOf = ((ref: string) => (ref === "turn-agent" ? { chatId: "cht_x", userId: alex.id, agent: { provider: "claude", agentId: null, agentName: null } } : turnOf(ref))) as never;
		try {
			const answer = await call({ op: "comments.resolve", thread: id, note: "Shift-click now selects the range (selection.svelte.ts)." }, { ref: "turn-agent" });
			expect(answer).toMatchObject({ ok: true, data: { id, resolved: true, resolvedBy: "Claude Code" } });
		} finally {
			t.deps.chats.turnOf = turnOf;
		}
		const thread = await threadOf(id);
		expect(thread.resolved).toBe(true);
		expect(thread.resolvedBy).toMatchObject({ name: "Claude Code", agent: true });
		expect(thread.comments.at(-1)).toMatchObject({ body: "Shift-click now selects the range (selection.svelte.ts).", author: { name: "Claude Code" } });
		expect(published.some((p) => p.name === "comment.thread" && p.payload.id === id && p.payload.resolved && p.payload.resolvedBy?.agent)).toBe(true);
	});

	test("from a person's terminal it is resolved as that person; a reply opens a resolved thread again", async () => {
		const id = await startThread("menu", 43, "onselect={select}", "Check the keyboard too.");
		expect(await call({ op: "comments.resolve", thread: id }, { kind: "terminal", ref: "term-1" })).toMatchObject({ ok: false, code: "session_expired" });
		const terminals = t.deps.terminals;
		const get = terminals.get.bind(terminals);
		terminals.get = ((ref: string) => (ref === "term-1" ? { userId: alex.id, workspaceId: wsId } : get(ref))) as never;
		try {
			expect(await call({ op: "comments.resolve", thread: id }, { kind: "terminal", ref: "term-1" })).toMatchObject({ ok: true, data: { resolved: true, resolvedBy: "Alex Kim" } });
			expect(await call({ op: "comments.reply", thread: id, text: "Reopening: Tab order is off." }, { kind: "terminal", ref: "term-1" })).toMatchObject({ ok: true, data: { resolved: false } });
		} finally {
			terminals.get = get;
		}
		const thread = await threadOf(id);
		expect(thread.resolved).toBe(false);
		expect(thread.comments.at(-1)).toMatchObject({ body: "Reopening: Tab order is off.", author: { name: "Alex Kim" } });
	});

	test("list --all includes the resolved ones", async () => {
		const open = ((await call({ op: "comments.list" })) as { data: { threads: { resolved: boolean }[] } }).data.threads;
		const all = ((await call({ op: "comments.list", all: true })) as { data: { threads: { resolved: boolean }[] } }).data.threads;
		expect(open.every((x) => !x.resolved)).toBe(true);
		expect(all.some((x) => x.resolved)).toBe(true);
		expect(all.length).toBeGreaterThan(open.length);
	});
});
