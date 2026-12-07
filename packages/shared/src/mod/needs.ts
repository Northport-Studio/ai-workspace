/**
 * A mod's `needs`, read (plan 04): the secrets it asks for and for whom, the hosts it may call, the sign-ins it
 * reuses, the mods it builds on and the actions of others it calls. Pure, for the API, the runner, the web and the CLI.
 */
import type { ModSecretScope } from "../contract/mod.ts";
import { compareVersions } from "../version.ts";

export type ModNeed =
	| { type: "secret"; name: string; scope: ModSecretScope; raw: string }
	| { type: "network"; host: string; raw: string }
	| { type: "oauth"; provider: string; raw: string }
	| { type: "mod"; id: string; range: string | null; raw: string }
	| { type: "action"; action: string; raw: string }
	| { type: "unknown"; raw: string; message: string };

const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
/** A host, or `*.` and a domain for any of its subdomains; a port is allowed. */
const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{1,5})?$|^localhost(:\d{1,5})?$/;
const RANGE = /^(\*|[~^]?\d+(\.\d+){0,2}|(>=|>|<=|<|=)\s*\d+(\.\d+){0,2})$/;

export function parseNeed(raw: string): ModNeed {
	const text = raw.trim();
	const colon = text.match(/^([a-z]+)\s*:\s*(.+)$/);
	if (colon) {
		const [, key, rest] = colon as unknown as [string, string, string];
		const words = rest.trim().split(/\s+/);
		switch (key) {
			case "secret":
			case "secrets": {
				const [name, scope = "org", extra] = words;
				if (!name || !SECRET_NAME.test(name)) return { type: "unknown", raw, message: "a secret is NAME in capitals: `secret: JIRA_TOKEN person`" };
				if (extra || !["org", "person", "member-optional"].includes(scope)) return { type: "unknown", raw, message: "a secret is for the org, each person, or member-optional" };
				return { type: "secret", name, scope: scope as ModSecretScope, raw };
			}
			case "network": {
				const host = words[0]!.toLowerCase();
				if (words.length > 1 || !HOST.test(host)) return { type: "unknown", raw, message: "a host: `network: api.example.com` or `network: *.atlassian.net`" };
				return { type: "network", host, raw };
			}
			case "oauth":
				if (words.length > 1 || !/^[a-z][a-z0-9-]{1,39}$/.test(words[0]!)) return { type: "unknown", raw, message: "a provider: `oauth: atlassian`" };
				return { type: "oauth", provider: words[0]!, raw };
			case "mod": {
				const [id, ...range] = words;
				const r = range.join(" ") || null;
				if (!id || !/^[a-z][a-z0-9-]{1,39}$/.test(id) || (r && !RANGE.test(r))) return { type: "unknown", raw, message: "a mod and a version: `mod: insights >=2`" };
				return { type: "mod", id, range: r, raw };
			}
			default:
				return { type: "unknown", raw, message: `"${key}:" is not a kind of need` };
		}
	}
	if (/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-.]*$/.test(text)) return { type: "action", action: text, raw };
	return { type: "unknown", raw, message: "not a need: secret:, network:, oauth:, mod:, or an action" };
}

export const parseNeeds = (needs: readonly string[]): ModNeed[] => needs.map(parseNeed);

export const secretNeeds = (needs: readonly string[]) => parseNeeds(needs).filter((n): n is Extract<ModNeed, { type: "secret" }> => n.type === "secret");
export const networkHosts = (needs: readonly string[]) => parseNeeds(needs).flatMap((n) => (n.type === "network" ? [n.host] : []));
/** Whether the mod lists an action under needs. The old `secrets: NAME` forms are not actions. */
export const needsAction = (needs: readonly string[], action: string) => parseNeeds(needs).some((n) => n.type === "action" && n.action === action);

/**
 * Whether a URL goes to a host the mod lists. `*.example.com` is any subdomain of it, not itself. Only http(s), and
 * no user name or password in the URL. A port must be listed to be used, except 443 and 80.
 */
export function hostAllowed(url: string, hosts: readonly string[]): boolean {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return false;
	}
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
	if (parsed.username || parsed.password) return false;
	const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
	const port = parsed.port;
	return hosts.some((raw) => {
		const [pattern, listedPort] = raw.toLowerCase().split(":") as [string, string | undefined];
		if ((listedPort ?? "") !== port) return false;
		if (pattern.startsWith("*.")) return host.endsWith(pattern.slice(1)) && host.length > pattern.length - 1;
		return host === pattern;
	});
}

/** The host of a URL for messages, or the URL cut short. */
export const hostOf = (url: string): string => {
	try {
		return new URL(url).host;
	} catch {
		return url.slice(0, 80);
	}
};

/** Whether a version meets a range: `>=2`, `^1.2`, `~1.2.3`, `1.2.3`, `*`. A missing part is 0. */
export function satisfies(version: string, range: string | null): boolean {
	if (!range || range === "*") return true;
	const full = (v: string) => {
		const parts = v.split(".").map((p) => Number(p) || 0);
		while (parts.length < 3) parts.push(0);
		return parts.slice(0, 3).join(".");
	};
	const m = range.replace(/\s+/g, "").match(/^(>=|>|<=|<|=|\^|~)?(\d+(?:\.\d+){0,2})$/);
	if (!m) return false;
	const op = m[1] ?? "=";
	const want = full(m[2]!);
	const cmp = compareVersions(full(version), want);
	const [maj, min] = want.split(".").map(Number) as [number, number];
	const [vmaj, vmin] = full(version).split(".").map(Number) as [number, number];
	switch (op) {
		case ">=":
			return cmp >= 0;
		case ">":
			return cmp > 0;
		case "<=":
			return cmp <= 0;
		case "<":
			return cmp < 0;
		case "^":
			return cmp >= 0 && vmaj === maj;
		case "~":
			return cmp >= 0 && vmaj === maj && vmin === min;
		default: {
			// `2` is any 2.x.y, `2.1` any 2.1.y, `2.1.3` only itself.
			const have = full(version).split(".").map(Number);
			return m[2]!
				.split(".")
				.map(Number)
				.every((part, i) => have[i] === part);
		}
	}
}

/** `mod: …` needs that the installed mods do not meet. */
export function missingMods(needs: readonly string[], installed: ReadonlyMap<string, string>): string[] {
	return parseNeeds(needs).flatMap((n) => (n.type === "mod" && !(installed.has(n.id) && satisfies(installed.get(n.id)!, n.range)) ? [n.raw] : []));
}

/**
 * How a secret travels through a step: `{{ secrets.NAME }}` binds to this token, and the computer puts the value in
 * its place just before the call. The value never passes through the API, a file or a log.
 */
export const secretToken = (name: string) => `⟦yard-secret:${name}⟧`;
export const SECRET_TOKEN = /⟦yard-secret:([A-Z][A-Z0-9_]{0,63})⟧/g;

/** The secret names a text (a URL, a header, a body) uses. */
export function secretsIn(text: string): string[] {
	return [...new Set([...text.matchAll(SECRET_TOKEN)].map((m) => m[1]!))];
}

/** Puts values in place of the tokens; a token with no value stays out (empty). */
export const fillSecrets = (text: string, values: Readonly<Record<string, string>>): string => text.replace(SECRET_TOKEN, (_, name: string) => values[name] ?? "");

/** Masks every value in a text the computer sends back (a response that echoes a key). */
export function maskSecrets(text: string, values: Readonly<Record<string, string>>): string {
	let out = text;
	for (const value of Object.values(values)) if (value.length >= 4) out = out.split(value).join("••••");
	return out;
}
