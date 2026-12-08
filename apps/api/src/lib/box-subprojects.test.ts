/**
 * Sub-projects from a project's box: `yard project create` makes a sub-project of the box's project by default
 * (`--parent`, `--top-level`), `--batch` makes many at once under their own per-turn limit, `yard project family` lists
 * the parent, siblings and sub-projects, and `yard project message|note --parent|--siblings|--children` reaches all
 * of them in one call. None of this starts an agent, and none of it is crew delegation.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { and, eq, isNotNull } from "drizzle-orm";
import * as Y from "yjs";
import { chat, chatMessage, chatQueue, container, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli, PROJECTS_PER_TURN, SUBPROJECTS_PER_TURN } from "./box-cli.ts";
import { familySection } from "./chat/prompt.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
const ids: Record<string, string> = {};
const docs = new Map<string, Y.Doc>();
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

/** What `box.call` answered: `data` when it worked, `code` and `error` when it was refused. */
// biome-ignore lint/suspicious/noExplicitAny: each op answers its own shape
type Answer = { ok: boolean; data: any; code?: string; error?: string };
/** What the runner relays from the box of project `box`, for turn `turn`. */
function call(box: string, turn: string, request: Record<string, unknown>, who: TestUser = alex): Promise<Answer> {
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: box, kind: "turn", ref: turn, ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: box, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, data: {}, code: err.code, error: err.message }),
	);
}
const rowOf = async (slug: string) => (await t.deps.db.select().from(container).where(and(eq(container.workspaceId, wsId), eq(container.slug, slug))))[0]!;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	for (const p of [
		{ slug: "review", title: "Security review", status: "done" as const },
		{ slug: "other", title: "Other work", status: "ready" as const },
	]) {
		const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, instructions: p.title, createdBy: alex.id, ...p }).returning();
		ids[p.slug] = row!.id;
	}
	const { links } = t.deps;
	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as typeof links.call;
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

describe("yard project create", () => {
	test("makes a sub-project of the box's project; --parent names another; --top-level makes none", async () => {
		const child = await call("review", "turn-1", { op: "projects.create", title: "SSRF in the image proxy", instructions: "Allow-list the hosts." });
		expect(child).toMatchObject({ ok: true, data: { parent: "review" } });
		expect((await rowOf(String((child as { data: { project: string } }).data.project))).parentId).toBe(ids.review!);
		const elsewhere = await call("review", "turn-1", { op: "projects.create", title: "Billing copy", instructions: "Copy.", parent: "other" });
		expect((await rowOf(String((elsewhere as { data: { project: string } }).data.project))).parentId).toBe(ids.other!);
		const top = await call("review", "turn-1", { op: "projects.create", title: "Unrelated", instructions: "Something else.", topLevel: true });
		expect(top).toMatchObject({ ok: true, data: { parent: null } });
		expect((await rowOf(String((top as { data: { project: string } }).data.project))).parentId).toBeNull();
		// Unstarted, and not crew children: no child chats anywhere.
		expect((await rowOf(String((child as { data: { project: string } }).data.project))).unstarted).toBe(true);
		expect(await t.deps.db.select({ id: chat.id }).from(chat).where(isNotNull(chat.parentChatId))).toHaveLength(0);
	});

	test("the 3-per-turn limit holds for top-level projects only", async () => {
		for (let i = 0; i < PROJECTS_PER_TURN; i++) expect((await call("other", "turn-top", { op: "projects.create", title: `Top ${i}`, instructions: "x", topLevel: true })).ok).toBe(true);
		expect(await call("other", "turn-top", { op: "projects.create", title: "Top again", instructions: "x", topLevel: true })).toMatchObject({ ok: false, code: "project_limit" });
		// Sub-projects in the same turn still go.
		expect((await call("other", "turn-top", { op: "projects.create", title: "Under other", instructions: "x" })).ok).toBe(true);
	});
});

describe("yard project create --batch", () => {
	test("100 lines make 100 unstarted sub-projects in one call, with one chat line; the 101st is refused", async () => {
		const audit = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "audit", title: "Audit", instructions: "Audit", status: "done", createdBy: alex.id }).returning();
		const items = Array.from({ length: SUBPROJECTS_PER_TURN }, (_, i) => ({ title: `Finding ${i + 1}`, instructions: `Fix finding ${i + 1}.` }));
		const res = await call("audit", "turn-batch", { op: "projects.createBatch", items });
		expect(res.ok).toBe(true);
		expect((res as { data: { created: unknown[] } }).data.created).toHaveLength(100);
		const kids = await t.deps.db.select().from(container).where(eq(container.parentId, audit[0]!.id));
		expect(kids).toHaveLength(100);
		expect(kids.every((k) => k.unstarted)).toBe(true);
		const queued = await t.deps.db.select({ id: chatQueue.id }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).innerJoin(container, eq(container.id, chat.containerId)).where(eq(container.parentId, audit[0]!.id));
		expect(queued).toHaveLength(0);
		const lines = await t.deps.db.select({ text: chatMessage.text }).from(chatMessage).innerJoin(chat, eq(chat.id, chatMessage.chatId)).where(and(eq(chat.containerId, audit[0]!.id), eq(chatMessage.role, "system")));
		expect(lines.map((l) => l.text)).toEqual(["100 sub-projects of Audit created."]);
		const more = await call("audit", "turn-batch", { op: "projects.createBatch", items: [{ title: "One more", instructions: "" }] });
		expect(more).toMatchObject({ ok: false, code: "subproject_limit" });
		expect((more as { error: string }).error).toContain(String(SUBPROJECTS_PER_TURN));
		// A hundred whole project creations, each some 90 queries on PGlite: about 5 s on its own, more next to other files.
	}, 30_000);
});

describe("family", () => {
	let a: string;
	let b: string;
	let c: string;
	beforeAll(async () => {
		const made = await call("review", "turn-fam", { op: "projects.createBatch", items: [{ title: "Sibling A", instructions: "A" }, { title: "Sibling B", instructions: "B" }, { title: "Sibling C", instructions: "C" }] });
		[a, b, c] = (made as { data: { created: { project: string }[] } }).data.created.map((x) => x.project) as [string, string, string];
		// B has been started, and is ready for messages; A and C are not started.
		await t.deps.db.update(container).set({ unstarted: false, status: "ready" }).where(eq(container.slug, b));
	});

	test("yard project family lists the parent, siblings and sub-projects; a lone project has none", async () => {
		const fam = await call(a, "turn-a", { op: "projects.family" });
		expect(fam.ok).toBe(true);
		const data = (fam as { data: Record<string, any> }).data;
		expect(data.parent).toMatchObject({ project: "review", title: "Security review", status: "done" });
		expect(data.siblings.map((s: { project: string }) => s.project)).toEqual(expect.arrayContaining([b, c]));
		expect(data.siblings.map((s: { project: string }) => s.project)).not.toContain(a);
		expect(data.children).toEqual([]);
		const parent = (await call("review", "turn-r", { op: "projects.family" })) as { data: Record<string, any> };
		expect(parent.data.children.map((s: { project: string }) => s.project)).toEqual(expect.arrayContaining([a, b, c]));
		const lone = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "lone", title: "Lone", instructions: "", status: "ready", createdBy: alex.id }).returning();
		expect((await call(lone[0]!.slug, "turn-l", { op: "projects.family" })).ok).toBe(true);
		expect((await call(lone[0]!.slug, "turn-l", { op: "projects.family" })) as unknown).toMatchObject({ data: { parent: null, siblings: [], children: [] } });
	});

	test("message --siblings reaches every open sibling in one call, counted once, marked as from a sibling", async () => {
		const res = await call(a, "turn-msg", { op: "projects.message", family: "siblings", text: "I am changing apps/api/src/media/proxy.ts; hold off on it." });
		expect(res.ok).toBe(true);
		const sent = (res as { data: { sent: { project: string; waiting: boolean; delivered: string; file?: string }[] } }).data.sent;
		// The SSRF sub-project made earlier is a sibling too.
		expect(sent.map((s) => s.project).sort()).toEqual([b, c, "ssrf-in-the-image-proxy"].sort());
		// C is not started: only posted, with a note on its canvas. B is started: its agent is woken.
		expect(sent.find((s) => s.project === c)).toMatchObject({ waiting: true, delivered: "posted" });
		expect(sent.find((s) => s.project === c)!.file).toBeTruthy();
		expect(sent.find((s) => s.project === b)!.waiting).toBe(false);
		expect(await t.deps.limiter.count(`box-message:turn-msg`, 24 * 3600_000)).toBe(1);
		// The message in C's chat says it is from a sibling.
		const [inC] = await t.deps.db.select({ meta: chatMessage.meta }).from(chatMessage).innerJoin(chat, eq(chat.id, chatMessage.chatId)).where(and(eq(chat.containerId, (await rowOf(c)).id), eq(chatMessage.role, "user")));
		expect(inC!.meta.fromProject).toMatchObject({ slug: a, relation: "sibling" });
	});

	test("--parent and --children work the same way, and notes reach the family", async () => {
		const up = await call(a, "turn-up", { op: "projects.message", family: "parent", text: "Done with the proxy.", wake: false });
		expect(up).toMatchObject({ ok: true, data: { family: "parent", sent: [{ project: "review" }] } });
		const down = await call("review", "turn-down", { op: "projects.note", family: "children", title: "Shared findings", markdown: "See findings.csv" });
		expect(down.ok).toBe(true);
		expect((down as { data: { noted: unknown[] } }).data.noted.length).toBeGreaterThanOrEqual(3);
		// A project with no parent.
		expect(await call("other", "turn-none", { op: "projects.message", family: "parent", text: "Hello" })).toMatchObject({ ok: false, code: "no_family" });
	});

	test("with agent messaging turned off for the workspace, family messages are refused", async () => {
		await t.deps.db.update(workspace).set({ agentsMayMessage: false }).where(eq(workspace.id, wsId));
		for (const family of ["parent", "siblings", "children"]) expect(await call(a, `turn-off-${family}`, { op: "projects.message", family, text: "Hello" })).toMatchObject({ ok: false, code: "agents_may_not_message" });
		await t.deps.db.update(workspace).set({ agentsMayMessage: true }).where(eq(workspace.id, wsId));
	});

	test("project list shows sub-projects under their parent", async () => {
		const list = (await call("review", "turn-list", { op: "projects.list" })) as unknown as { data: { projects: { project: string; parent: string | null; depth: number }[] } };
		const at = list.data.projects.findIndex((p) => p.project === "review");
		const kid = list.data.projects.find((p) => p.project === a)!;
		expect(kid).toMatchObject({ parent: "review", depth: 1 });
		expect(list.data.projects.findIndex((p) => p.project === a)).toBeGreaterThan(at);
	});
});

describe("the prompt's family section", () => {
	test("names the parent and siblings, at most 20 then 'and N more'; nothing without a family", () => {
		expect(familySection(undefined)).toBe("");
		expect(familySection({ parent: null, siblings: [], children: [] })).toBe("");
		const siblings = Array.from({ length: 25 }, (_, i) => ({ slug: `s${i}`, title: `Sibling ${i}`, status: "draft", branch: `ctr/s${i}` }));
		const text = familySection({ parent: { slug: "review", title: "Security review", status: "done", branch: "ctr/security-review" }, siblings, children: [] });
		expect(text).toContain("# Your project family");
		expect(text).toContain("review · “Security review” · done · ctr/security-review");
		expect(text).toContain("s19 · “Sibling 19”");
		expect(text).not.toContain("s20 · ");
		expect(text).toContain("and 5 more");
		expect(text).toContain("yard project message --siblings");
		expect(text).toContain("not crew children");
	});
});
