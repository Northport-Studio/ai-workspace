/**
 * `yard comments …` in a project's box: the project's agent reads the comments people left on lines of its diff (the
 * Changes tab), answers them and resolves what it addressed. Only the box's own project's threads are seen; a viewer's
 * session reads and changes nothing more than it could on the page. Changes go through `lib/comments.ts`, the same code
 * as the web's Answer and Resolve, so notifications settle and the Changes tab updates live.
 */
import { AGENT_CATALOG } from "@yard/shared/contract";
import { canEditWorkspace, projectHref, RequestError, type WorkspaceRole } from "@yard/shared";
import type { BoxCliOp, BoxCommentThread } from "@yard/shared/protocol";
import { and, asc, eq } from "drizzle-orm";
import { commentThread, org, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { addComment, announceThread, type CommentActor, setThreadResolved, tellAboutComment, threadDto, type ThreadRow } from "./comments.ts";
import { branchDiffs, diffLineIndex } from "./diff-reviewer.ts";

type CommentsOp = Extract<BoxCliOp, { op: `comments.${string}` }>;

export const isCommentsOp = (request: BoxCliOp): request is CommentsOp => request.op.startsWith("comments.");

/** The line as a diff comment's `quote` keeps it. */
const QUOTE = 300;

interface Caller {
	workspace: { id: string; name: string; slug: string; orgId: string; runnerId: string | null };
	role: WorkspaceRole;
	userId: string;
	kind: "turn" | "terminal";
	/** The turn or terminal. */
	ref: string;
	/** The box's project (its slug); null in the workspace's box. */
	container: string | null;
}

export async function commentsBoxOp(deps: AppDeps, caller: Caller, request: CommentsOp): Promise<unknown> {
	const { db, containers, chats, links } = deps;
	if (!caller.container) throw new RequestError(400, "project_box_only", "yard comments works in a project's box: it reads and resolves the comments on that project's diff (its Changes tab).");
	const ctr = await containers.bySlug(caller.workspace.id, caller.container);
	if (!ctr || ctr.closedAt || ctr.deletedAt) throw new RequestError(404, "project_not_found", `There is no open project ${caller.container} in this workspace.`);
	const [orgRow] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, caller.workspace.orgId));
	const base = deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "");
	const urlOf = (row: ThreadRow) => `${base}${projectHref(orgRow?.slug ?? "", caller.workspace.slug, ctr.slug, row.anchor.kind === "page" ? { tab: "pages", page: row.anchor.path, comment: row.id } : { tab: "changes", comment: row.id })}`;
	/** Version numbers of the pages threads are on, by `path`: the number of the commit each was made on. */
	const versionsOf = async (rows: ThreadRow[]): Promise<Map<string, string[]>> => {
		const out = new Map<string, string[]>();
		const runnerId = caller.workspace.runnerId;
		const paths = new Set(rows.flatMap((r) => (r.anchor.kind === "page" && r.anchor.sha ? [r.anchor.path] : [])));
		if (!paths.size || !runnerId || !links.isOnline(runnerId)) return out;
		for (const path of paths) {
			const log = await links.call(runnerId, "git.log", { root: { workspaceId: caller.workspace.id, scope: "container", container: ctr.slug }, limit: 500, path }).catch(() => null);
			// Oldest first, so a commit's index is its version less one.
			if (log) out.set(path, log.commits.map((c) => c.sha).reverse());
		}
		return out;
	};

	/** Each thread with whether its line still reads as it did in the diff the Changes tab shows (Branch); null when it cannot be read now. */
	const outdatedOf = async (rows: ThreadRow[]): Promise<Map<string, boolean | null>> => {
		const out = new Map<string, boolean | null>(rows.map((r) => [r.id, null]));
		const runnerId = caller.workspace.runnerId;
		if (!rows.length || !runnerId || !links.isOnline(runnerId)) return out;
		const repos = new Set(rows.map((r) => (r.anchor.kind === "diff" ? r.anchor.repo : "")));
		const trees = await branchDiffs(deps, { id: caller.workspace.id, runnerId }, ctr, repos).catch(() => null);
		if (!trees) return out;
		const lines = new Map(trees.map((t) => [t.slug, diffLineIndex(t.diff)]));
		for (const r of rows) {
			if (r.anchor.kind !== "diff") continue;
			const index = lines.get(r.anchor.repo);
			// A worktree that is gone has no diff: everything on it is outdated.
			const text = index?.get(`${r.anchor.path}\0${r.anchor.side}:${r.anchor.line}`);
			out.set(r.id, text === undefined || text.slice(0, QUOTE) !== r.anchor.quote);
		}
		return out;
	};

	const show = async (row: ThreadRow, outdated: boolean | null, versions: Map<string, string[]> = new Map()): Promise<BoxCommentThread> => {
		const dto = await threadDto(deps, row);
		const anchor = dto.anchor.kind === "diff" ? dto.anchor : null;
		const page = dto.anchor.kind === "page" ? dto.anchor : null;
		const shas = page ? versions.get(page.path) : undefined;
		const at = page?.sha && shas ? shas.findIndex((s) => s.startsWith(page.sha!)) : -1;
		return {
			kind: page ? "page" : "diff",
			...(page ? { page: { version: at >= 0 ? at + 1 : null, sha: page.sha, pin: pinAt(page), quote: page.quote ?? "" } } : {}),
			id: dto.id,
			repo: anchor?.repo ?? "",
			path: anchor?.path ?? page?.path ?? "",
			line: anchor?.line ?? 0,
			side: anchor?.side ?? "new",
			quote: anchor?.quote ?? "",
			outdated,
			resolved: dto.resolved,
			resolvedBy: dto.resolvedBy?.name ?? null,
			sentAt: dto.sent?.at ?? null,
			comments: dto.comments.filter((c) => !c.deleted).map((c) => ({ author: c.author?.name ?? "Someone who left", agent: isAgentComment(c.author?.id), text: c.body, at: c.createdAt })),
			url: urlOf(row),
		};
	};

	/** One of this project's diff threads, by its id; any other is not there. */
	const threadOf = async (id: string): Promise<ThreadRow> => {
		const [row] = await db.select().from(commentThread).where(and(eq(commentThread.id, id), eq(commentThread.containerId, ctr.id)));
		if (!row || row.workspaceId !== caller.workspace.id || (row.anchor.kind !== "diff" && row.anchor.kind !== "page")) throw new RequestError(404, "comment_thread_not_found", `There is no comment ${id} on this project's diff or pages (yard comments list shows them).`);
		return row;
	};

	/** Who writes: the turn's agent (by the name the chat gives it), or the person in their own terminal. */
	const actor = (): { by: CommentActor; name: string; userId: string | null } => {
		const turn = caller.kind === "turn" ? chats.turnOf(caller.ref) : null;
		if (turn?.agent) {
			const name = turn.agent.agentName ?? AGENT_CATALOG.find((a) => a.provider === turn.agent!.provider)?.name ?? "The agent";
			return { by: { agent: { id: turn.agent.agentId ?? null, name } }, name, userId: null };
		}
		return { by: { userId: caller.userId }, name: "", userId: caller.userId };
	};

	const write = () => {
		if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot answer or resolve its comments.");
	};

	/** Tells the others in the thread (and anyone `@`-mentioned) about an answer. */
	const tell = async (row: ThreadRow, who: ReturnType<typeof actor>, text: string) => {
		const name = who.name || (await db.select({ name: user.name }).from(user).where(eq(user.id, caller.userId)))[0]?.name || "Someone";
		await tellAboutComment(deps, { orgId: caller.workspace.orgId, workspaceName: caller.workspace.name }, row, { id: who.userId, name }, text, true).catch(() => {});
	};

	switch (request.op) {
		case "comments.list": {
			const rows = (await db.select().from(commentThread).where(and(eq(commentThread.workspaceId, caller.workspace.id), eq(commentThread.containerId, ctr.id))).orderBy(asc(commentThread.createdAt)).limit(500)).filter((r) => (r.anchor.kind === "diff" || r.anchor.kind === "page") && (request.all || !r.resolvedAt));
			const outdated = await outdatedOf(rows);
			const versions = await versionsOf(rows);
			return { project: ctr.slug, threads: await Promise.all(rows.map((r) => show(r, r.anchor.kind === "page" ? false : (outdated.get(r.id) ?? null), versions))) };
		}
		case "comments.reply": {
			write();
			const row = await threadOf(request.thread);
			const who = actor();
			const next = await addComment(deps, row, who.by, request.text);
			await tell(next, who, request.text);
			await announceThread(deps, next);
			return show(next, (await outdatedOf([next])).get(next.id) ?? null);
		}
		case "comments.resolve": {
			write();
			let row = await threadOf(request.thread);
			const who = actor();
			if (request.note) {
				row = await addComment(deps, row, who.by, request.note);
				await tell(row, who, request.note);
			}
			await setThreadResolved(deps, row, true, who.by);
			const [now] = await db.select().from(commentThread).where(eq(commentThread.id, row.id));
			return show(now!, (await outdatedOf([now!])).get(now!.id) ?? null);
		}
	}
}

/** Where a page comment is pinned, as an agent reads it ("[pin at 40% across, 12% down]"), as a prototype's pins read. */
export function pinAt(anchor: { x: number; y: number; w?: number; h?: number }): string {
	const pct = (n: number) => `${Math.round(n * 100)}%`;
	return anchor.w && anchor.h ? `[area at ${pct(anchor.x)} across, ${pct(anchor.y)} down, ${pct(anchor.w)} wide, ${pct(anchor.h)} tall]` : `[pin at ${pct(anchor.x)} across, ${pct(anchor.y)} down]`;
}

/** Comments by an agent carry its id (a workspace agent's `wag_…`) or `agent`; a person's is a user id. */
function isAgentComment(id: string | undefined): boolean {
	return !!id && (id === "agent" || id.startsWith("wag_"));
}
