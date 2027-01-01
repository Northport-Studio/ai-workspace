/**
 * The `files.view` slot in Files: what a mod's view for a file reads as `$entity` (the selected entry; `kind` is
 * always `file`, the type word is `type`) and `$project` (the project's id). The inspector hosts the slot under its
 * comments.
 */
import type { ViewContext } from "#lib/views/data.svelte.ts";
import type { FolderRow } from "./listing.ts";

export interface FileSlotEntity {
	kind: "file";
	path: string;
	name: string;
	dir: boolean;
	/** "Markdown", "Image", a bundle's kind… */
	type: string;
	bundle: boolean;
}

/** The slot's context for the entry in the inspector; none when nothing (or several) is selected. */
export function fileSlotContext(row: FolderRow | null, projectId: string | null): ViewContext | null {
	if (!row || !projectId) return null;
	const entity: FileSlotEntity = { kind: "file", path: row.path, name: row.name, dir: row.dir, type: row.kind, bundle: row.bundle };
	return { entity, project: projectId };
}
