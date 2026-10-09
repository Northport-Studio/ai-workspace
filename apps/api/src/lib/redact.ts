/** Token shapes that must never be stored or shown, even if an agent prints them. */
const PATTERNS: RegExp[] = [
	/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
	/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
	/\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
	/\bsk-[A-Za-z0-9_-]{32,}\b/g,
	/(x-access-token|oauth2):[^@\s]{8,}@/g,
	/\bhrn_[A-Za-z0-9_-]{20,}\b/g,
	// Yard's own: API keys and runner tokens (`yhs_` ones date from before hosting was part of runners).
	/\byard_(pk|ok)_[0-9a-f]{20,}\b/g,
	/\by(rn|hs)_[A-Za-z0-9_-]{20,}\b/g,
];

/** Keys whose values are secret whatever they look like (audit payloads). */
const SECRET_KEY = /token|secret|password|credential|authorization|cookie|api_?key|private_?key|ciphertext|nonce/i;

/** A JSON value with secret-named fields replaced and every string passed through `redact`. */
export function redactValue(value: unknown, depth = 0): unknown {
	if (depth > 6) return "[…]";
	if (typeof value === "string") return redact(value).slice(0, 2000);
	if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactValue(v, depth + 1));
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).slice(0, 50).map(([k, v]) => [k, SECRET_KEY.test(k) ? "[redacted]" : redactValue(v, depth + 1)]));
	return value;
}

/** Replaces anything that looks like a credential, plus any exact values the caller knows are secret. */
export function redact(text: string, known: (string | null | undefined)[] = []): string {
	let out = text;
	for (const value of known) if (value && value.length >= 8) out = out.split(value).join("[redacted]");
	for (const pattern of PATTERNS) out = out.replace(pattern, (m) => (m.endsWith("@") ? "[redacted]@" : "[redacted]"));
	return out;
}
