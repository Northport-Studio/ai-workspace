/**
 * The Files and Search pages went into Everything (plan 7). Their old addresses still work: `/files…` and `/search…`
 * redirect to `/everything` with what they asked for.
 *
 * - `/files` is Everything with the Files filter; a file, a folder or the editor (`?path=`, `?dir=`, `?root=`,
 *   `?line=`, `?editor`) open the same in Everything's file browser.
 * - `/search?q=…&kinds=…` is Everything searched for `q`, with the search's kind group as Everything's filter.
 */

/** Everything's filters that a Search kind group (`kinds=`) becomes. */
const SEARCH_GROUP_TO_KIND: Record<string, string> = { files: "files", docs: "doc", projects: "project", plan: "task", messages: "chat", code: "files" };
const BROWSE = ["editor", "path", "dir", "root", "line"];

/** The query of `/everything` an old `/files` address becomes (with its leading `?`). */
export function everythingFromFiles(params: URLSearchParams): string {
	const next = new URLSearchParams();
	const browsing = BROWSE.some((key) => params.has(key));
	if (!browsing) next.set("kind", "files");
	for (const [key, value] of params) if (BROWSE.includes(key)) next.append(key, value);
	return `?${next}`.replace(/=(?=&|$)/g, "");
}

/** The query of `/everything` an old `/search` address becomes (empty, or with its leading `?`). */
export function everythingFromSearch(params: URLSearchParams): string {
	const next = new URLSearchParams();
	const q = params.get("q");
	if (q) next.set("q", q);
	const kind = SEARCH_GROUP_TO_KIND[params.get("kinds") ?? ""];
	if (kind) next.set("kind", kind);
	const ref = params.get("ref");
	if (ref) next.set("ref", ref);
	const query = next.toString();
	return query ? `?${query}` : "";
}
