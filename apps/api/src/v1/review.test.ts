/**
 * The review digest is computed by the runner once per head and kept; a new head computes a new one. Read ticks
 * belong to the user who set them and hold only while the change keeps the content hash that was ticked.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ReviewChange, ReviewDigest, ReviewState } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { chat, chatMessage, container, containerRepo, repo, reviewDigest, runner, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import type { TurnEnd } from "../lib/chat/engine.ts";
import { describeReviewChanges } from "../lib/review-context.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let ctrId: string;
let head = "1".repeat(40);
const computed: string[] = [];
/** What `resolveActiveWorkspace` looks like at each head: the second head changes it, `api-key` stays the same. */
const bodyAt: Record<string, string> = {};
/** What was asked of the project's agent: no agent runs here. */
const asked: { chatId: string; text: string; id: string }[] = [];

const change = (id: string, contentHash: string): ReviewChange => ({
	id,
	group: "readFirst",
	kind: "Behaviour changed",
	paths: [id.split("#")[0]!],
	symbol: { name: id.split(":").pop()!, kind: "function" },
	additions: 3,
	deletions: 1,
	contentHash,
	reach: { callers: 2, testCallers: 0, through: null, measured: "text", note: "By text at 1111111; not checked one by one." },
	readAs: "TypeScript, structure",
	proof: null,
	meaning: null,
	risk: { score: 6, reason: "behaviour changed" },
	summary: "3 lines added, 1 line removed.",
	hunks: [],
});
const RESOLVE = "packages/api/src/auth/resolve-active-workspace.ts#function:resolveActiveWorkspace";
const API_KEY = "packages/db/src/utils/api-key.ts#function:shouldUpdateLastUsed";
const digestFor = (headSha: string): ReviewDigest => ({
	baseSha: "0".repeat(40),
	headSha,
	truncated: false,
	stats: { linesChanged: 8, linesToRead: 8, setupSteps: 1, foldedLines: 0, movedOrRepeated: 0, files: 2, parsers: ["TypeScript"], unparsed: [] },
	changes: [change(RESOLVE, bodyAt[headSha] ?? "h-resolve-1"), change(API_KEY, "h-api-key")],
	setup: [{ type: "envNew", title: "1 new env variable: OAUTH_ISSUER", detail: "Read at head and not at base.", paths: ["apps/server/src/env.ts"], snippet: "OAUTH_ISSUER=" }],
});
const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const review = async (who: TestUser) => json<ReviewState>(await who.get(`/v1/containers/${ctrId}/review`));
const ready = async (who: TestUser) => {
	const first = await review(who);
	await t.deps.review.settled();
	return { first, then: await review(who) };
};
const enc = encodeURIComponent;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	vic = await t.signUp("vic@northport.dev", "Vic");
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "vic@northport.dev", role: "member" }));
	await vic.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const d = t.deps.db;
	const [r] = await d.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.31.0", capabilities: {} as RunnerCapabilities }).returning();
	const [ws] = await d.insert(workspace).values({ orgId, slug: "status", name: "Status", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	await d.insert(workspaceMember).values({ workspaceId: ws!.id, userId: vic.id, role: "editor" }).onConflictDoNothing();
	const [rp] = await d.insert(repo).values({ orgId, slug: "openstatus", fullName: "openstatusHQ/openstatus", cloneUrl: "https://github.com/openstatusHQ/openstatus.git" }).returning();
	await d.insert(workspaceRepo).values({ workspaceId: ws!.id, repoId: rp!.id, status: "ready" });
	const [ctr] = await d.insert(container).values({ workspaceId: ws!.id, slug: "oauth", title: "OAuth for MCP", instructions: "x", status: "done", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	await d.insert(containerRepo).values({ containerId: ctrId, repoId: rp!.id, mode: "worktree", branch: "ctr/oauth", base: "origin/main", prNumber: 2650 });

	t.deps.chats.send = (async (row: { id: string }, _sender: unknown, input: { text: string; id: string }) => {
		asked.push({ chatId: row.id, text: input.text, id: input.id });
		return { id: input.id };
	}) as never;
	const { links } = t.deps;
	links.isOnline = () => true;
	links.version = () => "0.31.0";
	links.call = (async (_runner: string, method: string, params: { base?: string }) => {
		if (method === "git.status") return { head };
		if (method === "review.digest") {
			expect(params.base).toBe("origin/main");
			computed.push(head);
			return digestFor(head);
		}
		throw new Error(`unexpected ${method}`);
	}) as never;
}, 60_000);
afterAll(() => t.close());

describe("the review digest", () => {
	test("is pending while the runner computes it, then ready, and computed once per head", async () => {
		const { first, then } = await ready(alex);
		expect(first.status).toBe("pending");
		expect(first.repos).toEqual([{ slug: "openstatus", name: "openstatusHQ/openstatus", base: "origin/main", prNumber: 2650, prUrl: null }]);
		expect(then.status).toBe("ready");
		expect(then.digest?.changes.map((c) => c.id)).toEqual([RESOLVE, API_KEY]);
		await review(vic);
		await t.deps.review.settled();
		expect(computed).toEqual([head]);
	});

	test("a tick is per user and survives a reload", async () => {
		const res = await alex.put(`/v1/containers/${ctrId}/review/read/${enc(RESOLVE)}`, { contentHash: "h-resolve-1" });
		expect(res.status).toBe(200);
		await alex.put(`/v1/containers/${ctrId}/review/read/${enc(API_KEY)}`, { contentHash: "h-api-key" });
		expect(Object.keys((await review(alex)).reads).sort()).toEqual([RESOLVE, API_KEY].sort());
		expect((await review(vic)).reads).toEqual({});
	});

	test("a new head computes a new digest, and a tick on a change whose content moved clears itself", async () => {
		head = "2".repeat(40);
		bodyAt[head] = "h-resolve-2";
		const { first, then } = await ready(alex);
		expect(first.status).toBe("pending");
		expect(then.status).toBe("ready");
		expect(computed).toEqual(["1".repeat(40), head]);
		expect(Object.keys(then.reads)).toEqual([API_KEY]);
	});

	test("untick, and the checklist as Markdown", async () => {
		await alex.delete(`/v1/containers/${ctrId}/review/read/${enc(API_KEY)}`);
		expect((await review(alex)).reads).toEqual({});
		const { markdown } = await json<{ markdown: string }>(await alex.get(`/v1/containers/${ctrId}/review/checklist`));
		expect(markdown).toContain("## Before you deploy openstatusHQ/openstatus #2650 (2222222)");
		expect(markdown).toContain("- [ ] **1 new env variable: OAUTH_ISSUER**");
		expect(markdown).toContain("OAUTH_ISSUER=");
	});

	test("the agent is asked once for the explanations, and only the schema's two fields are kept", async () => {
		const [row] = await t.deps.db.select().from(reviewDigest).where(eq(reviewDigest.headSha, "2".repeat(40)));
		expect(row!.explanationStatus).toBe("queued");
		// One request per digest: the first head's and the second's.
		expect(asked.map((a) => a.id)).toContain(row!.explanationItemId!);
		const item = asked.find((a) => a.id === row!.explanationItemId)!;
		expect(item.text).toContain("```json review-explanations");
		expect(item.text).toContain("I can't mark anything read or approve the pull request.");
		const [c] = await t.deps.db.select().from(chat).where(eq(chat.id, item.chatId));
		const reply = async (text: string) => {
			await t.deps.db.insert(chatMessage).values({ chatId: c!.id, seq: Date.now() % 1_000_000, role: "agent", text });
			const end = { chat: c!, mode: "chat", userId: alex.id, ok: true, cancelled: false, questions: [], error: null, todos: [], continues: false, held: false, turnId: "trn_x", itemId: row!.explanationItemId, background: [] } as unknown as TurnEnd;
			for (const hook of t.deps.chats.turnEnded) await hook(end);
		};
		// Fields beyond the two are refused whole: there is no way to move, fold or tick through it.
		await reply('I wrote the brief.\n\n```json review-explanations\n{ "whatChanged": [], "perChange": {}, "groups": { "x": "folded" } }\n```');
		expect((await review(alex)).explanations).toBeNull();
		await reply(`I wrote the brief.\n\n\`\`\`json review-explanations\n${JSON.stringify({ whatChanged: [{ text: "Soft-deleted users stop resolving a workspace.", changeIds: [RESOLVE, "made/up#id"] }], perChange: { [RESOLVE]: "Now requires deletedAt to be empty.", "made/up#id": "x" } })}\n\`\`\``);
		const state = await review(alex);
		expect(state.status).toBe("ready");
		expect(state.explanations).toEqual({ whatChanged: [{ text: "Soft-deleted users stop resolving a workspace.", changeIds: [RESOLVE] }], perChange: { [RESOLVE]: "Now requires deletedAt to be empty." } });
	});

	test("asking about a change gives the agent its paths, hunks and reach from the digest", async () => {
		const { lines, notes } = await describeReviewChanges(t.deps, ctrId, [{ repo: "openstatus", changeId: RESOLVE }, { repo: "openstatus", changeId: "not/in#digest" }]);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("you cannot mark anything read or approve");
		expect(notes[0]!.text).toContain("Paths: packages/api/src/auth/resolve-active-workspace.ts");
		expect(notes[0]!.text).toContain("Reach: 2 callers outside tests");
		expect(notes[0]!.text).toContain("By text at 1111111");
	});

	test("a runner too old for the digest says so", async () => {
		t.deps.links.version = () => "0.30.0";
		head = "3".repeat(40);
		const state = await review(alex);
		expect(state.error).toContain("0.31.0");
		t.deps.links.version = () => "0.31.0";
	});
});
