/**
 * An agent account's own endpoint: which agents may have one, and which addresses are accepted. Plain functions with
 * no dependencies, so the web form checks exactly what the API checks (`CreateAgentAccountBody`).
 */

/** The agents whose API-key accounts may name their own endpoint and model. Cursor's CLI talks only to Cursor. */
export const BASE_URL_PROVIDERS: readonly string[] = ["claude", "codex", "qwen", "opencode"];

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * A host only reachable from inside a network: loopback, a private or CGNAT (Tailscale) IPv4 range, a unique-local
 * or loopback IPv6 address, `localhost`, a single-label name (`ollama`) or a `.local`/`.internal`/`.lan`/`.home.arpa`
 * name. Link-local addresses (`169.254.…`, the cloud metadata service) are not.
 */
export function isPrivateHost(hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
	const v4 = IPV4.exec(host);
	if (v4) {
		const [a, b] = [Number(v4[1]), Number(v4[2])];
		return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
	}
	if (host.includes(":")) return host === "::1" || /^f[cd][0-9a-f]{2}:/.test(host);
	if (host === "localhost" || host.endsWith(".localhost") || !host.includes(".")) return true;
	return /\.(local|internal|lan|home\.arpa)$/.test(host);
}

/** Why a base URL cannot be used, or null. `https:` anywhere; `http:` only for a private or loopback host. */
export function baseUrlProblem(value: string): string | null {
	const text = value.trim();
	if (!text) return null;
	if (text.length > 500) return "That address is too long.";
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return "Enter a full address, such as https://api.deepseek.com/v1.";
	}
	if (url.username || url.password) return "Leave the key out of the address; it goes in the key field.";
	if (url.protocol === "https:") return null;
	if (url.protocol === "http:") return isPrivateHost(url.hostname) ? null : "Use https:, or http: only for a server on your own network.";
	return "The address must start with https://.";
}
