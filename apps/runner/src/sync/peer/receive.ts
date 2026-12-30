/**
 * The receiving side of a peer sync: a file a peer sends lands in the runner's own staging directory
 * (`<state>/peer-incoming/<workspace>/<receipt>`), never in the home, until `sync.apply` has checked its hash and
 * put it in place: streamed to a temporary file beside the target and renamed over it (`safeWriteStream`).
 */
import { createReadStream, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { StreamContext } from "../../rpc.ts";
import { safeOpenFile, safeRemove, safeWriteStream } from "../../fs/safe.ts";
import { writeFileStream } from "../../fs/stream.ts";
import { sha256File } from "../manifest.ts";

export const stagingRoot = (stateDir: string, workspaceId: string) => join(stateDir, "peer-incoming", workspaceId);

/** Takes `sync.receive`'s chunks into the staging file named by `receipt`. */
export function receiveStaged(stateDir: string, workspaceId: string, receipt: string, size: number, stream: StreamContext): void {
	const root = stagingRoot(stateDir, workspaceId);
	mkdirSync(root, { recursive: true, mode: 0o700 });
	writeFileStream(root, receipt, size, stream, () => {});
}

/** The staged file's hash and size, or null when nothing was staged under `receipt`. */
export async function stagedDigest(stateDir: string, workspaceId: string, receipt: string): Promise<{ sha256: string; size: number } | null> {
	const root = stagingRoot(stateDir, workspaceId);
	try {
		const file = safeOpenFile(root, receipt);
		const size = file.stat.size;
		file.close();
		return { sha256: await sha256File(root, receipt), size };
	} catch {
		return null;
	}
}

/** Copies the staged file to `relPath` under `home` (temporary file, then rename). Returns the bytes written. */
export async function placeStaged(stateDir: string, workspaceId: string, receipt: string, home: string, relPath: string): Promise<number> {
	const file = safeOpenFile(stagingRoot(stateDir, workspaceId), receipt);
	try {
		return await safeWriteStream(home, relPath, createReadStream("", { fd: file.fd, autoClose: false }));
	} finally {
		file.close();
	}
}

export function dropStaged(stateDir: string, workspaceId: string, receipt: string): void {
	try {
		safeRemove(stagingRoot(stateDir, workspaceId), receipt);
	} catch {
		// Already gone.
	}
}
