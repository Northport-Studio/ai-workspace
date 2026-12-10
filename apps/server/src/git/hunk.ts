/**
 * One hunk of a file's diff as a patch of its own, for `git apply -R`: the Changes tab's "Revert this change". The
 * hunk comes from a browser, so only hunk lines are taken (`@@` once, then ` `, `+`, `-` and `\`), and the file header
 * is written here from the checked path: the patch can touch that one file and nothing else.
 */
import { RpcError } from "../rpc.ts";
import { isRepoPath } from "./blobs.ts";

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** A path as a patch header writes it: C-quoted when it has a character git quotes. */
function headerName(prefix: string, path: string): string {
	const plain = `${prefix}${path}`;
	if (!/["\\\t]/.test(plain)) return plain;
	return `"${plain.replace(/["\\]/g, (c) => `\\${c}`).replace(/\t/g, "\\t")}"`;
}

/** The patch of `hunk` alone against `path`; throws `invalid_hunk` / `invalid_path` for anything else. */
export function hunkPatch(path: string, hunk: string): string {
	if (!isRepoPath(path)) throw new RpcError("invalid_path", "invalid path");
	const lines = hunk.replace(/\r?\n$/, "").split("\n");
	const head = HEADER.exec(lines[0] ?? "");
	if (!head || lines.length < 2) throw new RpcError("invalid_hunk", "That is not one hunk of a diff.");
	let removed = 0;
	let added = 0;
	for (const line of lines.slice(1)) {
		const sign = line[0];
		if (sign === " ") (removed++, added++);
		else if (sign === "-") removed++;
		else if (sign === "+") added++;
		else if (sign !== "\\") throw new RpcError("invalid_hunk", "That is not one hunk of a diff.");
	}
	const oldCount = head[2] === undefined ? 1 : Number(head[2]);
	const newCount = head[4] === undefined ? 1 : Number(head[4]);
	if (removed !== oldCount || added !== newCount) throw new RpcError("invalid_hunk", "The hunk is cut short: load the full diff and try again.");
	// A hunk that adds a whole file (`-0,0`) or removes one (`+0,0`): reversed, the file goes or comes back.
	const created = oldCount === 0 && head[1] === "0";
	const deleted = newCount === 0 && head[3] === "0";
	const header = [
		`diff --git ${headerName("a/", path)} ${headerName("b/", path)}`,
		...(created ? ["new file mode 100644"] : deleted ? ["deleted file mode 100644"] : []),
		`--- ${created ? "/dev/null" : headerName("a/", path)}`,
		`+++ ${deleted ? "/dev/null" : headerName("b/", path)}`,
	];
	return `${[...header, ...lines].join("\n")}\n`;
}
