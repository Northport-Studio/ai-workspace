/**
 * The repositories of a workspace as rows of the Files page's tree: each
 * repository a row at the top, its folders and files under it once it is
 * unfolded and listed. No state: `repo-files.svelte.ts` holds what is open.
 */
import type { FileTreeNode, IconName } from "@yard/shared/ui";
import { treeRows } from "#lib/code/roots.ts";
import { previewKind } from "./preview-kind.ts";

/** A repository of the workspace, as its row needs it. */
export interface RepoRoot {
	/** Directory name under `~/repos`; never contains a slash. */
	slug: string;
	/** `owner/name`. */
	fullName: string;
	/** The branch the workspace reads it at. */
	branch: string;
	/** What is said in place of the branch while there is nothing to read: "Cloning…". */
	busy?: string | null;
}

/** The files of one repository, as far as they are known. */
export interface RepoListing {
	status: "loading" | "ready" | "error";
	files: readonly string[];
	/** The repository has more files than the list carries. */
	truncated: boolean;
	error: string | null;
}

/** A row's key in the tree: the repository's directory, then the path inside it. */
export const repoKey = (slug: string, path = ""): string => (path ? `${slug}/${path}` : slug);

/** The repository and the path inside it that a row's key names. */
export function splitRepoKey(key: string): { slug: string; path: string } {
	const at = key.indexOf("/");
	return at < 0 ? { slug: key, path: "" } : { slug: key.slice(0, at), path: key.slice(at + 1) };
}

/** `atlas` for `northport/atlas`: the owner is the same for most of a workspace's repositories. */
export const repoName = (fullName: string): string => fullName.split("/").pop() || fullName;

/** The icon a file's row carries: a page for what is read, brackets for code, a picture for images. */
export function fileIcon(path: string): IconName {
	const kind = previewKind(path);
	if (kind === "markdown" || kind === "text") return "file-text";
	if (kind === "code") return "code";
	if (kind === "image") return "image";
	return "file";
}

/**
 * Rows in display order. A repository that is unfolded shows its files (folders first, as every file tree does), or
 * a line saying that they are being listed or why they could not be.
 */
export function repoNodes(repos: readonly RepoRoot[], listing: (slug: string) => RepoListing | undefined, isOpen: (key: string) => boolean): FileTreeNode[] {
	const nodes: FileTreeNode[] = [];
	for (const repo of repos) {
		const open = isOpen(repo.slug);
		nodes.push({ path: repo.slug, name: repoName(repo.fullName), depth: 0, dir: true, open, icon: "book-marked", meta: repo.busy ?? repo.branch });
		if (!open) continue;
		const list = listing(repo.slug);
		const note = (name: string, tone: "plain" | "error" = "plain") => nodes.push({ path: `${repo.slug}/`, name, depth: 1, dir: false, note: tone });
		if (!list || list.status === "loading") {
			note("Listing files…");
			continue;
		}
		if (list.status === "error") {
			note(list.error ?? "The files could not be listed.", "error");
			continue;
		}
		if (list.files.length === 0) {
			note("No files.");
			continue;
		}
		for (const row of treeRows(list.files, (dir) => isOpen(repoKey(repo.slug, dir))).rows) {
			nodes.push({ path: repoKey(repo.slug, row.path), name: row.name, depth: row.depth + 1, dir: row.dir, open: row.dir ? row.open : undefined, icon: row.dir ? undefined : fileIcon(row.path) });
		}
		if (list.truncated) nodes.push({ path: `${repo.slug}//more`, name: "There are more files than are listed here.", depth: 1, dir: false, note: "plain" });
	}
	return nodes;
}

/** Where a file of a repository is on GitHub, at a branch; with `dir`, a folder (or the repository itself, at no path). */
export function githubFileUrl(fullName: string, branch: string, path: string, dir = false): string {
	const parts = (text: string) => text.split("/").map(encodeURIComponent).join("/");
	return `https://github.com/${parts(fullName)}/${dir ? "tree" : "blob"}/${parts(branch)}${path ? `/${parts(path)}` : ""}`;
}
