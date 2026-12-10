/**
 * Secret masking, in one place: stored agent output and audit payloads (API), log lines and support text (runner),
 * and incident evidence (API and runners, ported from Internalize's redact.ts). Every variant masks the token shapes
 * in `TOKENS`; each adds what its text needs on top.
 */

/** Token shapes that must never be stored or shown, even if an agent prints them. */
const TOKENS: RegExp[] = [
	/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
	/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
	/\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
	/\bsk-[A-Za-z0-9_-]{32,}\b/g,
	/(?:x-access-token|oauth2):[^@\s]{8,}@/g,
	/\bhrn_[A-Za-z0-9_-]{20,}\b/g,
	// Yard's own: API keys and runner tokens (`yhs_` ones date from before hosting was part of runners).
	/\byard_(?:pk|ok)_[0-9a-f]{20,}\b/g,
	/\by(?:rn|hs)_[A-Za-z0-9_-]{20,}\b/g,
	// Credentials written into a URL (`https://x-access-token:…@github.com/…`): the scheme stays.
	/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@"']+@/gi,
];

/** Keys whose values are secret whatever they look like (audit payloads, evidence). */
const SECRET_KEY = /token|secret|password|passwd|credential|authorization|cookie|api[-_]?key|private[-_]?key|ciphertext|nonce/i;

const maskTokens = (text: string, mask: string): string =>
	TOKENS.reduce((out, pattern) => out.replace(pattern, (m: string, prefix: unknown) => `${typeof prefix === "string" ? prefix : ""}${mask}${m.endsWith("@") ? "@" : ""}`), text);

/** Replaces anything that looks like a credential, plus any exact values (8 characters or more) the caller knows are secret. */
export function redact(text: string, known: Iterable<string | null | undefined> = []): string {
	let out = text;
	for (const value of known) if (value && value.length >= 8) out = out.split(value).join("[redacted]");
	return maskTokens(out, "[redacted]");
}

/** A JSON value with secret-named fields replaced and every string passed through `redact`. */
export function redactValue(value: unknown, depth = 0): unknown {
	if (depth > 6) return "[…]";
	if (typeof value === "string") return redact(value).slice(0, 2000);
	if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactValue(v, depth + 1));
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).slice(0, 50).map(([k, v]) => [k, SECRET_KEY.test(k) ? "[redacted]" : redactValue(v, depth + 1)]));
	return value;
}

/** Support text (logs a person copies out): shorter key and token prefixes and `Bearer …` too, whatever was redacted already. */
const SUPPORT_SECRET = /\b(?:yr[a-z]_|yard_|ghs_|ghp_|gho_|sk-ant-|sk-)[A-Za-z0-9_\-.]{8,}|Bearer\s+[A-Za-z0-9_\-.]{8,}/g;
export const redactSecrets = (text: string): string => maskTokens(text.replace(SUPPORT_SECRET, "[redacted]"), "[redacted]");

// Incident evidence: values under credential-looking keys, bearer tokens, `api_key=…`, cookies and sealed envelopes.
// On top of the patterns, every secret value of the workspace's monitor environments is masked wherever it appears,
// as written and URL-encoded, because a step error or URL can carry one under any name. The API applies the patterns;
// the known values only a runner that holds the org vault can open, so it masks those (`vault.redact`, decision 22).

const MASK = "[REDACTED]";
const SECRET_TEXT = /(bearer\s+)[\w.+/=:-]+|(basic\s+)[\w+/=]{8,}|(api[-_]?key\s*[:=]\s*)[^\s,;&]+|(token\s*[:=]\s*)[^\s,;&]+|(password\s*[:=]\s*)[^\s,;&]+|(cookie\s*[:=]\s*)[^\r\n]+|enc:v\d+:[\w:+/=.-]+|yv1\.[\w.-]+/gi;

/** Values shorter than this are not masked: they would blank out ordinary words. */
export const MIN_SECRET_LENGTH = 4;

function maskKnown(text: string, secrets: string[]): string {
	let out = text;
	for (const secret of secrets) {
		for (const form of new Set([secret, encodeURIComponent(secret)])) {
			if (form.length >= MIN_SECRET_LENGTH && out.includes(form)) out = out.split(form).join(MASK);
		}
	}
	return out;
}

function maskText(text: string, secrets: string[]): string {
	const masked = maskKnown(text, secrets).replace(SECRET_TEXT, (_match, ...groups: unknown[]) => {
		const prefix = groups.slice(0, 6).find((g) => typeof g === "string") as string | undefined;
		return `${prefix ?? ""}${MASK}`;
	});
	return maskTokens(masked, MASK);
}

/** Secrets longest first, so a secret that contains another is masked whole. */
const ordered = (secrets: string[]) => [...new Set(secrets.filter((s) => s.length >= MIN_SECRET_LENGTH))].sort((a, b) => b.length - a.length);

export function redactEvidence(value: unknown, secrets: string[] = []): unknown {
	const known = ordered(secrets);
	const walk = (v: unknown): unknown => {
		if (typeof v === "string") return maskText(v, known);
		if (Array.isArray(v)) return v.map(walk);
		if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, inner]) => [maskText(k, known), SECRET_KEY.test(k) && inner !== null && typeof inner !== "object" ? MASK : walk(inner)]));
		return v;
	};
	return walk(value);
}

/** Masks a single string (titles, prompt text) the same way. */
export function redactText(text: string, secrets: string[] = []): string {
	return maskText(text, ordered(secrets));
}
