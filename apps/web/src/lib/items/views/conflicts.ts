/*
 * Items › Conflicts (W15, the old `/conflicts` list), pure: the open conflicts of the scope's projects as rows, newest
 * first, each naming the item whose files they are. A row opens its item's Changes tab, where the item's conflicts are
 * settled hunk by hunk (W-work-apps row 92); a conflict in the project's own files (no item) opens in Files, at
 * `files?conflict=<id>` (A23). The file's words (name, folder, sides, source) are Files › Conflicts' (`conflictRows`).
 */
import type { FileConflict } from "#lib/conflicts/conflicts.svelte.ts";
import { conflictRows, type ConflictRow } from "#lib/files/landing.ts";
import { itemHref } from "#lib/items/format.ts";

export interface ConflictsProject {
	id: string;
	key: string;
	name: string;
}

/** What a conflict's item is known by: its project (container) as Items › Projects table reads it. */
export interface ConflictsContainer {
	id: string;
	slug: string;
	title: string;
}

export interface ItemConflictRow extends ConflictRow {
	projectId: string;
	projectName: string;
	/** The item whose files they are; null: the project's own files. */
	item: { title: string; ref: string } | null;
	/** Where the row goes: the item's Changes tab, or Files with the conflict open. */
	href: string;
	/** The conflict open in Files' three-way view, wherever it is. */
	filesHref: string;
}

export interface ConflictsInput {
	org: string;
	projects: readonly ConflictsProject[];
	/** Per project id, its open conflicts (`GET /v1/workspaces/{ws}/conflicts`; a project's id is its workspace's). */
	conflicts: Readonly<Record<string, readonly FileConflict[] | undefined>>;
	/** Per project id, its containers, to name the items. */
	containers: Readonly<Record<string, readonly ConflictsContainer[] | undefined>>;
}

/** The address of Files with conflict `id` of project `key` open in the three-way view. */
export const conflictFilesHref = (org: string, key: string, id: string): string => `/${org}/${key}/files?conflict=${encodeURIComponent(id)}`;

/**
 * Every open conflict of the projects, newest first. An item's conflict links to `items/<ref>?tab=changes&conflict=<id>`, `ref`
 * being the container's id, which the item page resolves to the item's key (and writes the key in the address).
 */
export function itemConflicts({ org, projects, conflicts, containers }: ConflictsInput): ItemConflictRow[] {
	const rows: ItemConflictRow[] = [];
	for (const project of projects) {
		const list = conflicts[project.id] ?? [];
		const byId = new Map(list.map((c) => [c.id, c]));
		const bySlug = new Map((containers[project.id] ?? []).map((c) => [c.slug, c]));
		for (const row of conflictRows(list)) {
			const slug = byId.get(row.id)?.container ?? null;
			const box = slug ? bySlug.get(slug) : undefined;
			const item = slug ? { title: box?.title || slug, ref: box?.id ?? slug } : null;
			const filesHref = conflictFilesHref(org, project.key, row.id);
			rows.push({ ...row, projectId: project.id, projectName: project.name, item, filesHref, href: item ? `${itemHref(org, project.key, encodeURIComponent(item.ref), "changes")}&conflict=${encodeURIComponent(row.id)}` : filesHref });
		}
	}
	return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

/** "3 files in 2 items wait", the view's lead line. */
export function conflictsLead(rows: readonly ItemConflictRow[]): string {
	const items = new Set(rows.map((r) => (r.item ? `${r.projectId}:${r.item.ref}` : `${r.projectId}:`))).size;
	const files = rows.length === 1 ? "1 file" : `${rows.length} files`;
	const where = items === 1 ? (rows[0]?.item ? "in 1 item" : "in the project's files") : `in ${items} places`;
	return `${files} ${where} ${rows.length === 1 ? "waits" : "wait"} for someone to pick what stays.`;
}
