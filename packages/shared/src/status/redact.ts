/**
 * Masks secrets in incident evidence before it is stored or put in a prompt (ported from Internalize's redact.ts):
 * values under credential-looking keys, bearer tokens, `api_key=…`, cookies and sealed envelopes. On top of the
 * patterns, every secret value of the workspace's monitor environments is masked wherever it appears, as written
 * and URL-encoded, because a step error or URL can carry one under any name. The API applies the patterns; the known
 * values only a runner that holds the org vault can open, so it masks those (`vault.redact`, decision 22).
 */

const MASK = "[REDACTED]";
const SECRET_KEY = /(password|passwd|secret|token|authorization|cookie|api[-_]?key|private[-_]?key|credential)/i;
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
	return maskKnown(text, secrets).replace(SECRET_TEXT, (_match, ...groups: unknown[]) => {
		const prefix = groups.slice(0, 6).find((g) => typeof g === "string") as string | undefined;
		return `${prefix ?? ""}${MASK}`;
	});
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
