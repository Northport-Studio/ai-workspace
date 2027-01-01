/**
 * Where a project's files are kept, in the words of Files' Sync column, its toolbar and the column's "Synced to"
 * (DM·sync): read from the copies the API gives for a path (`GET /v1/projects/{project}/files/copies`). A project
 * syncs whole to its machines, so the state is the open folder's, the same for every entry in it, except what a Keep
 * on this machine holds ("Keep on this Mac", `rowSync`), which reads Kept. Pure.
 */
import type { FileCopy, FilePin } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

/** Pane's `.p-where` tone: `local` kept, `sync` on its way, `cloud` fetched when opened, `off` waiting on a machine. */
export type SyncWhere = "local" | "sync" | "cloud" | "off";

/** A row's state as the Sync chip and `sync:` filter word name it. */
export type SyncKey = "kept" | "synced" | "catching" | "ondemand" | "offline";

export interface SyncLook {
	key: SyncKey;
	where: SyncWhere;
	icon: IconName;
	/** "Kept", "Synced", "Catching up", "On demand", "Offline". */
	label: string;
}

/** The Sync chip's menu, in the order a person reads it. */
export const SYNC_CHOICES: { key: SyncKey; label: string }[] = [
	{ key: "kept", label: "Kept on this machine" },
	{ key: "synced", label: "Synced" },
	{ key: "catching", label: "Catching up" },
	{ key: "ondemand", label: "On demand" },
	{ key: "offline", label: "Offline" },
];

/** Whether a Keep on `pin` holds `path`: the path itself or anything under it. */
export const pinHolds = (pin: string, path: string): boolean => path === pin || path.startsWith(`${pin}/`);

/**
 * One row's state: Kept when a Keep holds it on this machine (on the web, which has no machine of its own, on any
 * machine), else the folder's state (`folderSync`). Null when nothing is known.
 */
export function rowSync(path: string, copies: readonly FileCopy[], pins: readonly FilePin[], machine: string | null): SyncLook | null {
	const kept = pins.find((pin) => (!machine || pin.machineId === machine) && pinHolds(pin.path, path));
	if (kept) {
		const on = machine ? null : copies.find((c) => c.machineId === kept.machineId)?.name;
		return { key: "kept", where: "local", icon: "pin", label: on ? `Kept on ${on}` : "Kept" };
	}
	return folderSync(copies);
}

/** Whether `path` is kept on `machine` by a Keep on exactly that path (what the menu's Keep toggles). */
export const keptHere = (path: string, pins: readonly FilePin[], machine: string | null): boolean => !!machine && pins.some((pin) => pin.machineId === machine && pin.path === path);

/** One row of "Keep downloaded on" (the web, with no desktop machine of its own): a machine and whether it keeps `path`. */
export interface KeepChoice {
	id: string;
	name: string;
	on: boolean;
}

/**
 * Where the web can pin `path` (wave 19): the computers the caller may set up (`canManage`, as the keep route allows:
 * their own, or the org's as an admin), by name, so a row stays put when it is toggled. Phones and boxes keep nothing
 * downloaded for a person.
 */
export function keepChoices(machines: readonly { id: string; name: string; kind: string; canManage: boolean }[], path: string, pins: readonly FilePin[]): KeepChoice[] {
	return machines
		.filter((m) => m.canManage && m.kind === "computer")
		.map((m) => ({ id: m.id, name: m.name, on: keptHere(path, pins, m.id) }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

export const MACHINE_ICON: Record<FileCopy["role"], IconName> ={ primary: "monitor", on_demand: "laptop", runner_only: "server" };

/**
 * The open folder's state over all its copies: kept in full somewhere that is online is Synced; a full copy still
 * coming is Catching up; only machines that fetch on opening is On demand; every full copy offline is Offline.
 * Null when nothing is known (no copies read yet, or none).
 */
export function folderSync(copies: readonly FileCopy[]): SyncLook | null {
	if (!copies.length) return null;
	if (copies.some((c) => c.state === "full" || c.state === "pinned")) return { key: "synced", where: "local", icon: "circle-check", label: "Synced" };
	if (copies.some((c) => c.state === "catching_up")) return { key: "catching", where: "sync", icon: "refresh-cw", label: "Catching up" };
	if (copies.some((c) => c.state === "offline")) return { key: "offline", where: "off", icon: "cloud-off", label: "Offline" };
	return { key: "ondemand", where: "cloud", icon: "cloud", label: "On demand" };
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
