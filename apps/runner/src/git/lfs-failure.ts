/**
 * Which way a Git LFS step failed, read from git's (or git-lfs's) output, and the line that says so: git-lfs missing
 * where git runs, a download GitHub refused, objects not on the server, or anything else from the LFS filter. What
 * the API turns into a sentence (`setupErrorText`), so "install git-lfs" is said only when it is missing.
 */
export type LfsFailureKind = "missing" | "auth" | "not_found" | "other";

const LFS_PATTERNS: [LfsFailureKind, RegExp][] = [
	["missing", /'lfs' is not a git command|git-lfs(\.exe)?['"]?:? (command )?not found|git-lfs: not found|executable file not found|cannot run git-lfs|git-lfs was not found/i],
	["auth", /Authentication required|\b40[13]\b|Unauthorized|Forbidden|batch response:.*(access|denied|credentials)|could not read Username|credentials? (for|were) .*(not found|rejected)/i],
	["not_found", /Object does not exist on the server|\b404\b|not found on the server|object .* not found/i],
	["other", /smudge filter lfs failed|git-lfs filter-process|external filter .*git-lfs|Smudge error|Error downloading object|batch response:|git-lfs/i],
];

/** Null: not an LFS failure. The most specific kind wins; its last matching line is the one kept. */
export function lfsFailure(output: string): { kind: LfsFailureKind; line: string } | null {
	const lines = output
		.split("\n")
		.map((line) => line.split("\r").pop()?.trim() ?? "")
		.filter(Boolean);
	for (const [kind, pattern] of LFS_PATTERNS) {
		const line = [...lines].reverse().find((one) => pattern.test(one));
		if (line) return { kind, line: line.slice(0, 300) };
	}
	return null;
}
