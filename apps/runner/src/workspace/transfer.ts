import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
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

const CHUNK_BYTES = 192 * 1024;
/** How many chunks may be on their way before the source waits for the target to catch up. */
const WINDOW = 16;

export type ExportChunk = { type: "data"; data: string } | { type: "end"; bytes: number } | { type: "error"; message: string };
export type ImportChunk = { type: "ack"; n: number } | { type: "done"; bytes: number } | { type: "error"; message: string };

/** Streams the home out. Chunks in are `{ type: "ack", n }`: how many data chunks the target has written. */
export function exportWorkspace(driver: BoxDriver, spec: BoxSpec, home: string, stream: StreamContext, onDone?: () => void): void {
	const handle = driver.exec(spec, ["tar", "-czf", "-", "-C", home, ...TRANSFER_EXCLUDES.flatMap((name) => ["--exclude", name]), "."]);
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
			if (code !== 0 && code !== 1) throw new Error(`packing failed (tar exit ${code}): ${stderr.trim().slice(0, 300)}`);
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

/** Unpacks what an export sends. Chunks in are `{ type: "data", data }` then `{ type: "end" }`. */
export function importWorkspace(driver: BoxDriver, spec: BoxSpec, home: string, stream: StreamContext, onDone?: () => void): void {
	// `-o`: files belong to the workspace user here, whoever owned them on the other machine.
	const handle = driver.exec(spec, ["tar", "-xzf", "-", "-C", home, "-o"], { interactive: true });
	let written = 0;
	let bytes = 0;
	let finished = false;
	let stderr = "";
	let queue: Promise<void> = Promise.resolve();

	void (async () => {
		for await (const part of handle.stderr as unknown as AsyncIterable<Uint8Array>) if (stderr.length < 2000) stderr += Buffer.from(part).toString("utf8");
	})();
	void (async () => {
		for await (const _ of handle.stdout as unknown as AsyncIterable<Uint8Array>) {
			// tar prints nothing here; the pipe is drained so it can never block.
		}
	})();

	const finish = (result: ImportChunk) => {
		if (finished) return;
		finished = true;
		stream.write(result);
		stream.end(0);
		onDone?.();
	};

	stream.onData((chunk) => {
		const c = chunk as { type?: string; data?: unknown };
		if (finished) return;
		if (c.type === "data" && typeof c.data === "string") {
			const data = Buffer.from(c.data, "base64");
			queue = queue.then(async () => {
				handle.write?.(data);
				await handle.drain?.();
				bytes += data.length;
				stream.write({ type: "ack", n: ++written } satisfies ImportChunk);
			});
		} else if (c.type === "end") {
			queue = queue.then(async () => {
				handle.closeStdin?.();
				const code = await handle.exited;
				if (code !== 0) return finish({ type: "error", message: `unpacking failed (tar exit ${code}): ${stderr.trim().slice(0, 300)}` });
				await runInBox(driver, spec, ["sh", "-c", REPAIR_WORKTREES, "sh", home], { timeoutMs: 120_000 });
				finish({ type: "done", bytes });
			});
		}
		queue = queue.catch((err) => finish({ type: "error", message: err instanceof Error ? err.message : String(err) }));
	});
	stream.onEnd(() => {
		if (finished) return;
		finished = true;
		handle.kill();
	});
}
