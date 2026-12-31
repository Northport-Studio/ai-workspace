/** The desktop window's trace: one line per thing the backend does, and what a runner's log says about why it stopped. */
import { redactSecrets } from "@yard/shared/redact";
import type { SetupEvent } from "../setup-steps.ts";

/** One line of what the backend is doing, shown while the window waits for it (the "Starting" screen). */
export interface TraceLine {
	n: number;
	at: string;
	text: string;
}

/** A runner refused for its version: the server's `runner_outdated` sentence, or what older runners say about it. */
export const OUTDATED_RE = /runner_outdated|is older than [\d.]+|too old for the API|versionMismatch/i;
/** A token the server refused: starting again does not help. */
const REFUSED_RE = /token (was )?(refused|rejected)|tokenRejected|not enrolled/i;

/**
 * Why a runner stopped right after it started, from its last log lines: the newest line that says it was refused for
 * its version or its token. Null when the log shows neither (it may still be starting).
 */
export function startFailureReason(lines: string[]): string | null {
	for (const raw of [...lines].reverse()) {
		const line = redactSecrets(raw).trim();
		if (!OUTDATED_RE.test(line) && !REFUSED_RE.test(line)) continue;
		// The API's own sentence when there is one: `runner_outdated: Runner v0.51.0 is older than 0.60.0, …`.
		const said = /runner_outdated: ([^)]*)/.exec(line)?.[1] ?? line.replace(/^.*?\b(error|fatal|warn)\b[:\s]*/i, "");
		return said.replace(/^yard:\s*/, "").slice(0, 300);
	}
	return null;
}

/**
 * The lines of `after` that were not in `before` (two reads of a log's last lines): what follows the longest end of
 * `before` that `after` starts with. All of `after` when they do not overlap.
 */
export function newLogLines(before: string[], after: string[]): string[] {
	for (let k = Math.min(before.length, after.length); k > 0; k--) {
		if (after.slice(0, k).every((line, i) => line === before[before.length - k + i])) return after.slice(k);
	}
	return after;
}

/** A task's event as one line of the trace. */
export function eventLine(e: SetupEvent): string | null {
	switch (e.type) {
		case "step":
			return `${e.step}: ${e.mark}${e.detail ? ` · ${e.detail}` : ""}`;
		case "detail":
		case "next":
			return e.text;
		case "done":
			return `done (exit ${e.exitCode})`;
		case "install":
			return `${e.label}: ${e.state}`;
		case "check":
			return `check ${e.result.title}: ${e.result.state}${e.result.detail ? ` · ${e.result.detail}` : ""}`;
		case "connect":
			return `waiting for the browser (code ${e.code})`;
		case "connected":
			return e.runners.length ? `confirmed: runs workspaces for ${e.runners.map((r) => (r.scope === "personal" ? "you" : (r.orgName ?? r.name))).join(", ")}` : "confirmed: the yard command only, no workspaces here";
		default:
			return null;
	}
}
