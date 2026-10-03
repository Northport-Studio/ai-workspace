import { createHash } from "node:crypto";
import { merge3 } from "@yard/shared/merge";
import type { ConflictRecord } from "@yard/shared/protocol";

/**
 * Deciding what happens when a version of a file arrives and the file may
 * have changed since the writer took it. With the version both started
 * from (`base`):
 *
 * - nothing there, or still the base → the new version is written;
 * - the new version is the base, or what is there already → nothing to do;
 * - both changed text → a line merge; it is written when it is clean;
 * - otherwise → a conflict: the file stays as it is and the new version is
 *   kept aside, so nothing is lost.
 */
export type Outcome =
	| { action: "write"; data: Buffer; merged: boolean }
	| { action: "keep" }
	| { action: "conflict"; kind: ConflictRecord["kind"] }
	/** No base is known and both differ: the caller keeps its old behaviour. */
	| { action: "unknown" };

const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/i;

/** Text if no NUL byte in the start and it decodes as UTF-8 without loss. */
export function isText(data: Buffer): boolean {
	if (data.subarray(0, 8000).includes(0)) return false;
	return Buffer.from(data.toString("utf8"), "utf8").equals(data);
}

/** Pictures are compared by looking at them, text line by line, anything else as a whole file. */
export const kindOf = (path: string, ...versions: (Buffer | null)[]): ConflictRecord["kind"] => (IMAGE.test(path) ? "image" : versions.every((v) => v === null || isText(v)) ? "text" : "binary");

export const digest = (data: Buffer | string) => createHash("sha1").update(data).digest("hex");

export function decide(path: string, base: Buffer | null, current: Buffer | null, incoming: Buffer): Outcome {
	if (current === null) return { action: "write", data: incoming, merged: false };
	if (current.equals(incoming)) return { action: "keep" };
	if (base === null) return { action: "unknown" };
	if (current.equals(base)) return { action: "write", data: incoming, merged: false };
	if (incoming.equals(base)) return { action: "keep" };
	const kind = kindOf(path, base, current, incoming);
	if (kind === "text") {
		const result = merge3(base.toString("utf8"), current.toString("utf8"), incoming.toString("utf8"));
		if (result.clean) return { action: "write", data: Buffer.from(result.text, "utf8"), merged: true };
	}
	return { action: "conflict", kind };
}
