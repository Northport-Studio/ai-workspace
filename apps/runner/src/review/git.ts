/**
 * What the review digest reads from git, in the box: the changed files with renames (`git diff --raw --numstat -z -M`)
 * and both sides of each in one `git cat-file --batch`. The fixtures next to the test are what git 2.39 prints.
 */
import type { BoxSpec } from "../box/driver.ts";
import { RpcError } from "../rpc.ts";
import type { Git } from "../git/run.ts";

export interface ChangedFile {
	path: string;
	/** The path at base, when git paired a rename. */
	oldPath: string | null;
	status: "A" | "M" | "D" | "R" | "T";
	/** Rename similarity, 0–100, for `R`. */
	similarity: number | null;
	oldBlob: string | null;
	newBlob: string | null;
	additions: number;
	deletions: number;
	binary: boolean;
}

const ZERO = /^0+$/;

/**
 * `git diff --raw --numstat -z -M --no-abbrev`: the raw records (`:<mode> <mode> <sha> <sha> <status>\0<path>\0`,
 * a second path for renames and copies) and then the numstat records (`<add>\t<del>\t<path>\0`, or for a rename
 * `<add>\t<del>\t\0<old>\0<new>\0`).
 */
export function parseRawNumstat(stdout: string): ChangedFile[] {
	const parts = stdout.split("\0");
	const files: ChangedFile[] = [];
	const byPath = new Map<string, ChangedFile>();
	let i = 0;
	while (i < parts.length) {
		const part = parts[i]!;
		if (part.startsWith(":")) {
			const [, , oldSha, newSha, statusField] = part.slice(1).split(" ");
			const letter = (statusField ?? "M")[0] as string;
			const twoPaths = letter === "R" || letter === "C";
			const first = parts[i + 1] ?? "";
			const second = twoPaths ? (parts[i + 2] ?? "") : null;
			i += twoPaths ? 3 : 2;
			// A copy is an addition that happens to look like another file.
			const status = (letter === "C" ? "A" : letter === "U" || letter === "X" ? "M" : letter) as ChangedFile["status"];
			const file: ChangedFile = {
				path: second ?? first,
				oldPath: letter === "R" ? first : null,
				status,
				similarity: letter === "R" ? Number(statusField!.slice(1)) || 0 : null,
				oldBlob: oldSha && !ZERO.test(oldSha) && letter !== "C" ? oldSha : null,
				newBlob: newSha && !ZERO.test(newSha) ? newSha : null,
				additions: 0,
				deletions: 0,
				binary: false,
			};
			files.push(file);
			byPath.set(file.path, file);
			continue;
		}
		if (!part) {
			i++;
			continue;
		}
		const fields = part.split("\t");
		if (fields.length < 3) {
			i++;
			continue;
		}
		const [add, del] = fields;
		let path = fields.slice(2).join("\t");
		i++;
		if (path === "") {
			// A rename: the old and the new path follow as their own records.
			path = parts[i + 1] ?? "";
			i += 2;
		}
		const file = byPath.get(path);
		if (!file) continue;
		file.binary = add === "-";
		file.additions = add === "-" ? 0 : Number(add) || 0;
		file.deletions = del === "-" ? 0 : Number(del) || 0;
	}
	return files;
}

/**
 * `git cat-file --batch` for the shas given on stdin, in that order: `<sha> blob <size>\n<content>\n`, or
 * `<sha> missing\n`. The output is read as text, so sizes in bytes do not index it: each object ends where the next
 * one's header begins, which is known because the order is.
 */
export function parseCatFileBatch(stdout: string, shas: string[]): Map<string, string> {
	const out = new Map<string, string>();
	let pos = 0;
	for (let n = 0; n < shas.length; n++) {
		const sha = shas[n]!;
		const header = stdout.indexOf("\n", pos);
		if (header < 0) break;
		const line = stdout.slice(pos, header);
		if (!line.startsWith(sha)) break;
		if (line.endsWith(" missing")) {
			pos = header + 1;
			continue;
		}
		const next = shas[n + 1];
		let end = stdout.length;
		if (next) {
			const at = stdout.indexOf(`\n${next} `, header);
			if (at >= 0) end = at;
		} else if (stdout.endsWith("\n")) end = stdout.length - 1;
		out.set(sha, stdout.slice(header + 1, end));
		pos = end + 1;
	}
	return out;
}

/** Reads the range a digest is computed for, in the box. */
export class ReviewGit {
	constructor(private readonly git: Git) {}

	/** HEAD and its merge base with `base` (`origin/main`). */
	async range(spec: BoxSpec, dir: string, base: string): Promise<{ baseSha: string; headSha: string }> {
		const head = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", "HEAD^{commit}"], { allowFail: true });
		if (head.code !== 0) throw new RpcError("no_commits", "This checkout has no commits yet.");
		const headSha = head.stdout.trim();
		const mb = await this.git.run(spec, dir, ["merge-base", base, headSha], { allowFail: true });
		if (mb.code !== 0) throw new RpcError("no_merge_base", `This branch has nothing in common with ${base}.`);
		return { baseSha: mb.stdout.trim(), headSha };
	}

	async changedFiles(spec: BoxSpec, dir: string, baseSha: string, headSha: string): Promise<ChangedFile[]> {
		const res = await this.git.run(spec, dir, ["diff", "--raw", "--numstat", "-z", "-M", "--no-abbrev", "--no-ext-diff", "--no-textconv", baseSha, headSha], { maxBytes: 32 * 1024 * 1024, timeoutMs: 120_000 });
		return parseRawNumstat(res.stdout);
	}

	/** Blob contents by sha, in one process. */
	async blobs(spec: BoxSpec, dir: string, shas: string[], maxBytes: number): Promise<Map<string, string>> {
		const unique = [...new Set(shas)].filter((s) => /^[0-9a-f]{40,64}$/.test(s));
		if (!unique.length) return new Map();
		const res = await this.git.run(spec, dir, ["cat-file", "--batch"], { stdin: `${unique.join("\n")}\n`, maxBytes, timeoutMs: 120_000 });
		return parseCatFileBatch(res.stdout, unique);
	}

	/** One file at a commit (a previous snapshot, `.gitattributes`), or null. */
	async show(spec: BoxSpec, dir: string, sha: string, path: string): Promise<string | null> {
		if (path.startsWith("-") || path.includes("\0")) return null;
		const res = await this.git.run(spec, dir, ["show", `${sha}:${path}`], { allowFail: true, maxBytes: 8 * 1024 * 1024 });
		return res.code === 0 ? res.stdout : null;
	}

	/** Paths in a directory at a commit. */
	async list(spec: BoxSpec, dir: string, sha: string, path: string): Promise<string[]> {
		if (path.startsWith("-") || path.includes("\0")) return [];
		const res = await this.git.run(spec, dir, ["ls-tree", "-z", "--name-only", sha, "--", `${path.replace(/\/$/, "")}/`], { allowFail: true });
		return res.stdout.split("\0").filter(Boolean);
	}

	/**
	 * Lines naming a word at a commit (`git grep -w -n`), for reach: `<path>:<line>:<text>` per line. Fixed strings only;
	 * the words come from symbol names.
	 */
	async grep(spec: BoxSpec, dir: string, sha: string, words: string[]): Promise<{ path: string; line: number; text: string }[]> {
		const safe = words.filter((w) => /^[A-Za-z_$][\w$]{2,100}$/.test(w));
		if (!safe.length) return [];
		const args = ["grep", "-w", "-n", "-I", "-F", "--no-color", "--full-name", ...safe.flatMap((w) => ["-e", w]), sha, "--"];
		const res = await this.git.run(spec, dir, args, { allowFail: true, maxBytes: 16 * 1024 * 1024, timeoutMs: 60_000 });
		return parseGrep(res.stdout, sha);
	}
}

/** `git grep -n <sha>`: `<sha>:<path>:<line>:<the whole line>` per matching line. */
export function parseGrep(stdout: string, sha: string): { path: string; line: number; text: string }[] {
	const out: { path: string; line: number; text: string }[] = [];
	const prefix = `${sha}:`;
	for (const row of stdout.split("\n")) {
		if (!row.startsWith(prefix)) continue;
		const m = /^(.+?):(\d+):(.*)$/.exec(row.slice(prefix.length));
		if (m) out.push({ path: m[1]!, line: Number(m[2]), text: m[3]! });
	}
	return out;
}
