import { compareVersions, RequestError } from "@yard/shared";
import type { AttachOriginBody, AttachmentsSince, ContainerAttachment } from "@yard/shared/contract";
import { and, asc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { container, containerAttachment, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/**
 * Files attached to a project after it was made. The bytes are uploaded like a chat attachment (into the project's
 * `.yard/attachments/`); the row here is what lists the file under Context and what every later turn of the project's
 * agent is told (`attachmentPaths`, read by the chat engine), the way it is told the linked blocks.
 */

type Deps = Pick<AppDeps, "db" | "links">;
type ProjectRow = typeof container.$inferSelect;

/** A project holds at most this many attached files. */
export const MAX_CONTAINER_ATTACHMENTS = 50;

/** The name a person gave the file: uploads are stored as `<8 characters>-<name>`. */
function nameOf(path: string): string {
	const file = path.slice(path.lastIndexOf("/") + 1);
	return file.replace(/^[0-9a-z]{8}-(?=.)/, "");
}

export async function listAttachments(db: AppDeps["db"], containerId: string): Promise<ContainerAttachment[]> {
	return (await attachmentsOf(db, [containerId])).get(containerId) ?? [];
}

/** `listAttachments` of many projects in one query, by project. */
export async function attachmentsOf(db: AppDeps["db"], containerIds: readonly string[]): Promise<Map<string, ContainerAttachment[]>> {
	const byContainer = new Map<string, ContainerAttachment[]>();
	if (!containerIds.length) return byContainer;
	const rows = await db
		.select({ row: containerAttachment, by: user.name })
		.from(containerAttachment)
		.leftJoin(user, eq(user.id, containerAttachment.attachedBy))
		.where(inArray(containerAttachment.containerId, [...containerIds]))
		.orderBy(asc(containerAttachment.createdAt), asc(containerAttachment.id));
	for (const { row, by } of rows) {
		const list = byContainer.get(row.containerId) ?? [];
		list.push(attachmentDto(row, by));
		byContainer.set(row.containerId, list);
	}
	return byContainer;
}

function attachmentDto(row: typeof containerAttachment.$inferSelect, by: string | null): ContainerAttachment {
	return { id: row.id, name: row.name, size: row.size, attachedBy: row.attachedBy && by !== null ? { id: row.attachedBy, name: by } : null, attachedAt: row.createdAt.toISOString(), path: row.path, keptAs: row.keptAs, pinnedRef: row.pinnedRef, originPath: row.originPath, originVersion: row.originVersion, addedBecause: row.addedBecause };
}

/** The paths the project's agent is told with each turn, oldest first. */
export async function attachmentPaths(db: AppDeps["db"], containerId: string): Promise<string[]> {
	// A link is only named on the Attached tab: it has no file in the project to read.
	const rows = await db.select({ path: containerAttachment.path }).from(containerAttachment).where(and(eq(containerAttachment.containerId, containerId), ne(containerAttachment.keptAs, "link"))).orderBy(asc(containerAttachment.createdAt), asc(containerAttachment.id));
	return rows.map((r) => r.path);
}

/**
 * Lists an uploaded file with the project. The file must be in the project's directory on the runner: its size is the
 * runner's, never the browser's. Attaching the same path again changes nothing.
 */
export async function attachFile(deps: Deps, project: ProjectRow, runnerId: string, by: { id: string }, input: { path: string; name?: string }): Promise<ContainerAttachment[]> {
	const { db, links } = deps;
	const stat = await links.call(runnerId, "fs.stat", { root: { workspaceId: project.workspaceId, scope: "container", container: project.slug }, path: input.path });
	if (!stat.exists || !stat.entry || stat.entry.dir) throw new RequestError(404, "file_not_found", "That file is not in the project. Upload it first.");
	const existing = await db.select({ id: containerAttachment.id }).from(containerAttachment).where(eq(containerAttachment.containerId, project.id));
	if (existing.length >= MAX_CONTAINER_ATTACHMENTS) throw new RequestError(409, "too_many_attachments", `A project holds at most ${MAX_CONTAINER_ATTACHMENTS} attached files. Remove one first.`);
	await db
		.insert(containerAttachment)
		.values({ containerId: project.id, path: input.path, name: input.name ?? nameOf(input.path), size: Math.round(stat.entry.size), attachedBy: by.id })
		.onConflictDoNothing({ target: [containerAttachment.containerId, containerAttachment.path] });
	return listAttachments(db, project.id);
}

/**
 * Takes a file off the project's list, and off the runner when it is there to ask. The agent is not told it any more;
 * a file it already read stays read.
 */
export async function detachFile(deps: Deps, project: ProjectRow, runnerId: string | null, attachmentId: string): Promise<void> {
	const { db, links } = deps;
	const [gone] = await db.delete(containerAttachment).where(and(eq(containerAttachment.id, attachmentId), eq(containerAttachment.containerId, project.id))).returning();
	if (!gone) throw new RequestError(404, "attachment_not_found");
	// A file under uploads/ may be in the workspace's library too: only what was uploaded as an attachment is deleted.
	if (gone.path.startsWith(".yard/attachments/") && runnerId && links.isOnline(runnerId)) await links.call(runnerId, "fs.remove", { root: { workspaceId: project.workspaceId, scope: "container", container: project.slug }, path: gone.path }).catch(() => {});
}

/** The runner that can measure and copy attachments with an origin. */
const MIN_ATTACHMENT_SYNC_VERSION = "0.42.0";
const canSync = (deps: Deps, runnerId: string) => compareVersions(deps.links.version(runnerId) ?? "0.0.0", MIN_ATTACHMENT_SYNC_VERSION) >= 0;
const needsRunner = () => new RequestError(409, "runner_outdated", "This needs a newer computer. Update the computer first.");

const fileName = (name: string) => name.replace(/[^\w.-]+/g, "-").slice(0, 200) || "file";

/** Attaches a file of the workspace to the project as the person chose to keep it. */
export async function attachOrigin(deps: Deps, project: ProjectRow, runnerId: string, by: { id: string }, input: AttachOriginBody): Promise<ContainerAttachment[]> {
	const { db, links } = deps;
	const existing = await db.select({ id: containerAttachment.id }).from(containerAttachment).where(eq(containerAttachment.containerId, project.id));
	if (existing.length >= MAX_CONTAINER_ATTACHMENTS) throw new RequestError(409, "too_many_attachments", `A project holds at most ${MAX_CONTAINER_ATTACHMENTS} attached files. Remove one first.`);
	const name = input.name ?? input.origin.slice(input.origin.lastIndexOf("/") + 1);
	const keptAs = input.keptAs;
	if (keptAs === "commit" && !(input.pinnedRef && input.repo)) throw new RequestError(400, "invalid_request", "Keeping a file at a commit takes the commit and the repository.");
	if (!canSync(deps, runnerId)) throw needsRunner();
	const path = keptAs === "link" ? input.origin : `.yard/attachments/${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}-${fileName(name)}`;
	let originVersion: string | null = null;
	let size = 0;
	if (keptAs === "commit") {
		const shown = await links.call(runnerId, "git.show", { root: { workspaceId: project.workspaceId, scope: "repo", repo: input.repo! }, ref: input.pinnedRef!, path: input.origin });
		if (!shown.exists || shown.text === null) throw new RequestError(404, "file_not_found", "That file is not in that commit, or it is not text.");
		await links.call(runnerId, "fs.write", { root: { workspaceId: project.workspaceId, scope: "container", container: project.slug }, path, content: shown.text });
		size = shown.size;
		originVersion = input.pinnedRef!;
	} else {
		const home = { workspaceId: project.workspaceId, scope: "workspace" as const };
		const stat = await links.call(runnerId, "fs.stat", { root: home, path: input.origin });
		if (!stat.exists || !stat.entry || stat.entry.dir) throw new RequestError(404, "file_not_found", "That file is not in the workspace.");
		size = Math.round(stat.entry.size);
		if (keptAs !== "link") {
			const [done] = (await links.call(runnerId, "container.syncAttachments", { workspaceId: project.workspaceId, slug: project.slug, items: [{ id: "new", path, origin: input.origin, version: null, apply: "force" }] })).items;
			originVersion = done?.originVersion ?? null;
		}
	}
	await db
		.insert(containerAttachment)
		.values({ containerId: project.id, path, name, size, attachedBy: by.id, keptAs, pinnedRef: input.pinnedRef ?? null, originPath: keptAs === "commit" ? null : input.origin, originVersion, addedBecause: input.addedBecause ?? null })
		.onConflictDoNothing({ target: [containerAttachment.containerId, containerAttachment.path] });
	return listAttachments(db, project.id);
}

/** What context brings as a file of its own: its copy is measured against where it came from. */
const TRACKED_KINDS = new Set(["doc", "file", "upload"]);

/**
 * The docs and files a project was given (at Start, or linked later) become attachments kept Live, so Attached says
 * whether their origin moved on. The plan copied each to the same path in the project. A failure here never stops the
 * project being set up: they stay in the context manifest, shown without "Since then".
 */
export async function trackGiven(deps: Deps, project: ProjectRow, runnerId: string, by: { id: string }, plan: { files: readonly string[]; manifest: readonly { kind: string; title: string; files: readonly string[] }[] }): Promise<void> {
	const { db, links } = deps;
	if (!canSync(deps, runnerId) || !links.isOnline(runnerId)) return;
	const copied = new Set(plan.files);
	const given = plan.manifest.filter((entry) => TRACKED_KINDS.has(entry.kind)).flatMap((entry) => entry.files.filter((path) => copied.has(path)).map((path) => ({ path, name: entry.files.length === 1 ? entry.title : path.slice(path.lastIndexOf("/") + 1) })));
	if (!given.length) return;
	try {
		const existing = await db.select({ path: containerAttachment.path }).from(containerAttachment).where(eq(containerAttachment.containerId, project.id));
		const have = new Set(existing.map((row) => row.path));
		const fresh = given.filter((item) => !have.has(item.path)).slice(0, Math.max(0, MAX_CONTAINER_ATTACHMENTS - existing.length));
		if (!fresh.length) return;
		const { items } = await links.call(runnerId, "container.syncAttachments", { workspaceId: project.workspaceId, slug: project.slug, items: fresh.map((item) => ({ id: item.path, path: item.path, origin: item.path, version: null, apply: "none" as const })) });
		const version = new Map(items.map((item) => [item.id, item.originVersion]));
		const home = { workspaceId: project.workspaceId, scope: "workspace" as const };
		const sizes = await Promise.all(fresh.map((item) => links.call(runnerId, "fs.stat", { root: home, path: item.path }).then((stat) => Math.round(stat.entry?.size ?? 0)).catch(() => 0)));
		await db
			.insert(containerAttachment)
			.values(fresh.map((item, i) => ({ containerId: project.id, path: item.path, name: item.name, size: sizes[i]!, attachedBy: by.id, keptAs: "live" as const, originPath: item.path, originVersion: version.get(item.path) ?? null })))
			.onConflictDoNothing({ target: [containerAttachment.containerId, containerAttachment.path] });
	} catch (err) {
		console.error(JSON.stringify({ tag: "track_given_failed", container: project.id, error: String(err) }));
	}
}

/** Live attachments whose origin changed and whose copy has no edits are copied again: called as a turn starts. Never fails a turn. */
export async function refreshLive(deps: Deps, project: ProjectRow, runnerId: string): Promise<string[]> {
	const { db, links } = deps;
	const rows = await db.select().from(containerAttachment).where(and(eq(containerAttachment.containerId, project.id), eq(containerAttachment.keptAs, "live"), isNotNull(containerAttachment.originPath)));
	if (!rows.length || !canSync(deps, runnerId) || !links.isOnline(runnerId)) return [];
	const { items } = await links.call(runnerId, "container.syncAttachments", { workspaceId: project.workspaceId, slug: project.slug, items: rows.map((r) => ({ id: r.id, path: r.path, origin: r.originPath!, version: r.originVersion, apply: "clean" as const })) });
	const copied = items.filter((i) => i.copied);
	for (const item of copied) await db.update(containerAttachment).set({ originVersion: item.originVersion }).where(eq(containerAttachment.id, item.id));
	return copied.map((i) => rows.find((r) => r.id === i.id)!.name);
}

/** "Since then" for every attachment that has an origin. */
export async function attachmentsSince(deps: Deps, project: ProjectRow, runnerId: string | null): Promise<AttachmentsSince> {
	const { db, links } = deps;
	const rows = await db.select().from(containerAttachment).where(and(eq(containerAttachment.containerId, project.id), inArray(containerAttachment.keptAs, ["live", "copy"]), isNotNull(containerAttachment.originPath)));
	if (!runnerId || !links.isOnline(runnerId) || !canSync(deps, runnerId) || project.convertedAt) return { since: [], runnerOnline: false };
	if (!rows.length) return { since: [], runnerOnline: true };
	const { items } = await links.call(runnerId, "container.syncAttachments", { workspaceId: project.workspaceId, slug: project.slug, items: rows.map((r) => ({ id: r.id, path: r.path, origin: r.originPath!, version: r.originVersion, apply: "none" as const })) });
	return { since: items.map(({ id, changed, localEdits, originMissing }) => ({ id, changed, localEdits, originMissing })), runnerOnline: true };
}

/** Update: the copy becomes what the origin is now. Local edits are refused unless `force`, which discards them. */
export async function updateFromOrigin(deps: Deps, project: ProjectRow, runnerId: string, attachmentId: string, force: boolean): Promise<ContainerAttachment[]> {
	const { db, links } = deps;
	const [row] = await db.select().from(containerAttachment).where(and(eq(containerAttachment.id, attachmentId), eq(containerAttachment.containerId, project.id)));
	if (!row) throw new RequestError(404, "attachment_not_found");
	if (!row.originPath || row.keptAs === "link" || row.keptAs === "commit") throw new RequestError(409, "no_origin", "This attachment has no origin to update from.");
	if (!canSync(deps, runnerId)) throw needsRunner();
	const { items } = await links.call(runnerId, "container.syncAttachments", { workspaceId: project.workspaceId, slug: project.slug, items: [{ id: row.id, path: row.path, origin: row.originPath, version: row.originVersion, apply: force ? "force" : "clean" }] });
	const item = items[0]!;
	if (item.originMissing) throw new RequestError(404, "origin_missing", "The file it came from is gone.");
	if (item.localEdits && !item.copied) throw new RequestError(409, "local_edits", "This copy was changed in the project. Discard those edits to update it.");
	if (item.copied) await db.update(containerAttachment).set({ originVersion: item.originVersion }).where(eq(containerAttachment.id, row.id));
	return listAttachments(db, project.id);
}

/** Changes how an attachment is kept. */
export async function setKeptAs(deps: Deps, project: ProjectRow, attachmentId: string, input: { keptAs?: ContainerAttachment["keptAs"]; pinnedRef?: string | null }): Promise<ContainerAttachment[]> {
	const { db } = deps;
	const [row] = await db.select().from(containerAttachment).where(and(eq(containerAttachment.id, attachmentId), eq(containerAttachment.containerId, project.id)));
	if (!row) throw new RequestError(404, "attachment_not_found");
	if (input.keptAs === "live" && !row.originPath) throw new RequestError(409, "no_origin", "This attachment has no origin to stay live with.");
	await db.update(containerAttachment).set({ ...(input.keptAs ? { keptAs: input.keptAs } : {}), ...(input.pinnedRef !== undefined ? { pinnedRef: input.pinnedRef } : {}) }).where(eq(containerAttachment.id, row.id));
	return listAttachments(db, project.id);
}
