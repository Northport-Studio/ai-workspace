/**
 * What an address of the app points at, as a reference: what a click in a pane opens in place. An address that is no
 * one thing (a list, another tab of the project the pane is in) is null, and is followed as any link.
 */
import type { EntityRef } from "@yard/shared/entity";

const MONITORS = new Set(["cron", "flows", "status", "incidents", "runs"]);

/** `here` is the project the pane is in: its own tabs are navigation, not references. */
export function refOfHref(address: string, base: string, here: string | null, origin = "http://x"): EntityRef | null {
	let url: URL;
	try {
		url = new URL(address, origin);
	} catch {
		return null;
	}
	if (url.origin !== new URL(origin).origin || !url.pathname.startsWith(`${base}/`)) return null;
	const parts = url.pathname.slice(base.length + 1).split("/").map(decodeURIComponent);
	const [place, id, more] = parts;
	const params = url.searchParams;
	const path = params.get("path");
	if (place === "docs" && id) return { kind: "doc", id };
	if (place === "canvases" && id) return { kind: "canvas", id };
	if (place === "prototypes" && id) return { kind: "prototype", id };
	if (place === "g" && id) return { kind: "goal", id };
	if (place === "monitors" && id && more && !parts[3] && MONITORS.has(id)) return { kind: "monitor", id: more };
	if (place === "files" && path) return fileRef(path, null, params);
	if (place === "c" && id) {
		if (path) return fileRef(path, id, params);
		const commit = params.get("commit");
		if (commit) return { kind: "repo-commit", id: commit, scope: { containerId: id }, ...(params.get("repo") ? { repo: { repoId: params.get("repo")! } } : {}) };
		if (url.hash === "#report") return { kind: "block", blockType: "report", id, scope: { containerId: id } };
		if (id !== here) return { kind: "project", id };
	}
	return null;
}

function fileRef(path: string, container: string | null, params: URLSearchParams): EntityRef {
	const root = params.get("root");
	const line = Number(params.get("line"));
	return {
		kind: "file",
		id: path,
		...(container ? { scope: { containerId: container } } : {}),
		...(root || line ? { repo: { repoId: root ?? "", path, ...(line ? { lines: { from: line } } : {}) } } : {}),
	};
}
