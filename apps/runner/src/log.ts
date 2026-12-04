/** Single-line JSON logs. Anything registered with `redact` is scrubbed from every line. */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";

const secrets = new Set<string>();

export function redact(...values: (string | undefined | null)[]): void {
	for (const v of values) if (v && v.length >= 8) secrets.add(v);
}

export function unredact(value: string): void {
	secrets.delete(value);
}

export function scrub(text: string): string {
	let out = text;
	for (const s of secrets) out = out.split(s).join("[redacted]");
	// Credentials written into a URL (`https://x-access-token:…@github.com/…`) are never shown, registered or not.
	return out.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@"']+@/gi, "$1[redacted]@");
}

/** A log file next to the console: a runner started in a terminal (no service writing its output to a file) keeps one too. */
const MAX_LOG_BYTES = 10 * 1024 * 1024;
let sink: { path: string; bytes: number } | null = null;

/** Also appends every line to `path` (made if missing), starting it again as `<path>.1` past 10 MB. */
export function logToFile(path: string): void {
	try {
		mkdirSync(dirname(path), { recursive: true });
		sink = { path, bytes: existsSync(path) ? statSync(path).size : 0 };
	} catch {
		sink = null;
	}
}

/** The file `logToFile` appends to, or null. */
export const logFilePath = (): string | null => sink?.path ?? null;

function append(line: string): void {
	if (!sink) return;
	try {
		if (sink.bytes + line.length > MAX_LOG_BYTES) {
			renameSync(sink.path, `${sink.path}.1`);
			sink.bytes = 0;
		}
		appendFileSync(sink.path, `${line}\n`);
		sink.bytes += line.length + 1;
	} catch {
		// A log file that cannot be written never stops the runner: the console still has every line.
	}
}

/** What `--debug` / `YARD_DEBUG` turned on: `git` logs every git command with its timing and git's own trace. */
const debugAreas = new Set<string>();

/** `value` is a comma-separated list (`git`), `1`/`true`/`all` for everything; empty turns debugging off. */
export function setDebug(value: string | undefined | null): void {
	debugAreas.clear();
	for (const part of (value ?? "").split(",").map((p) => p.trim().toLowerCase())) {
		if (!part || part === "0" || part === "false" || part === "off") continue;
		if (part === "1" || part === "true" || part === "all") debugAreas.add("git");
		else debugAreas.add(part);
	}
}

export const debugging = (area: "git"): boolean => debugAreas.has(area);

type Fields = Record<string, unknown>;

let muted = false;
/** Silences the log for a while: the setup's token check prints its own outcome, not the link's reconnect lines. */
export function muteLog(on: boolean): void {
	muted = on;
}

function write(level: "info" | "warn" | "error", tag: string, fields: Fields): void {
	if (muted) return;
	const line = scrub(JSON.stringify({ t: new Date().toISOString(), level, tag, ...fields }));
	if (level === "error") console.error(line);
	else console.log(line);
	append(line);
}

export const log = {
	info: (tag: string, fields: Fields = {}) => write("info", tag, fields),
	warn: (tag: string, fields: Fields = {}) => write("warn", tag, fields),
	error: (tag: string, fields: Fields = {}) => write("error", tag, fields),
};
