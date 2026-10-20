import { RequestError } from "@yard/shared";
import type { ContainerAttachment } from "@yard/shared/contract";
import { and, asc, eq } from "drizzle-orm";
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
	const rows = await db
		.select({ row: containerAttachment, by: user.name })
		.from(containerAttachment)
		.leftJoin(user, eq(user.id, containerAttachment.attachedBy))
		.where(eq(containerAttachment.containerId, containerId))
		.orderBy(asc(containerAttachment.createdAt), asc(containerAttachment.id));
	return rows.map(({ row, by }) => ({ id: row.id, name: row.name, size: row.size, attachedBy: row.attachedBy && by !== null ? { id: row.attachedBy, name: by } : null, attachedAt: row.createdAt.toISOString(), path: row.path }));
}

/** The paths the project's agent is told with each turn, oldest first. */
export async function attachmentPaths(db: AppDeps["db"], containerId: string): Promise<string[]> {
	const rows = await db.select({ path: containerAttachment.path }).from(containerAttachment).where(eq(containerAttachment.containerId, containerId)).orderBy(asc(containerAttachment.createdAt), asc(containerAttachment.id));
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
