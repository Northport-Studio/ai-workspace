/**
 * The activity log: one JSON line per call the API made on this machine, in `<dataDir>/logs/activity.jsonl`. It
 * holds what was asked (the method, the workspace, who started it, how it ended), never params or file contents,
 * and it never leaves this machine: the desktop app reads it through the control socket.
 *
 * The data directory is the runner's own (not a workspace home a box can write to), so plain fs calls are fine here.
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import type { RequestedBy } from "@yard/shared/protocol";

export type ActivityOutcome = "ok" | "refused" | "approved" | "denied" | "error";

export interface ActivityEntry {
	at: string;
	method: string;
	workspaceId: string | null;
	requestedBy: RequestedBy | null;
	outcome: ActivityOutcome;
}

/** Past this size the file is moved to `activity.1.jsonl` (one older file kept). */
export const ACTIVITY_MAX_BYTES = 10 * 1024 * 1024;

export const activityPath = (dataDir: string) => join(dataDir, "logs", "activity.jsonl");

export class ActivityLog {
	private buffer: string[] = [];
	private timer: ReturnType<typeof setInterval> | null = null;
	readonly file: string;

	constructor(
		dataDir: string,
		private readonly o: { maxBytes?: number; flushMs?: number } = {},
	) {
		this.file = activityPath(dataDir);
	}

	append(entry: ActivityEntry): void {
		// Only these fields, whatever the caller passed: nothing from a call's params beyond them is ever written.
		const line: ActivityEntry = { at: entry.at, method: entry.method, workspaceId: entry.workspaceId, requestedBy: entry.requestedBy ? { userId: entry.requestedBy.userId, name: entry.requestedBy.name } : null, outcome: entry.outcome };
		this.buffer.push(JSON.stringify(line));
		// Calls come in bursts (a file tree is many fs.list): written together, at most a second late.
		if (!this.timer) {
			this.timer = setInterval(() => this.flush(), this.o.flushMs ?? 1000);
			this.timer.unref?.();
		}
		if (this.buffer.length >= 500) this.flush();
	}

	flush(): void {
		if (!this.buffer.length) return;
		const text = `${this.buffer.join("\n")}\n`;
		this.buffer = [];
		try {
			mkdirSync(join(this.file, ".."), { recursive: true, mode: 0o700 });
			if (existsSync(this.file) && statSync(this.file).size + text.length > (this.o.maxBytes ?? ACTIVITY_MAX_BYTES)) renameSync(this.file, this.file.replace(/\.jsonl$/, ".1.jsonl"));
			const fresh = !existsSync(this.file);
			appendFileSync(this.file, text, { mode: 0o600 });
			if (fresh) chmodSync(this.file, 0o600);
		} catch {
			// A full disk must not fail the calls being logged.
		}
	}

	/** The newest entries first, at most `limit`, optionally only one method or workspace. */
	read(filter: { limit?: number; method?: string; workspaceId?: string } = {}): ActivityEntry[] {
		this.flush();
		let lines: string[];
		try {
			lines = readFileSync(this.file, "utf8").split("\n");
		} catch {
			return [];
		}
		const out: ActivityEntry[] = [];
		const limit = Math.min(filter.limit ?? 200, 2000);
		for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
			if (!lines[i]) continue;
			try {
				const entry = JSON.parse(lines[i]!) as ActivityEntry;
				if (filter.method && entry.method !== filter.method) continue;
				if (filter.workspaceId && entry.workspaceId !== filter.workspaceId) continue;
				out.push(entry);
			} catch {
				// A line cut off by a crash.
			}
		}
		return out;
	}

	close(): void {
		this.flush();
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}
}
