/**
 * An app's log: a ring of the last 2000 lines per instance (fetching,
 * building, then the container's own output), each with a sequence number
 * that only grows. Values of the instance's secret variables are replaced
 * with `****` before a line is kept anywhere. Lines go out in batches as
 * `app.log` events, and the last run is also appended to
 * `<hosting dir>/logs/<instance>.log` (one JSON line each), so the backlog
 * survives a runner restart; a new start truncates that file.
 */
import type { AppLogLine } from "@yard/shared/protocol";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const RING_LINES = 2000;
const MAX_LINE_CHARS = 16_384;
const FLUSH_MS = 250;
/** Shorter secret values would blank out ordinary words. */
const MIN_SECRET_CHARS = 4;

type Stream = AppLogLine["stream"];

interface InstanceLog {
	ring: AppLogLine[];
	seq: number;
	secrets: string[];
	pending: AppLogLine[];
}

export function redactor(secrets: string[]): (text: string) => string {
	const values = [...new Set(secrets.filter((s) => s.length >= MIN_SECRET_CHARS))].sort((a, b) => b.length - a.length);
	if (values.length === 0) return (t) => t;
	return (text) => {
		let out = text;
		for (const v of values) if (out.includes(v)) out = out.split(v).join("****");
		return out;
	};
}

export class AppLogs {
	private readonly logs = new Map<string, InstanceLog>();
	private readonly watchers = new Map<string, Set<(lines: AppLogLine[]) => void>>();
	private timer: ReturnType<typeof setInterval> | null = null;

	constructor(
		private readonly dir: string,
		private readonly emit: (instanceId: string, lines: AppLogLine[]) => void,
		private readonly flushMs = FLUSH_MS,
	) {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
	}

	private file(instanceId: string): string {
		return join(this.dir, `${instanceId}.log`);
	}

	private get(instanceId: string): InstanceLog {
		let entry = this.logs.get(instanceId);
		if (!entry) {
			// After a restart the numbering continues from the file, so the API never sees a number twice.
			const last = this.fromFile(instanceId).at(-1);
			entry = { ring: [], seq: last ? last.seq : 0, secrets: [], pending: [] };
			this.logs.set(instanceId, entry);
		}
		return entry;
	}

	/** A new run: the file starts over, and these values are hidden from here on. */
	begin(instanceId: string, secrets: string[]): void {
		const entry = this.get(instanceId);
		this.flush(instanceId);
		entry.secrets = secrets;
		writeFileSync(this.file(instanceId), "", { mode: 0o600 });
	}

	/** Adds secret values to hide (database credentials known only later). */
	addSecrets(instanceId: string, secrets: string[]): void {
		this.get(instanceId).secrets.push(...secrets);
	}

	push(instanceId: string, stream: Stream, text: string): void {
		const entry = this.get(instanceId);
		const clipped = text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)} … (${text.length - MAX_LINE_CHARS} more characters)` : text;
		const line: AppLogLine = { seq: ++entry.seq, t: Date.now(), stream, text: redactor(entry.secrets)(clipped) };
		entry.ring.push(line);
		if (entry.ring.length > RING_LINES) entry.ring.splice(0, entry.ring.length - RING_LINES);
		entry.pending.push(line);
		if (!this.timer) this.timer = setInterval(() => this.flushAll(), this.flushMs);
	}

	/** Sends and writes what is waiting for one instance. */
	flush(instanceId: string): void {
		const entry = this.logs.get(instanceId);
		if (!entry || entry.pending.length === 0) return;
		const lines = entry.pending;
		entry.pending = [];
		try {
			appendFileSync(this.file(instanceId), lines.map((l) => `${JSON.stringify(l)}\n`).join(""), { mode: 0o600 });
		} catch {
			// A full disk loses the file copy, not the live lines.
		}
		this.emit(instanceId, lines);
		for (const watcher of this.watchers.get(instanceId) ?? []) watcher(lines);
	}

	/**
	 * A log stream (local direct): the backlog after `since` (at most `tail` lines) at once, then each batch as it is
	 * flushed. Returns the function that stops it.
	 */
	watch(instanceId: string, since: number, tail: number, onLines: (lines: AppLogLine[]) => void): () => void {
		const backlog = this.lines(instanceId, since, tail);
		if (backlog.length) onLines(backlog);
		// The ring holds lines not flushed yet: the backlog has them already, so the flush only sends what came after.
		let last = backlog.at(-1)?.seq ?? since;
		const watcher = (lines: AppLogLine[]) => {
			const fresh = lines.filter((l) => l.seq > last);
			if (!fresh.length) return;
			last = fresh.at(-1)!.seq;
			onLines(fresh);
		};
		const set = this.watchers.get(instanceId) ?? new Set();
		set.add(watcher);
		this.watchers.set(instanceId, set);
		return () => {
			set.delete(watcher);
			if (set.size === 0 && this.watchers.get(instanceId) === set) this.watchers.delete(instanceId);
		};
	}

	flushAll(): void {
		let waiting = false;
		for (const id of this.logs.keys()) this.flush(id);
		for (const e of this.logs.values()) waiting ||= e.pending.length > 0;
		if (!waiting && this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}

	private fromFile(instanceId: string): AppLogLine[] {
		const file = this.file(instanceId);
		if (!existsSync(file)) return [];
		const out: AppLogLine[] = [];
		for (const raw of readFileSync(file, "utf8").split("\n")) {
			if (!raw) continue;
			try {
				const l = JSON.parse(raw) as AppLogLine;
				if (typeof l.seq === "number" && typeof l.text === "string") out.push(l);
			} catch {
				// A line cut short by a crash.
			}
		}
		return out.slice(-RING_LINES);
	}

	/** Lines after `since`, at most the last `tail`: from the ring, or from the last run's file when the ring is empty. */
	lines(instanceId: string, since = 0, tail = 500): AppLogLine[] {
		const ring = this.logs.get(instanceId)?.ring ?? [];
		const source = ring.length > 0 ? ring : this.fromFile(instanceId);
		return source.filter((l) => l.seq > since).slice(-tail);
	}

	/** Reset: the ring and the file go. */
	clear(instanceId: string): void {
		this.logs.delete(instanceId);
		rmSync(this.file(instanceId), { force: true });
	}

	stop(): void {
		this.flushAll();
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}
}
