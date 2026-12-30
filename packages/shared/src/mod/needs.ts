/**
 * A mod's `needs`, read (plan 04): the secrets it asks for and for whom, the hosts it may call, the sign-ins it
 * reuses, the command-line tools its scripts run, the mods it builds on and the actions of others it calls. Pure, for
 * the API, the runner, the web and the CLI.
 */
import type { ModManifest, ModSecretScope } from "../contract/mod.ts";
import { compareVersions } from "../version.ts";

export type ModNeed =
	| { type: "secret"; name: string; scope: ModSecretScope; raw: string }
	/** `setup`: the host is the one an admin typed in the mod's setup (`network: setup server.url`): `host` is then "". */
	| { type: "network"; host: string; raw: string; setup?: { key: string; input: string } }
	| { type: "oauth"; provider: string; raw: string }
	| { type: "cli"; name: string; raw: string }
	| { type: "mod"; id: string; range: string | null; raw: string }
	| { type: "action"; action: string; raw: string }
	| { type: "read"; kind: string; raw: string }
	| { type: "agent"; name: string; raw: string }
	| { type: "unknown"; raw: string; message: string };

const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
/** A host, or `*.` and a domain for any of its subdomains; a port is allowed. */
const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{1,5})?$|^localhost(:\d{1,5})?$/;
/** A command's name as it is on PATH: `stripe`, `gh`, `aws`, `gcloud`. No path, no flags. */
const CLI_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
/** A setup field's key or one of its inputs' names. */
const SETUP_NAME = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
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
				if (words[0] === "setup") {
					const [key, input, extra] = (words[1] ?? "").split(".");
					if (words.length !== 2 || extra !== undefined || !key || !input || !SETUP_NAME.test(key) || !SETUP_NAME.test(input)) return { type: "unknown", raw, message: "the address a setup field holds: `network: setup server.url`" };
					return { type: "network", host: "", setup: { key, input }, raw };
				}
				const host = words[0]!.toLowerCase();
				if (words.length > 1 || !HOST.test(host)) return { type: "unknown", raw, message: "a host: `network: api.example.com` or `network: *.atlassian.net`" };
				return { type: "network", host, raw };
			}
			case "oauth":
				if (words.length > 1 || !/^[a-z][a-z0-9-]{1,39}$/.test(words[0]!)) return { type: "unknown", raw, message: "a provider: `oauth: atlassian`" };
				return { type: "oauth", provider: words[0]!, raw };
			case "cli":
				if (words.length > 1 || !CLI_NAME.test(words[0]!) || /^\.+$/.test(words[0]!)) return { type: "unknown", raw, message: "a command's name: `cli: stripe`" };
				return { type: "cli", name: words[0]!, raw };
			case "read":
				if (words.length > 1 || !/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/.test(words[0]!)) return { type: "unknown", raw, message: "a kind: `read: task`, `read: project`, `read: agent`" };
				return { type: "read", kind: words[0]!, raw };
			case "agent":
				if (words.length > 1 || !/^[a-z][a-z0-9-]{0,39}$/.test(words[0]!)) return { type: "unknown", raw, message: "an agent the mod adds: `agent: local`" };
				return { type: "agent", name: words[0]!, raw };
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
	return { type: "unknown", raw, message: "not a need: secret:, network:, oauth:, cli:, mod:, read:, agent:, or an action" };
}

/** The kinds a mod may read besides its own (`read: task`). */
export const readKinds = (needs: readonly string[]) => parseNeeds(needs).flatMap((n) => (n.type === "read" ? [n.kind] : []));
/** The agents a mod adds that it asked for (`agent: local`): only these are offered. */
export const agentNeeds = (needs: readonly string[]) => parseNeeds(needs).flatMap((n) => (n.type === "agent" ? [n.name] : []));

/** Whether a mod may read entities of a kind: its own (`notes.board`), or one it lists as `read: <kind>`. */
export function mayRead(mod: string, needs: readonly string[], kind: string): boolean {
	return kind.startsWith(`${mod}.`) || readKinds(needs).includes(kind);
}

/** Yard's own actions on tasks and projects, in words, for setup and Asks for new access. */
const CORE_ACTION_WORDS: Record<string, string> = {
	"core.task.create": "Adds tasks",
	"core.task.set": "Changes tasks: status, assignee, agent, title, text, description doc, repositories",
	"core.task.start": "Starts projects from tasks",
	"core.task.attach": "Attaches context to tasks (only what the person may open)",
	"core.task.detach": "Removes context from tasks",
	"core.project.create": "Starts projects",
	"core.project.approve": "Approves plans (presses Work)",
	"core.project.reply": "Writes in projects' chats",
	"core.item.upsert": "Adds and updates items kept in step with an outside service",
};
const KIND_WORDS: Record<string, string> = { task: "tasks", project: "projects and where they stand", agent: "the workspace's agents and rules" };

export const parseNeeds = (needs: readonly string[]): ModNeed[] => needs.map(parseNeed);

export const secretNeeds = (needs: readonly string[]) => parseNeeds(needs).filter((n): n is Extract<ModNeed, { type: "secret" }> => n.type === "secret");
export const networkHosts = (needs: readonly string[]) => parseNeeds(needs).flatMap((n) => (n.type === "network" && !n.setup ? [n.host] : []));
/** The setup fields whose address a mod may call (`network: setup server.url`): the API adds their hosts as they are set. */
export const setupNetworkNeeds = (needs: readonly string[]) => parseNeeds(needs).flatMap((n) => (n.type === "network" && n.setup ? [n.setup] : []));

/** The host (and port) of an address typed at setup, as `network:` lists hosts: `localhost:11434`. Null when it is no address. */
export function setupHost(address: string): string | null {
	const text = address.trim();
	if (!text) return null;
	try {
		const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
		return host ? (url.port ? `${host}:${url.port}` : host) : null;
	} catch {
		return null;
	}
}
/** The command-line tools a mod's scripts may run (`cli: stripe`): only these are on a script's PATH. */
export const cliNeeds = (needs: readonly string[]) => parseNeeds(needs).flatMap((n) => (n.type === "cli" ? [n.name] : []));

/** A need in a sentence, for setup and Add a mod: `Runs the stripe CLI`, `Calls api.stripe.com`. */
export function needLabel(raw: string): string {
	const need = parseNeed(raw);
	switch (need.type) {
		case "secret":
			return `Key ${need.name}${need.scope === "org" ? ", the org's" : need.scope === "person" ? ", each member's own" : ", each member's or the org's"}`;
		case "network":
			return need.setup ? `Calls the address set up in ${need.setup.key}` : `Calls ${need.host}`;
		case "oauth":
			return `Signs in to ${need.provider}`;
		case "cli":
			return `Runs the ${need.name} CLI`;
		case "mod":
			return `Builds on ${need.id}${need.range ? ` ${need.range}` : ""}`;
		case "action":
			return CORE_ACTION_WORDS[need.action] ?? `Uses ${need.action}`;
		case "read":
			return `Reads ${KIND_WORDS[need.kind] ?? need.kind}`;
		case "agent":
			return `Adds the agent ${need.name}`;
		default:
			return raw;
	}
}

/** What members give again after a change: a key of their own the mod did not ask for before, or a sign-in asking for more. */
export interface ReauthAsk {
	/** The secret (`STRIPE_KEY`) or the provider (`atlassian`). */
	name: string;
	kind: "secret" | "oauth";
	/** The new OAuth scopes (`write:jira-work`); empty for a new key or a new sign-in. */
	scopes: string[];
}

/**
 * What a change of a mod asks each member to authorise again: their own keys (person or member-optional) it did not
 * list before, their own sign-ins it did not have, and their sign-ins whose scopes grew. Org keys are set once by an
 * admin, so they are not here. Nothing for a new mod: its members set up for the first time.
 */
export function reauthAsks(before: Pick<ModManifest, "needs" | "oauth"> | null, after: Pick<ModManifest, "needs" | "oauth"> | null): ReauthAsk[] {
	if (!before || !after) return [];
	const out: ReauthAsk[] = [];
	const had = new Set(secretNeeds(before.needs).map((n) => n.name));
	for (const n of secretNeeds(after.needs)) if (n.scope !== "org" && !had.has(n.name)) out.push({ name: n.name, kind: "secret", scopes: [] });
	for (const [provider, def] of Object.entries(after.oauth ?? {})) {
		if ((def.scope ?? "person") !== "person") continue;
		const old = before.oauth?.[provider];
		if (!old || (old.scope ?? "person") !== "person") {
			out.push({ name: provider, kind: "oauth", scopes: [] });
			continue;
		}
		const grew = (def.scopes ?? []).filter((s) => !(old.scopes ?? []).includes(s));
		if (grew.length) out.push({ name: provider, kind: "oauth", scopes: grew });
	}
	return out;
}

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

/** Core actions a mod may call only when it lists them and an org admin allowed it: they act on tasks and projects. */
export const GUARDED_CORE_ACTIONS = ["core.task.", "core.project.", "core.item."] as const;

/**
 * Needs an org admin allows before a mod that is not Yard's own gets them (consent): reading Yard's kinds, adding an
 * agent, and the core actions on tasks and projects. Until then the mod runs as if it had not asked.
 */
export function isGuardedNeed(raw: string): boolean {
	const need = parseNeed(raw);
	if (need.type === "read" || need.type === "agent") return true;
	return need.type === "action" && GUARDED_CORE_ACTIONS.some((prefix) => need.action.startsWith(prefix));
}

/** The guarded needs of a manifest's list. */
export const guardedNeeds = (needs: readonly string[]): string[] => needs.filter(isGuardedNeed);

/** A mod's needs as it gets them: every unguarded one, and the guarded ones in `allowed` (the org admin's grant). */
export const grantedNeeds = (needs: readonly string[], allowed: readonly string[]): string[] => needs.filter((need) => !isGuardedNeed(need) || allowed.includes(need.trim()));
