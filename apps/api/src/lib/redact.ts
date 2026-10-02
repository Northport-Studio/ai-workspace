/** Token shapes that must never be stored or shown, even if an agent prints them. */
const PATTERNS: RegExp[] = [
	/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
	/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
	/\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
	/\bsk-[A-Za-z0-9_-]{32,}\b/g,
	/(x-access-token|oauth2):[^@\s]{8,}@/g,
	/\bhrn_[A-Za-z0-9_-]{20,}\b/g,
];

/** Replaces anything that looks like a credential, plus any exact values the caller knows are secret. */
export function redact(text: string, known: (string | null | undefined)[] = []): string {
	let out = text;
	for (const value of known) if (value && value.length >= 8) out = out.split(value).join("[redacted]");
	for (const pattern of PATTERNS) out = out.replace(pattern, (m) => (m.endsWith("@") ? "[redacted]@" : "[redacted]"));
	return out;
}
