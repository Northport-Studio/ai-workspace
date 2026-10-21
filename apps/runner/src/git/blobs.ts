/**
 * Parsers for `repo.blobs` (monitors' linked files): which blob each path is at a commit, and the last commit that
 * touched a path. The fixtures next to the test are what git 2.39 prints.
 */

/** A branch, tag or commit to read at, as `isGitRef` in the shared doc schema allows it, and never an option. */
export function isReadableRef(ref: string): boolean {
	return /^[A-Za-z0-9._+@#][A-Za-z0-9._\-/+@#]{0,199}$/.test(ref) && !ref.includes("..") && !ref.endsWith("/") && !ref.endsWith(".lock") && !ref.includes("//") && !ref.includes("@{");
}

/** A path a linked file may name: inside the repository, and nothing git would read as an option or a pathspec trick. */
export function isRepoPath(path: string): boolean {
	if (!path || path.length > 500 || path.startsWith("/") || path.startsWith("-") || path.startsWith(":")) return false;
	if (/[\0\n\r]/.test(path)) return false;
	return !path.split("/").some((part) => part === "" || part === "." || part === "..");
}

/** `git ls-tree -z <commit> -- <paths…>`: `<mode> <type> <sha>\t<path>\0` per entry. Only files (blobs) are kept. */
export function parseLsTree(stdout: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const record of stdout.split("\0")) {
		const tab = record.indexOf("\t");
		if (tab < 0) continue;
		const [, type, sha] = record.slice(0, tab).split(" ");
		if (type !== "blob" || !sha || !/^[0-9a-f]{40,64}$/.test(sha)) continue;
		out.set(record.slice(tab + 1), sha);
	}
	return out;
}

/** `git log -1 --format=%H%x1f%an%x1f%aI -- <path>`: one line, or nothing for a path no commit touched. */
export function parseLastCommit(stdout: string): { sha: string; author: string; at: string } | null {
	const [sha, author, at] = stdout.trim().split("\x1f");
	if (!sha || !/^[0-9a-f]{40,64}$/.test(sha)) return null;
	return { sha, author: author ?? "", at: at ?? "" };
}
