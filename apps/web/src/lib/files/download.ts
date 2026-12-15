/**
 * Saving a workspace file to this computer. The file route shows pictures,
 * video, audio and PDFs in the page; `download=1` makes it send them as an
 * attachment too. The API is another origin, so the `download` attribute of a
 * link alone is not enough: the browser ignores it there.
 *
 * In Yard for desktop a file of a workspace on this computer comes from the
 * runner's loopback listener instead (local direct), with a one-minute ticket,
 * and the API's address is the fallback.
 */
import { inDesktop } from "#lib/desktop.ts";
import { API_URL } from "#lib/env.ts";
import { directFailed, directTicket } from "#lib/realtime/direct.ts";

/** The address that saves the file `url` (the API's `/file` route) instead of showing it. */
export function downloadUrl(url: string): string {
	try {
		const parsed = new URL(url, globalThis.location?.href);
		parsed.searchParams.set("download", "1");
		return parsed.href;
	} catch {
		return url;
	}
}

/** The workspace, path and project of an address of the API's `/file` route, or null for any other address. */
export function fileRouteOf(url: string, api = API_URL): { workspaceId: string; path: string; container: string | null } | null {
	if (!url.startsWith(`${api}/v1/workspaces/`)) return null;
	try {
		const parsed = new URL(url);
		const workspaceId = parsed.pathname.match(/\/v1\/workspaces\/([A-Za-z0-9_-]+)\/file$/)?.[1];
		const path = parsed.searchParams.get("path");
		return workspaceId && path ? { workspaceId, path, container: parsed.searchParams.get("container") } : null;
	} catch {
		return null;
	}
}

/** Saved in the page's memory from the loopback listener up to this size; a larger file takes the API's address. */
const LOCAL_SAVE_MAX_BYTES = 200 * 1024 * 1024;

function clickSave(href: string, name: string): void {
	const link = document.createElement("a");
	link.href = href;
	link.download = name;
	link.rel = "noopener";
	link.click();
}

/**
 * Yard for desktop: the file at `url` (the API's `/file` route) straight from this computer's runner, with a `file`
 * ticket. Null when it should come the usual way: not a file route, no listener, or not answered with the file.
 */
export async function fetchLocal(url: string, maxBytes = Number.POSITIVE_INFINITY): Promise<Response | null> {
	const route = fileRouteOf(url);
	if (!route) return null;
	const target = await directTicket(route.workspaceId, { purpose: "file", ...(route.container ? { container: route.container } : {}) });
	if (!target) return null;
	try {
		const res = await fetch(`${target.url}/files?path=${encodeURIComponent(route.path)}`, { headers: { authorization: `Yard-Ticket ${target.ticket}` } });
		if (res.ok && Number(res.headers.get("content-length")) <= maxBytes) return res;
		void res.body?.cancel();
		// Refused or missing: the API answers the same with its own message. Anything else: the listener is unwell.
		if (res.status >= 500) directFailed(route.workspaceId);
		return null;
	} catch {
		directFailed(route.workspaceId);
		return null;
	}
}

/** Reads a workspace file the page shows: from this computer's runner in Yard for desktop, else from the API with the person's cookies. */
export async function fetchFile(url: string, init: RequestInit = {}): Promise<Response> {
	const local = inDesktop() ? await fetchLocal(url) : null;
	return local ?? fetch(url, { ...init, credentials: "include" });
}

async function saveLocal(url: string, name: string): Promise<boolean> {
	const res = await fetchLocal(url, LOCAL_SAVE_MAX_BYTES);
	if (!res) return false;
	try {
		const href = URL.createObjectURL(await res.blob());
		clickSave(href, name);
		setTimeout(() => URL.revokeObjectURL(href), 10_000);
		return true;
	} catch {
		return false;
	}
}

/** Saves the file at `url` under `name`. */
export function saveFile(url: string, name: string): void {
	if (!inDesktop()) return clickSave(downloadUrl(url), name);
	void saveLocal(url, name).then((saved) => saved || clickSave(downloadUrl(url), name));
}

/** A folder holds too much to zip in the browser: more files or bytes than this. */
export const FOLDER_MAX_FILES = 2000;
export const FOLDER_MAX_BYTES = 200 * 1024 * 1024;

/**
 * Saves a folder as `<name>.zip`: `paths` are its files (relative to the root `urlOf` reads), each fetched with the
 * person's cookies. For a project folder with no git (plan 11). Throws with a readable message.
 */
export async function saveFolder(paths: readonly string[], urlOf: (path: string) => string, name: string, prefix = ""): Promise<number> {
	const files = paths.filter((p) => !prefix || p.startsWith(`${prefix}/`));
	if (files.length === 0) throw new Error("The folder is empty.");
	if (files.length > FOLDER_MAX_FILES) throw new Error(`The folder has more than ${FOLDER_MAX_FILES} files: download it from a terminal instead.`);
	const { zipStore } = await import("./zip.ts");
	const entries: { name: string; data: Uint8Array }[] = [];
	let bytes = 0;
	for (const path of files) {
		const res = await fetch(urlOf(path), { credentials: "include" });
		if (!res.ok) throw new Error(`${path} could not be read (${res.status}).`);
		const data = new Uint8Array(await res.arrayBuffer());
		bytes += data.length;
		if (bytes > FOLDER_MAX_BYTES) throw new Error("The folder is over 200 MB: download it from a terminal instead.");
		entries.push({ name: `${name}/${prefix ? path.slice(prefix.length + 1) : path}`, data });
	}
	const url = URL.createObjectURL(new Blob([zipStore(entries)], { type: "application/zip" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `${name}.zip`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
	return entries.length;
}
