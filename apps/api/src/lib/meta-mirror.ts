/**
 * `.meta` mirrors (DM23): what the database holds about an item, written as files into its bundle on the project's
 * machine, so a project folder carries its own history (`item.json` as `yard/item@1`, `state.json`, `chat.jsonl`,
 * `comments.jsonl`, `runs/<id>.json`). The database stays the truth (A6, default D3): the runner never reads a mirror
 * back. JSON columns go through the DM3 normalisers first, so a mirror always has today's shapes.
 *
 * Nothing sealed goes into a mirror: only item, chat, comment and run rows are read (never `sealed_secret`, `secret`,
 * `secret_name` or vault rows), and keys that name credentials are dropped from what is copied (`scrubSecrets`).
 *
 * `writeProjectMeta` writes every item's mirrors at once (the per-project move, DM24, waits for it). `MetaMirror`
 * follows item, chat, comment and run events on the broker and rewrites the mirrors of the item they touch, a few
 * seconds later, on projects already on layout v2.
 */
import {
	normalizeChatMeta,
	normalizeCommentAnchor,
	normalizeContainerPlan,
	normalizeLifecycle,
	normalizeLinks,
	normalizeNeeds,
	normalizeProgress,
	normalizeReview,
	normalizeTaskAgent,
	tryNormalize,
} from "@yard/shared/normalize";
import { META_FILE_MAX_BYTES, type MetaWriteFile } from "@yard/shared/protocol";
import { itemKey } from "@yard/shared/item";
import { and, asc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { SESSION_NEED_KEY } from "./remote-approval.ts";
import { chat, chatMessage, comment, commentThread, item, itemDescription, remoteRun, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { RunnerCallError } from "./link-registry.ts";

type Deps = Pick<AppDeps, "db" | "links">;
type ItemRow = typeof item.$inferSelect;

/** Bytes of mirror data sent in one `meta.write` (the link's frames are 16 MiB). */
const CALL_BYTES = 8 * 1024 * 1024;
const CALL_FILES = 1000;

/** Keys whose values are credentials, never copied into a file. */
const SECRET_KEY = /(token|secret|password|passwd|credential|envelope|api[-_]?key|private[-_]?key|cookie|authorization)/i;

/** A copy of `value` without credential-named keys, at any depth. */
export function scrubSecrets<T>(value: T): T {
	if (Array.isArray(value)) return value.map(scrubSecrets) as T;
	if (value && typeof value === "object" && !(value instanceof Date)) {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) if (!SECRET_KEY.test(k)) out[k] = scrubSecrets(v);
		return out as T;
	}
	return value;
}

const norm = <T>(fn: (x: unknown) => T, x: unknown): T | null => (x === null || x === undefined ? null : (() => {
	const r = tryNormalize(fn, x);
	return r.ok ? r.value : null;
})());
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const json = (v: unknown) => `${JSON.stringify(scrubSecrets(v), null, 2)}\n`;

/** Lines of a JSONL mirror, the newest kept when they pass the file cap (the database has them all). */
function jsonl(records: readonly unknown[]): string {
	const lines = records.map((r) => `${JSON.stringify(scrubSecrets(r))}\n`);
	let bytes = 0;
	let from = lines.length;
	while (from > 0) {
		const n = Buffer.byteLength(lines[from - 1]!);
		if (bytes + n > META_FILE_MAX_BYTES) break;
		bytes += n;
		from--;
	}
	return lines.slice(from).join("");
}

export const itemMeta = (row: ItemRow, key: string | null) => ({
	schema: "yard/item@1",
	id: row.id,
	key,
	n: row.number,
	ref: key ? `${key}-${row.number}` : null,
	kind: row.kind,
	title: row.title,
	slug: row.slug,
	parentId: row.parentId,
	priority: row.priority,
	area: row.area,
	flow: row.flow,
	checkoutMode: row.checkoutMode,
	body: row.body,
	instructions: row.instructions,
	docId: row.docId,
	repoIds: row.repoIds ?? [],
	assigneeUserId: row.assigneeUserId,
	assigneeAgentId: row.assigneeAgentId,
	milestoneId: row.milestoneId,
	agentPref: norm(normalizeTaskAgent, row.agentPref),
	plan: norm(normalizeContainerPlan, row.plan),
	links: norm(normalizeLinks, row.links),
	needs: norm(normalizeNeeds, row.needs),
	createdBy: row.createdBy,
	createdAt: iso(row.createdAt),
	updatedAt: iso(row.updatedAt),
});

export const itemState = (row: ItemRow) => ({
	status: row.status ?? row.statusOverride ?? row.derivedStatus,
	derivedStatus: row.derivedStatus,
	derivedReason: row.derivedReason,
	agentState: row.agentState,
	unstarted: row.unstarted,
	criteria: { done: row.criteriaDone, total: row.criteriaTotal },
	diff: { additions: row.additions, deletions: row.deletions },
	lifecycle: norm(normalizeLifecycle, row.lifecycle),
	progress: norm(normalizeProgress, row.progress),
	review: norm(normalizeReview, row.review),
	deletedAt: iso(row.deletedAt),
	updatedAt: iso(row.updatedAt),
});

/** Every mirror file of the items given (all of one project). */
export async function itemMetaFiles(db: Deps["db"], rows: readonly ItemRow[], key: string | null): Promise<MetaWriteFile[]> {
	const items = rows.filter((r) => r.bundlePath);
	if (!items.length) return [];
	const itemIds = items.map((r) => r.id);
	const descriptions = await db.select().from(itemDescription).where(inArray(itemDescription.itemId, itemIds)).orderBy(asc(itemDescription.version));
	const containerIds = items.flatMap((r) => (r.containerId ? [r.containerId] : []));
	const byContainer = new Map(items.flatMap((r) => (r.containerId ? [[r.containerId, r.id] as const] : [])));

	const chats = await db
		.select({ id: chat.id, itemId: chat.itemId, containerId: chat.containerId })
		.from(chat)
		.where(containerIds.length ? or(inArray(chat.itemId, itemIds), inArray(chat.containerId, containerIds)) : inArray(chat.itemId, itemIds));
	const chatItem = new Map(chats.map((c) => [c.id, c.itemId ?? (c.containerId ? byContainer.get(c.containerId) : undefined)]));
	const messages = chats.length
		? await db.select().from(chatMessage).where(inArray(chatMessage.chatId, chats.map((c) => c.id))).orderBy(asc(chatMessage.createdAt), asc(chatMessage.chatId), asc(chatMessage.seq))
		: [];
	const threads = containerIds.length ? await db.select().from(commentThread).where(inArray(commentThread.containerId, containerIds)) : [];
	const comments = threads.length
		? await db.select().from(comment).where(and(inArray(comment.threadId, threads.map((t) => t.id)), isNull(comment.deletedAt))).orderBy(asc(comment.createdAt), asc(comment.id))
		: [];
	const runs = containerIds.length ? await db.select().from(remoteRun).where(and(inArray(remoteRun.containerId, containerIds), ne(remoteRun.needKey, SESSION_NEED_KEY))).orderBy(asc(remoteRun.createdAt)) : [];

	const threadById = new Map(threads.map((t) => [t.id, t]));
	const chatLines = new Map<string, unknown[]>();
	for (const m of messages) {
		const id = chatItem.get(m.chatId);
		if (!id) continue;
		const list = chatLines.get(id) ?? [];
		list.push({ id: m.id, chatId: m.chatId, seq: m.seq, role: m.role, userId: m.userId, text: m.text, meta: norm(normalizeChatMeta, m.meta), effort: m.effort, at: iso(m.createdAt) });
		chatLines.set(id, list);
	}
	const commentLines = new Map<string, unknown[]>();
	for (const c of comments) {
		const thread = threadById.get(c.threadId);
		const id = thread?.containerId ? byContainer.get(thread.containerId) : undefined;
		if (!thread || !id) continue;
		const list = commentLines.get(id) ?? [];
		list.push({
			id: c.id,
			threadId: c.threadId,
			anchor: norm(normalizeCommentAnchor, thread.anchor),
			resolvedAt: iso(thread.resolvedAt),
			userId: c.userId,
			agentId: c.agentId,
			agentName: c.agentName,
			body: c.body,
			attachments: c.attachments,
			editedAt: iso(c.editedAt),
			at: iso(c.createdAt),
		});
		commentLines.set(id, list);
	}
	const runFiles = new Map<string, MetaWriteFile[]>();
	for (const r of runs) {
		const id = byContainer.get(r.containerId);
		const bundle = items.find((i) => i.id === id)?.bundlePath;
		if (!id || !bundle) continue;
		const run = { schema: "yard/run@1", id: r.id, kind: r.probe ? "probe" : "remote", machine: r.runnerName, command: r.command, needKey: r.needKey, sourceSha: r.sourceSha, state: r.state, exitCode: r.exitCode, error: r.error, logLines: r.logLines, artifacts: r.artifacts ?? [], screenshots: r.screenshots ?? [], startedBy: r.startedBy, at: iso(r.createdAt), finishedAt: iso(r.finishedAt) };
		const list = runFiles.get(id) ?? [];
		list.push({ bundle, file: `runs/${r.id}.json`, data: json(run) });
		runFiles.set(id, list);
	}

	return items.flatMap((row) => {
		const bundle = row.bundlePath!;
		return [
			{ bundle, file: "item.json", data: json({ ...itemMeta(row, key), descriptionVersions: descriptions.filter((d) => d.itemId === row.id) }) },
			{ bundle, file: "state.json", data: json(itemState(row)) },
			{ bundle, file: "chat.jsonl", data: jsonl(chatLines.get(row.id) ?? []) },
			{ bundle, file: "comments.jsonl", data: jsonl(commentLines.get(row.id) ?? []) },
			...(runFiles.get(row.id) ?? []),
		];
	});
}

/** Sends files in calls that fit the link, waiting for each to be written. */
async function send(deps: Deps, runnerId: string, projectId: string, files: MetaWriteFile[], options: { now: boolean; replace: boolean }): Promise<number> {
	let written = 0;
	for (let i = 0; i < files.length; ) {
		const batch: MetaWriteFile[] = [];
		let bytes = 0;
		while (i < files.length && batch.length < CALL_FILES && (batch.length === 0 || bytes + files[i]!.data.length <= CALL_BYTES)) {
			bytes += files[i]!.data.length;
			batch.push(files[i++]!);
		}
		const res = await deps.links.call(runnerId, "meta.write", { workspaceId: projectId, files: batch, now: options.now, replace: options.replace, createItems: true }, { timeoutMs: 120_000 });
		written += res.written;
	}
	return written;
}

async function projectOf(db: Deps["db"], projectId: string) {
	const [ws] = await db.select({ id: workspace.id, runnerId: workspace.runnerId, key: workspace.key, layoutVersion: workspace.layoutVersion }).from(workspace).where(eq(workspace.id, projectId));
	return ws ?? null;
}

/**
 * Writes the `.meta` mirrors of every item of the project that has a bundle, and waits until they are on disk. The
 * runner writes only into a layout v2 home and only into bundles that are there. Returns how many files it wrote.
 */
export async function writeProjectMeta(deps: Deps, projectId: string): Promise<{ files: number }> {
	const ws = await projectOf(deps.db, projectId);
	if (!ws) throw new RunnerCallError("not_found", "No such project.");
	if (!ws.runnerId) throw new RunnerCallError("runner_offline", "This project is not on a computer.");
	const rows = await deps.db.select().from(item).where(and(eq(item.projectId, projectId), isNull(item.deletedAt)));
	for (const row of rows) if (!row.bundlePath) {
		row.bundlePath = `.yard/items/${itemKey(ws.key, row.number)}.item`;
		await deps.db.update(item).set({ bundlePath: row.bundlePath }).where(and(eq(item.id, row.id), isNull(item.bundlePath)));
	}
	const files = await itemMetaFiles(deps.db, rows, ws.key);
	if (!files.length) return { files: 0 };
	return { files: await send(deps, ws.runnerId, projectId, files, { now: true, replace: true }) };
}

/** Writes the mirrors of some items of one project (queued on the runner: on disk within 5 s). */
export async function writeItemsMeta(deps: Deps, projectId: string, itemIds: readonly string[]): Promise<number> {
	const ws = await projectOf(deps.db, projectId);
	if (!ws?.runnerId || ws.layoutVersion !== 2 || !itemIds.length) return 0;
	const rows = await deps.db.select().from(item).where(and(eq(item.projectId, projectId), inArray(item.id, [...itemIds]), isNotNull(item.bundlePath), isNull(item.deletedAt)));
	const files = await itemMetaFiles(deps.db, rows, ws.key);
	if (!files.length) return 0;
	return send(deps, ws.runnerId, projectId, files, { now: false, replace: true });
}

/**
 * Follows the broker: an `item.*` event on `project:<id>`, a `chat.message` on `chat:<id>`, a `comment.thread` on
 * `ws:<id>` and a finished `remote.run` on `container:<id>` mark their item; marked items are mirrored again after
 * `delayMs`. Only events published by this API process are seen (each process mirrors its own writes).
 * Started at boot (`index.ts`); it writes only into projects on layout v2.
 */
export class MetaMirror {
	private readonly items = new Set<string>();
	private readonly chats = new Set<string>();
	private readonly containers = new Set<string>();
	private timer: ReturnType<typeof setTimeout> | null = null;
	private untap: (() => void) | null = null;

	constructor(
		private readonly deps: Pick<AppDeps, "db" | "links" | "broker">,
		private readonly delayMs = 3000,
	) {}

	start(): void {
		if (this.untap) return;
		this.untap = this.deps.broker.tap((channel, name, payload) => this.observe(channel, name, payload));
		this.deps.links.onStatus(async (runnerId, online) => {
			if (!online || !this.untap) return;
			const projects = await this.deps.db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.runnerId, runnerId), eq(workspace.layoutVersion, 2)));
			for (const project of projects) await writeProjectMeta(this.deps, project.id).catch((err) => console.warn(JSON.stringify({ tag: "meta_reconnect_failed", project: project.id, error: String(err) })));
		});
	}

	stop(): void {
		this.untap?.();
		this.untap = null;
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}

	observe(channel: string, name: string, payload: unknown): void {
		const p = (payload ?? {}) as Record<string, unknown>;
		if (channel.startsWith("project:") && name.startsWith("item.") && typeof p.itemId === "string") this.items.add(p.itemId);
		else if (channel.startsWith("chat:") && name === "chat.message") this.chats.add(channel.slice(5));
		else if (channel.startsWith("ws:") && name === "comment.thread" && typeof p.containerId === "string") this.containers.add(p.containerId);
		else if (channel.startsWith("container:") && name === "remote.run" && p.run && typeof p.containerId === "string") this.containers.add(p.containerId);
		else return;
		this.timer ??= setTimeout(() => {
			this.timer = null;
			void this.flush().catch((err) => console.warn(JSON.stringify({ tag: "meta_mirror_failed", error: String(err).slice(0, 300) })));
		}, this.delayMs);
	}

	/** Mirrors every marked item now. */
	async flush(): Promise<number> {
		const { db } = this.deps;
		const itemIds = new Set(this.items);
		const chatIds = [...this.chats];
		const containerIds = [...this.containers];
		this.items.clear();
		this.chats.clear();
		this.containers.clear();
		if (chatIds.length) {
			for (const c of await db.select({ itemId: chat.itemId, containerId: chat.containerId }).from(chat).where(inArray(chat.id, chatIds))) {
				if (c.itemId) itemIds.add(c.itemId);
				else if (c.containerId) containerIds.push(c.containerId);
			}
		}
		if (containerIds.length) for (const r of await db.select({ id: item.id }).from(item).where(inArray(item.containerId, containerIds))) itemIds.add(r.id);
		if (!itemIds.size) return 0;
		const rows = await db.select({ id: item.id, projectId: item.projectId }).from(item).where(and(inArray(item.id, [...itemIds]), isNotNull(item.bundlePath)));
		const byProject = new Map<string, string[]>();
		for (const r of rows) byProject.set(r.projectId, [...(byProject.get(r.projectId) ?? []), r.id]);
		let written = 0;
		for (const [projectId, ids] of byProject) {
			try {
				written += await writeItemsMeta(this.deps, projectId, ids);
			} catch (err) {
				// The machine is offline or older: the next full write (DM24, or a later event) catches up.
				if (!(err instanceof RunnerCallError)) throw err;
			}
		}
		return written;
	}
}
