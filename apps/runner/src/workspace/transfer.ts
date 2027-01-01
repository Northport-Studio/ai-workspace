import { createHash } from "node:crypto";
import type { BoxDriver, BoxSpec, ExecHandle } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { RUNTIME_DIR, USER_HOME_DIR } from "../fs/layout.ts";
import { log } from "../log.ts";
import type { StreamContext } from "../rpc.ts";

/**
 * Moving a workspace straight from one runner to another, with no bucket in
 * between. The source packs the whole home into a gzip'd tar and streams it
 * over its link; the API relays the chunks to the target, which unpacks
 * them. Both ends run `tar` inside the workspace's box, as the workspace
 * user, so nothing on either host is read or written outside the home and
 * the runner never opens a path the workspace could have swapped.
 *
 * Things that are rebuilt by installing are left behind.
 */
export const TRANSFER_EXCLUDES = ["node_modules", ".cache", ".venv", "__pycache__"];

/**
 * Where Docker mounts the workspace inside the box user's home (`~/workspace`). Docker creates this mount point as
 * root when it is missing, so a box on either end may hold a root-owned empty directory here that the workspace user
 * cannot set times on. It holds nothing of the workspace, so it is left out when packing and when unpacking: the
 * latter also covers archives from runners that still pack it.
 */
export const MOUNT_POINT_EXCLUDE = `--exclude=./${USER_HOME_DIR}/workspace`;
/** The same mount point in a home on layout v2 (`.yard/runtime/userhome/workspace`). */
const V2_USER_HOME = `${RUNTIME_DIR}/userhome`;
export const MOUNT_POINT_EXCLUDE_V2 = `--exclude=./${V2_USER_HOME}/workspace`;

/** What a failed `tar` said: its first line that is not the closing "Exiting with failure status". */
export function tarError(stderr: string): string {
	const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean);
	return (lines.find((l) => !/Exiting with failure status/i.test(l)) ?? lines[0] ?? "").slice(0, 300);
}

/**
 * Package caches in the user's `$HOME` do go along (`TRANSFER_EXCLUDES` would leave every `.cache` and `node_modules`
 * behind): the package managers' and the dependencies parked from dropped worktrees (`container/deps-cache.ts`), so the
 * first install after a move is a copy from the cache, not a download. Worktrees' own `node_modules` stay behind.
 */
export const TRANSFER_CACHES = [USER_HOME_DIR, V2_USER_HOME].flatMap((userHome) => [".cache/bun", ".cache/npm", ".cache/pnpm", ".cache/yard"].map((dir) => `./${userHome}/${dir}`));

/** `$1` the home, then the first tar's exclusions. Two archives, one after the other, in one gzip stream. */
const EXPORT_SCRIPT = `set -o pipefail
home=$1; shift
cd "$home" || exit 1
kept=()
for d in ${TRANSFER_CACHES.join(" ")}; do if [ -d "$d" ] && [ ! -L "$d" ]; then kept+=("$d"); fi; done
{ tar -cf - "$@" . && if [ \${#kept[@]} -gt 0 ]; then tar -cf - "\${kept[@]}"; fi; } | gzip -c`;

/** What packs a home: everything but what is rebuilt by installing and the mount point, then the package caches. */
export const exportArgs = (home: string) => ["bash", "-c", EXPORT_SCRIPT, "yard-export", home, MOUNT_POINT_EXCLUDE, MOUNT_POINT_EXCLUDE_V2, ...TRANSFER_EXCLUDES.flatMap((name) => ["--exclude", name])];

/**
 * The `tar` that unpacks one. `-o`: files belong to the workspace user here, whoever owned them on the other machine.
 * `-i`: an archive is two, one after the other (an older runner's is one, which reads the same).
 */
export const importArgs = (home: string) => ["tar", "-xizf", "-", "-C", home, "-o", MOUNT_POINT_EXCLUDE, MOUNT_POINT_EXCLUDE_V2];

const CHUNK_BYTES = 192 * 1024;
/** How many chunks may be on their way before the source waits for the target to catch up. */
const WINDOW = 16;

export type ExportChunk = { type: "data"; data: string } | { type: "end"; bytes: number } | { type: "error"; message: string };
export type ImportChunk = { type: "ack"; n: number } | { type: "done"; bytes: number } | { type: "error"; message: string };

/** Streams the home out (or what `argv` prints: a run move's archive). Chunks in are `{ type: "ack", n }`: how many data chunks the target has written. */
export function exportWorkspace(driver: BoxDriver, spec: BoxSpec, home: string, stream: StreamContext, onDone?: () => void, argv: string[] = exportArgs(home)): void {
	const handle = driver.exec(spec, argv);
	let sent = 0;
	let acked = 0;
	let bytes = 0;
	let ended = false;
	let wake: (() => void) | null = null;
	let stderr = "";

	stream.onData((chunk) => {
		const c = chunk as { type?: string; n?: unknown };
		if (c.type === "ack" && typeof c.n === "number") {
			acked = Math.max(acked, c.n);
			wake?.();
		}
	});
	stream.onEnd(() => {
		ended = true;
		wake?.();
		handle.kill();
	});

	const room = async () => {
		while (!ended && sent - acked >= WINDOW) await new Promise<void>((resolve) => (wake = resolve));
		wake = null;
	};
	const push = async (part: Uint8Array) => {
		await room();
		if (ended) return;
		stream.write({ type: "data", data: Buffer.from(part).toString("base64") } satisfies ExportChunk);
		sent++;
		bytes += part.length;
	};

	void (async () => {
		try {
			void (async () => {
				for await (const part of handle.stderr as unknown as AsyncIterable<Uint8Array>) if (stderr.length < 2000) stderr += Buffer.from(part).toString("utf8");
			})();
			let pending = Buffer.alloc(0);
			for await (const part of handle.stdout as unknown as AsyncIterable<Uint8Array>) {
				pending = pending.length ? Buffer.concat([pending, part]) : Buffer.from(part);
				while (pending.length >= CHUNK_BYTES) {
					await push(pending.subarray(0, CHUNK_BYTES));
					pending = pending.subarray(CHUNK_BYTES);
				}
				if (ended) return;
			}
			if (pending.length) await push(pending);
			const code = await handle.exited;
			if (ended) return;
			// GNU tar exits 1 for "file changed as we read it": the archive is complete.
			if (code !== 0 && code !== 1) throw new Error(`packing failed (tar exit ${code}): ${tarError(stderr)}`);
			stream.write({ type: "end", bytes } satisfies ExportChunk);
		} catch (err) {
			log.warn("workspace_export_failed", { workspaceId: spec.workspaceId, error: String(err) });
			stream.write({ type: "error", message: err instanceof Error ? err.message : String(err) } satisfies ExportChunk);
		} finally {
			ended = true;
			stream.end(0);
			onDone?.();
		}
	})();
}

/**
 * Makes git worktrees usable again after the home moved: their pointers are
 * absolute paths, and the home sits somewhere else on this machine.
 */
const REPAIR_WORKTREES = `
cd "$1" || exit 0
for repo in repos/*; do
	[ -d "$repo/.git" ] || continue
	name=\${repo#repos/}
	for wt in */"$name"; do
		[ -f "$wt/.git" ] && git -C "$repo" worktree repair "$PWD/$wt" >/dev/null 2>&1
	done
done
exit 0
`;

/**
 * Lists what an export packs, NUL-separated: directories, symlinks and files (with size and mode), then `H`, then the
 * files' sha256 sums. The same things are left out as by `exportArgs`. Run in the box, as the workspace user.
 */
const MANIFEST = `
cd "$1" || exit 2
skip() { find . \\( -path ./${USER_HOME_DIR}/workspace -o -path ./${V2_USER_HOME}/workspace ${TRANSFER_EXCLUDES.map((name) => `-o -name '${name}'`).join(" ")} \\) -prune -o "$@"; }
skip -type d -printf 'd\\t%P\\0' -o -type l -printf 'l\\t%P\\t%l\\0' -o -type f -printf 'f\\t%P\\t%s\\t%m\\0' || exit 3
printf 'H\\0'
skip -type f -print0 | xargs -0 -r sha256sum -z || exit 4
`;

/**
 * Files that `git worktree repair` rewrites after unpacking, because they hold the home's absolute path: a worktree's
 * `.git` pointer and its `gitdir` in the primary clone. They must exist on both sides; their contents may differ.
 */
const rewrittenOnImport = (path: string) => path === ".git" || path.endsWith("/.git") || /^repos\/[^/]+\/\.git\/worktrees\/[^/]+\/gitdir$/.test(path);

export interface Manifest {
	files: number;
	dirs: number;
	symlinks: number;
	bytes: number;
	digest: string;
	entries?: string[];
}

/** Sums up a home as a move copies it (see `MANIFEST`). Throws when it cannot be read whole. */
export async function manifestOf(driver: BoxDriver, spec: BoxSpec, home: string, list = false): Promise<Manifest> {
	const res = await runInBox(driver, spec, ["sh", "-c", MANIFEST, "sh", home], { timeoutMs: 30 * 60_000, maxBytes: 512 * 1024 * 1024 });
	if (res.code !== 0) throw new Error(`listing the files failed (exit ${res.code}): ${res.stderr.trim().split("\n")[0]?.slice(0, 300) ?? ""}`);
	if (res.truncated) throw new Error("too many files to compare");
	const parts = res.stdout.split("\0");
	const split = parts.indexOf("H");
	if (split < 0) throw new Error("listing the files ended early");
	const hashes = new Map<string, string>();
	for (const line of parts.slice(split + 1)) {
		// "<sha256>  ./<path>"
		if (line.length > 68) hashes.set(line.slice(68), line.slice(0, 64));
	}
	const entries: string[] = [];
	let files = 0;
	let dirs = 0;
	let symlinks = 0;
	let bytes = 0;
	for (const line of parts.slice(0, split)) {
		const [kind, path, a, b] = line.split("\t");
		if (!kind || !path) continue;
		const at = JSON.stringify(path);
		if (kind === "d") {
			dirs++;
			entries.push(`d ${at}`);
		} else if (kind === "l") {
			symlinks++;
			entries.push(`l ${at} -> ${JSON.stringify(a ?? "")}`);
		} else if (kind === "f") {
			files++;
			const size = Number(a);
			bytes += size;
			const executable = (Number.parseInt(b ?? "0", 8) & 0o100) !== 0;
			const hash = rewrittenOnImport(path) ? "-" : (hashes.get(path) ?? "?");
			entries.push(`f ${at} ${rewrittenOnImport(path) ? "-" : size}${executable ? " x" : ""} ${hash}`);
		}
	}
	entries.sort();
	const digest = createHash("sha256").update(entries.join("\n")).digest("hex");
	return { files, dirs, symlinks, bytes, digest, ...(list ? { entries } : {}) };
}

/**
 * Empties a home before an import unpacks into it, so it ends up holding exactly what the other runner packed: `tar`
 * only adds, and what provisioning made here (a fresh canvas history, starter files) would otherwise stay next to it,
 * bringing back what was deleted over there. The mount point stays, and so do the directories it hangs from.
 */
const CLEAR_HOME = `
[ -n "$1" ] && [ "$1" != / ] && cd "$1" || exit 2
find . -mindepth 1 -depth ! -path ./.yard ! -path ./${USER_HOME_DIR} ! -path ./${USER_HOME_DIR}/workspace ! -path './${USER_HOME_DIR}/workspace/*' ! -path ./${RUNTIME_DIR} ! -path ./${V2_USER_HOME} ! -path ./${V2_USER_HOME}/workspace ! -path './${V2_USER_HOME}/workspace/*' -delete
`;

/**
 * Unpacks what an export sends. Chunks in are `{ type: "data", data }` then `{ type: "end" }`. With `argv`, the bytes go
 * to that command's stdin instead (a run move's archive), and the home is neither emptied first nor repaired after.
 */
export function importWorkspace(driver: BoxDriver, spec: BoxSpec, home: string, stream: StreamContext, onDone?: () => void, argv?: string[]): void {
	let handle: ExecHandle | null = null;
	let written = 0;
	let bytes = 0;
	let finished = false;
	let stderr = "";

	const start = async () => {
		const cleared = argv ? { code: 0, stderr: "" } : await runInBox(driver, spec, ["sh", "-c", CLEAR_HOME, "sh", home], { timeoutMs: 10 * 60_000 });
		if (cleared.code !== 0) throw new Error(`could not empty the new home before unpacking: ${cleared.stderr.trim().split("\n")[0]?.slice(0, 300) ?? ""}`);
		if (finished) return;
		const tar = driver.exec(spec, argv ?? importArgs(home), { interactive: true });
		handle = tar;
		void (async () => {
			for await (const part of tar.stderr as unknown as AsyncIterable<Uint8Array>) if (stderr.length < 2000) stderr += Buffer.from(part).toString("utf8");
		})();
		void (async () => {
			for await (const _ of tar.stdout as unknown as AsyncIterable<Uint8Array>) {
				// tar prints nothing here; the pipe is drained so it can never block.
			}
		})();
	};

	const finish = (result: ImportChunk) => {
		if (finished) return;
		finished = true;
		stream.write(result);
		stream.end(0);
		onDone?.();
	};
	let queue: Promise<void> = start().catch((err) => finish({ type: "error", message: err instanceof Error ? err.message : String(err) }));

	stream.onData((chunk) => {
		const c = chunk as { type?: string; data?: unknown };
		if (finished) return;
		if (c.type === "data" && typeof c.data === "string") {
			const data = Buffer.from(c.data, "base64");
			queue = queue.then(async () => {
				if (!handle) return;
				handle.write?.(data);
				await handle.drain?.();
				bytes += data.length;
				stream.write({ type: "ack", n: ++written } satisfies ImportChunk);
			});
		} else if (c.type === "end") {
			queue = queue.then(async () => {
				if (!handle) return;
				handle.closeStdin?.();
				const code = await handle.exited;
				if (code !== 0) return finish({ type: "error", message: `unpacking failed (tar exit ${code}): ${tarError(stderr)}` });
				if (!argv) await runInBox(driver, spec, ["sh", "-c", REPAIR_WORKTREES, "sh", home], { timeoutMs: 120_000 });
				finish({ type: "done", bytes });
			});
		}
		queue = queue.catch((err) => finish({ type: "error", message: err instanceof Error ? err.message : String(err) }));
	});
	stream.onEnd(() => {
		if (finished) return;
		finished = true;
		handle?.kill();
	});
}
