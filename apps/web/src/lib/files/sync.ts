/**
 * Where a project's files are kept, in the words of Files' Sync column, its toolbar and the column's "Synced to"
 * (DM·sync): read from the copies the API gives for a path (`GET /v1/projects/{project}/files/copies`). A project
 * syncs whole to its machines, and Keep on a machine holds a folder: so the state is the open folder's, the same for
 * every entry in it, not a per-file measure. Pure.
 */
import type { FileCopy } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

/** Pane's `.p-where` tone: `local` kept, `sync` on its way, `cloud` fetched when opened, `off` waiting on a machine. */
export type SyncWhere = "local" | "sync" | "cloud" | "off";

export interface SyncLook {
	where: SyncWhere;
	icon: IconName;
	/** "Synced", "Catching up", "On demand", "Offline". */
	label: string;
}

export const MACHINE_ICON: Record<FileCopy["role"], IconName> = { primary: "monitor", on_demand: "laptop", runner_only: "server" };

/**
 * The open folder's state over all its copies: kept in full somewhere that is online is Synced; a full copy still
 * coming is Catching up; only machines that fetch on opening is On demand; every full copy offline is Offline.
 * Null when nothing is known (no copies read yet, or none).
 */
export function folderSync(copies: readonly FileCopy[]): SyncLook | null {
	if (!copies.length) return null;
	if (copies.some((c) => c.state === "full" || c.state === "pinned")) return { where: "local", icon: "circle-check", label: "Synced" };
	if (copies.some((c) => c.state === "catching_up")) return { where: "sync", icon: "refresh-cw", label: "Catching up" };
	if (copies.some((c) => c.state === "offline")) return { where: "off", icon: "cloud-off", label: "Offline" };
	return { where: "cloud", icon: "cloud", label: "On demand" };
}

/** The toolbar's line: "Synced · 2 machines". */
export function syncStatus(copies: readonly FileCopy[]): string | null {
	const look = folderSync(copies);
	if (!look) return null;
	return `${look.label} · ${copies.length} ${copies.length === 1 ? "machine" : "machines"}`;
}

/** One machine in the column's "Synced to": its icon, whether it is the primary (the home), and how it holds the files. */
export interface SyncMachine {
	id: string;
	name: string;
	icon: IconName;
	primary: boolean;
	meta: string;
	online: boolean;
}

/** The machines a project syncs to, the home first. */
export function syncMachines(copies: readonly FileCopy[]): SyncMachine[] {
	return copies
		.toSorted((a, b) => Number(b.home) - Number(a.home) || Number(b.role === "primary") - Number(a.role === "primary") || a.name.localeCompare(b.name))
		.map((c) => ({ id: c.machineId, name: c.name, icon: MACHINE_ICON[c.role], primary: c.home || c.role === "primary", meta: c.label, online: c.online }));
}
