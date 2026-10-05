/** Single-line JSON logs. Anything registered with `redact` is scrubbed from every line. */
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
	return out;
}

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
}

export const log = {
	info: (tag: string, fields: Fields = {}) => write("info", tag, fields),
	warn: (tag: string, fields: Fields = {}) => write("warn", tag, fields),
	error: (tag: string, fields: Fields = {}) => write("error", tag, fields),
};
