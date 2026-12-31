/**
 * "Who reviews" (workspace settings → Agents): when a turn of a project's agent ends having changed the project's diff,
 * the workspace's reviewer agent reads that diff before a person does and comments on its lines. It runs as a child
 * chat of the project's chat (`kind: second_opinion`, which the project's own agent never sees), inside the project's
 * box like any turn, on the account of the person whose turn it was. Its reply carries a `json yard-review` block;
 * each comment that lands on a line of the diff becomes a diff-line comment thread written as that agent, and one
 * short line goes to the project's chat. The state is `container.review`: `reviewing`, then `done` or `failed`.
 *
 * Bounded: one review at a time per project, none when the diff is what the last review read (a hash of the diffs),
 * and never anything that holds the project up: a failure is shown, nothing waits on it.
 */
import { createHash } from "node:crypto";
import type { CommentThread } from "@yard/shared/contract";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { chat, chatMessage, comment, commentThread, containerRepo, repo, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { TurnEnd } from "./chat/engine.ts";
import type { ContainerRow } from "./containers.ts";

/** Opens the request: the reviewer's chat shows one system line for it instead of its text. */
export const DIFF_REVIEW_MARK = "<!-- yard:diff-review -->";
/** Comments kept from one review. */
export const MAX_REVIEW_COMMENTS = 15;
/** Lines of diff read per repository, for the hash and the lines' text. */
const DIFF_LINES = 20_000;
const QUOTE = 300;

export const DiffReviewReply = z.object({
	summary: z.string().trim().max(400).default(""),
	comments: z
		.array(
			z.object({
				repo: z.string().max(64),
				path: z.string().min(1).max(1000),
				line: z.number().int().min(1).max(10_000_000),
				side: z.enum(["old", "new"]).default("new"),
				body: z.string().trim().min(1).max(4000),
			}),
		)
		.max(100)
		.default([]),
});
export type DiffReviewReply = z.infer<typeof DiffReviewReply>;

/** The reply's `json yard-review` block, when it is there and fits; null otherwise. */
export function parseDiffReview(reply: string): DiffReviewReply | null {
	const block = reply.match(/```json yard-review[^\n]*\n([\s\S]*?)\n```/)?.[1];
	if (!block) return null;
	try {
		const parsed = DiffReviewReply.safeParse(JSON.parse(block));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

/**
 * The lines of a unified diff by file, side and number, as the Changes tab numbers them (`new` for added and unchanged
 * lines, `old` for removed ones), keyed `<path>\0<side>:<line>`, each with its text without the `+`/`-`/` `.
 */
export function diffLineIndex(diff: string): Map<string, string> {
	const out = new Map<string, string>();
	let path: string | null = null;
	let oldPath: string | null = null;
	let oldNo = 0;
	let newNo = 0;
	let inHunk = false;
	for (const raw of diff.replace(/\r\n?/g, "\n").split("\n")) {
		if (raw.startsWith("diff --git ")) {
			inHunk = false;
			oldPath = null;
			path = raw.match(/^diff --git a\/.* b\/(.*)$/)?.[1] ?? null;
			continue;
		}
		const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
		if (hunk) {
			oldNo = Number(hunk[1]);
			newNo = Number(hunk[2]);
			inHunk = true;
			continue;
		}
		if (!inHunk) {
			if (raw.startsWith("--- a/")) oldPath = raw.slice(6);
			else if (raw.startsWith("+++ b/")) path = raw.slice(6);
			else if (raw === "+++ /dev/null") path = oldPath ?? path;
			continue;
		}
		if (!path) continue;
		if (raw.startsWith("+")) out.set(`${path}\0new:${newNo++}`, raw.slice(1));
		else if (raw.startsWith("-")) out.set(`${path}\0old:${oldNo++}`, raw.slice(1));
		else if (raw.startsWith(" ")) {
			out.set(`${path}\0new:${newNo}`, raw.slice(1));
			oldNo++;
			newNo++;
		}
	}
	return out;
}

/** What the reviewer is asked: where each worktree is and what it is compared against, and the shape of its answer. */
export function reviewRequest(title: string, repos: { slug: string; base: string }[]): string {
	return [
		DIFF_REVIEW_MARK,
		`You are this workspace's reviewer. The agent of the project “${title}” just changed its code. Read the diff before a person does and comment on the lines that need it: bugs, missing cases, security problems, things that do not do what the spec asks. Do not comment on style a formatter would settle.`,
		"",
		"The worktrees and what each is compared against:",
		...repos.map((r) => `Review: ${r.slug} against ${r.base}`),
		"",
		"Read each with `git -C <worktree> diff <base>...` (and `git -C <worktree> status` for new files). Line numbers are those of the diff: the new file's for added and unchanged lines (`side: new`), the old file's for removed ones (`side: old`).",
		"",
		"Do not change any file, do not commit, push or merge. Reply in exactly this shape and nothing else:",
		"",
		"```json yard-review",
		'{ "summary": "<one sentence: what you found>", "comments": [{ "repo": "<worktree>", "path": "<file path in the repository>", "line": 12, "side": "new", "body": "<what is wrong and what to do>" }] }',
		"```",
		"",
		`At most ${MAX_REVIEW_COMMENTS} comments, each on a line of the diff. No comments is a fine answer when nothing needs one.`,
	].join("\n");
}

type ReviewRow = NonNullable<ContainerRow["review"]>;
type Worktree = { slug: string; base: string; diff: string };

/**
 * The project's worktrees, each with its diff against its base: what the Changes tab shows as Branch. `only`: just
 * these worktrees (by directory name). Calls the workspace's runner, which must be online.
 */
export async function branchDiffs(deps: Pick<AppDeps, "db" | "links">, ws: { id: string; runnerId: string | null }, ctr: { id: string; slug: string }, only?: ReadonlySet<string>): Promise<Worktree[]> {
	const rows = await deps.db.select({ link: containerRepo, slug: repo.slug }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, ctr.id), eq(containerRepo.mode, "worktree")));
	const out: Worktree[] = [];
	for (const { link, slug } of rows) {
		if (link.stats?.removed) continue;
		const dir = link.dir || slug;
		if (only && !only.has(dir)) continue;
		const { diff } = await deps.links.call(ws.runnerId!, "git.diff", { root: { workspaceId: ws.id, scope: "worktree", container: ctr.slug, repo: dir }, target: `base:${link.base}`, maxLines: DIFF_LINES }, { timeoutMs: 60_000 });
		out.push({ slug: dir, base: link.base, diff });
	}
	return out.sort((a, b) => a.slug.localeCompare(b.slug));
}

export class DiffReviewer {
	/** Projects whose review is being started: a second turn end in the meantime starts none. */
	private readonly starting = new Set<string>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.chats.turnEnded.push((end) => this.onTurnEnd(end));
	}

	private async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!end.chat.containerId || end.continues || end.held) return;
		const ctr = await this.deps.containers.byId(end.chat.containerId);
		if (!ctr) return;
		if (ctr.review?.chatId === end.chat.id) {
			if (ctr.review.state === "reviewing") await this.finish(ctr, ctr.review, end);
			return;
		}
		if (end.chat.kind !== "main" || !end.ok || end.cancelled) return;
		// Not awaited: reading the diffs takes runner calls, and the chat's next turn does not wait on them.
		void this.start(ctr, end).catch((err) => console.error(JSON.stringify({ tag: "diff_review_failed", containerId: ctr.id, error: String(err) })));
	}

	private diffs(ws: typeof workspace.$inferSelect, ctr: ContainerRow): Promise<Worktree[]> {
		return branchDiffs(this.deps, ws, ctr);
	}

	private async start(ctr: ContainerRow, end: TurnEnd): Promise<void> {
		const { db, links, crew, agents, chats, containers } = this.deps;
		if (ctr.closedAt || ctr.deletedAt || this.starting.has(ctr.id)) return;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, ctr.workspaceId));
		if (!ws?.reviewerAgentId || ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) return;
		const agent = (await crew.agents(ws.id)).find((a) => a.id === ws.reviewerAgentId && a.enabled);
		if (!agent) return;
		// One at a time: a review still at work reads the next diff at the turn after it.
		if (ctr.review?.state === "reviewing" && ctr.review.chatId) {
			const running = await chats.byId(ctr.review.chatId);
			if (running && !running.closedAt && (await chats.working(running))) return;
		}
		this.starting.add(ctr.id);
		try {
			const trees = await this.diffs(ws, ctr);
			if (!trees.some((t) => t.diff.trim())) return;
			const fingerprint = createHash("sha256").update(trees.map((t) => `${t.slug}\0${t.base}\0${t.diff}`).join("\0\0")).digest("hex");
			if (ctr.review?.fingerprint === fingerprint) return;
			const base: Omit<ReviewRow, "state" | "chatId"> = { agent: agent.name, agentId: agent.id, comments: 0, summary: null, error: null, at: new Date().toISOString(), fingerprint };
			const [person] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, end.userId));
			if (!person) return;
			const failed = (err: unknown) => containers.setReview(ctr.id, { ...base, state: "failed", chatId: null, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
			try {
				// Said now, rather than as a turn that fails a moment later: no account of the person's for that agent.
				await agents.resolve(person.id, { agentId: agent.id }, { workspaceId: ws.id, containerId: ctr.id });
			} catch (err) {
				await failed(err);
				return;
			}
			const [made] = await db.insert(chat).values({ workspaceId: ws.id, containerId: ctr.id, userId: person.id, parentChatId: end.chat.id, kind: "second_opinion", sourceSeq: end.chat.nextSeq - 1, blockTitle: `Review by ${agent.name}` }).returning();
			chats.announce(made!);
			await containers.setReview(ctr.id, { ...base, state: "reviewing", chatId: made!.id });
			try {
				await chats.send(made!, person, { text: reviewRequest(ctr.title, trees), agentId: agent.id }, "chat");
			} catch (err) {
				await failed(err);
			}
		} finally {
			this.starting.delete(ctr.id);
		}
	}

	/** The reviewer's turn ended: its comments become line threads, and the project's chat hears one line. */
	private async finish(ctr: ContainerRow, review: ReviewRow, end: TurnEnd): Promise<void> {
		const { db, containers, chats, links } = this.deps;
		const fail = (error: string) => containers.setReview(ctr.id, { ...review, state: "failed", error, at: new Date().toISOString() });
		if (!end.ok) return void (await fail(end.cancelled ? "The review was stopped." : (end.error?.message ?? "The review failed.").slice(0, 300)));
		const [reply] = await db.select({ text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, end.chat.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
		const parsed = parseDiffReview(reply?.text ?? "");
		if (!parsed) return void (await fail("The reviewer did not answer in the expected shape."));

		const [ws] = await db.select().from(workspace).where(eq(workspace.id, ctr.workspaceId));
		const trees = ws?.runnerId && links.isOnline(ws.runnerId) ? await this.diffs(ws, ctr).catch(() => []) : [];
		const lines = new Map(trees.map((t) => [t.slug, diffLineIndex(t.diff)]));
		let posted = 0;
		for (const said of parsed.comments) {
			if (posted >= MAX_REVIEW_COMMENTS) break;
			// Only on a line the diff has: anywhere else it would land on nothing.
			const text = lines.get(said.repo)?.get(`${said.path}\0${said.side}:${said.line}`);
			if (text === undefined) continue;
			const anchor = { kind: "diff" as const, repo: said.repo, path: said.path, line: said.line, side: said.side, quote: text.slice(0, QUOTE) };
			const [thread] = await db.insert(commentThread).values({ workspaceId: ctr.workspaceId, containerId: ctr.id, anchor, createdBy: null }).returning();
			const [row] = await db.insert(comment).values({ threadId: thread!.id, userId: null, agentId: review.agentId, agentName: review.agent, body: said.body }).returning();
			const dto: CommentThread = {
				id: thread!.id,
				workspaceId: thread!.workspaceId,
				containerId: ctr.id,
				anchor,
				resolved: false,
				resolvedBy: null,
				createdAt: thread!.createdAt.toISOString(),
				comments: [{ id: row!.id, author: { id: review.agentId, name: review.agent }, body: row!.body, attachments: [], createdAt: row!.createdAt.toISOString(), editedAt: null, deleted: false, reactions: [] }],
				sent: null,
				muted: false,
			};
			this.deps.broker.publish(`ws:${ctr.workspaceId}`, "comment.thread", dto);
			posted++;
		}
		const summary = parsed.summary || null;
		const parent = end.chat.parentChatId ? await chats.byId(end.chat.parentChatId) : null;
		if (parent && !parent.closedAt) {
			const where = posted ? `${posted} comment${posted === 1 ? "" : "s"} on lines, in Changes` : "no comments";
			await chats.post(parent, { role: "system", text: `${review.agent} reviewed the diff: ${where}.${summary ? ` ${summary}` : ""}` }).catch(() => {});
		}
		await containers.setReview(ctr.id, { ...review, state: "done", comments: posted, summary, error: null, at: new Date().toISOString() });
	}
}
