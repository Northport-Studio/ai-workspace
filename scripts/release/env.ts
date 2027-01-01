/**
 * `bun run release:env` (to become `bun run release env`): the files generated from the env schemas and the API.
 *
 *   bun run scripts/release/env.ts           write them
 *   bun run scripts/release/env.ts --check   fail when one differs from what would be written, or compose.yml is off
 *
 * - `.env.example`: development, from the API's schema (apps/api/src/env.ts) and the runner's (apps/runner/src/env.ts).
 * - `deploy/.env.example`: the team install, every variable compose.yml reads, described by those schemas.
 * - `deploy/runner-compose.yml`: `runnerCompose()` for the official API, the file Coolify and Portainer point at.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EnvSchema } from "../../apps/api/src/env.ts";
import { INSTANCE_SETTINGS } from "../../apps/api/src/lib/instance-settings.ts";
import { REPO_COMPOSE_API, runnerCompose } from "../../apps/api/src/lib/install-scripts.ts";
import { RunnerEnvSchema } from "../../apps/runner/src/env.ts";

const ROOT = join(import.meta.dir, "../..");

interface Meta {
	description: string;
	example?: string;
	set?: boolean;
	internal?: boolean;
}

/** Variables no app schema holds: the web build's, and the ones only compose.yml reads. */
const EXTRA: Record<string, Meta> = {
	VITE_PUBLIC_API_URL: { description: "The API the web app calls, baked into the static build (the web image sets it at run time from PUBLIC_API_URL).", example: "http://localhost:8787", set: true },
	COMPOSE_PROFILES: { description: "What compose.yml runs: the server profile is the API, Postgres and the web app." },
	COMPOSE_FILE: { description: "deploy/compose.ports.yml publishes the API and the web app on the host, for a TLS proxy of your own on the same machine. Leave it out on Coolify: its proxy reaches the containers without host ports." },
	POSTGRES_PASSWORD: { description: "The database password. Generated passwords may hold any character: it never goes into a URL." },
	PUBLIC_API_WS_URL: { description: "The API's WebSocket origin (wss://…), for the web app's content security policy." },
	YARD_API_PORT: { description: "Where deploy/compose.ports.yml publishes the API on the host, for a TLS proxy on the same host." },
	YARD_WEB_PORT: { description: "Where deploy/compose.ports.yml publishes the web app on the host, for a TLS proxy on the same host." },
};

/** deploy/.env.example: written uncommented, with these values to replace. */
const DEPLOY_VALUES: Record<string, string> = {
	COMPOSE_PROFILES: "server",
	COMPOSE_FILE: "compose.yml:deploy/compose.ports.yml",
	POSTGRES_PASSWORD: "",
	MASTER_KEY: "",
	PUBLIC_WEB_URL: "https://app.example.com",
	PUBLIC_API_URL: "https://api.example.com",
	PUBLIC_API_WS_URL: "wss://api.example.com",
	COOKIE_DOMAIN: ".example.com",
};

/** A field of either schema, as far as this file reads it (the root package does not depend on zod). */
type Field = { meta(): unknown; safeParse(value: undefined): { success: boolean; data?: unknown } };
type Shape = Record<string, Field>;

function metaOf(shape: Shape, name: string): Meta | undefined {
	const field = shape[name];
	return field ? (field.meta() as Meta | undefined) : undefined;
}

/** What a variable defaults to, as the text one would write: the schema's default run through its own parse. */
function defaultText(field: Field | undefined): string {
	if (!field) return "";
	const parsed = field.safeParse(undefined);
	if (!parsed.success || parsed.data === undefined) return "";
	return Array.isArray(parsed.data) ? parsed.data.join(",") : String(parsed.data);
}

const wrap = (text: string, width = 116): string[] => {
	const lines: string[] = [];
	let line = "";
	for (const word of text.split(" ")) {
		if (line && line.length + word.length + 1 > width) {
			lines.push(line);
			line = word;
		} else line = line ? `${line} ${word}` : word;
	}
	if (line) lines.push(line);
	return lines.map((l) => `# ${l}`);
};

/** Variables an admin also sets on /admin/system › Instance settings: the variable, when set, wins. */
const PANEL = new Set<string>(INSTANCE_SETTINGS.map((s) => s.key));

function entry(name: string, meta: Meta, value: string, uncommented: boolean): string {
	const description = PANEL.has(name) ? `${meta.description} Also an instance setting (/admin/system): set here, this wins over the panel.` : meta.description;
	return [...wrap(description), `${uncommented ? "" : "# "}${name}=${value}`].join("\n");
}

/**
 * How `.env.example` sorts the API's variables: a local instance needs none; a server needs `REQUIRED`; a public
 * server also `PUBLIC_HOSTING` (its addresses, and an email provider so sign-in codes reach people). The rest are
 * optional overrides.
 */
const REQUIRED = ["NODE_ENV", "DATABASE_URL", "MASTER_KEY_PATH", "MASTER_KEY"];
const PUBLIC_HOSTING = ["PUBLIC_API_URL", "PUBLIC_WEB_URL", "WEB_ORIGINS", "COOKIE_DOMAIN", "TRUST_PROXY", "TRUST_PROXY_HOPS", "EMAIL_TRANSPORT", "EMAIL_FROM", "SMTP_URL", "RESEND_API_KEY", "POSTMARK_SERVER_TOKEN", "POSTMARK_MESSAGE_STREAM"];

const HEADER = (sources: string) => `# Generated by \`bun run release:env\` from ${sources}: change the schema there, not this file.`;

function section(title: string): string {
	return `# ---- ${title} ${"-".repeat(Math.max(4, 114 - title.length))}`;
}

function schemaSection(title: string, shape: Shape, names: string[] = Object.keys(shape)): string {
	const entries = names.flatMap((name) => {
		const meta = metaOf(shape, name);
		if (!meta || meta.internal) return [];
		return [entry(name, meta, meta.example ?? defaultText(shape[name]), !!meta.set)];
	});
	return [section(title), ...entries].join("\n\n");
}

/** `.env.example` at the root: every variable of the API, the web build and the runner, for development. */
export function devEnvExample(): string {
	const web = [section("Web (apps/web)"), entry("VITE_PUBLIC_API_URL", EXTRA.VITE_PUBLIC_API_URL!, EXTRA.VITE_PUBLIC_API_URL!.example!, true)].join("\n\n");
	const api = EnvSchema.shape as unknown as Shape;
	const rest = Object.keys(api).filter((name) => !REQUIRED.includes(name) && !PUBLIC_HOSTING.includes(name));
	const intro = [
		"# A local instance (`bun run dev`, Yard for desktop) needs none of these: every one has a working default.",
		"# A server needs Required. A server people reach from the internet also needs Public hosting: its addresses and an",
		"# email provider (EMAIL_TRANSPORT), so sign-in codes reach people. Everything else is an optional override; several",
		"# are instance settings an admin changes on /admin/system, and storage buckets are set on /admin/storage.",
	].join("\n");
	return `${[
		HEADER("apps/api/src/env.ts and apps/runner/src/env.ts"),
		intro,
		schemaSection("Required (API, apps/api)", api, REQUIRED),
		schemaSection("Public hosting (API, apps/api)", api, PUBLIC_HOSTING),
		schemaSection("Optional overrides (API, apps/api)", api, rest),
		web,
		schemaSection("Optional overrides (runner, apps/runner)", RunnerEnvSchema.shape),
	].join("\n\n")}\n`;
}

export interface ComposeVariable {
	name: string;
	/** `${NAME:?…}`: compose refuses to start without it. */
	required: boolean;
	/** `${NAME:-value}`. */
	fallback: string | null;
	/** The first service that reads it. */
	service: string;
}

type Compose = { services: Record<string, { profiles?: string[] } & Record<string, unknown>> };

/** Every `${NAME…}` a compose file reads, per service in file order; `$$` is a literal dollar, not a variable. */
export function composeVariables(compose: Compose): ComposeVariable[] {
	const found = new Map<string, ComposeVariable>();
	const visit = (value: unknown, service: string) => {
		if (typeof value === "string") {
			for (const m of value.replaceAll("$$", "").matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-?])([^}]*))?\}/g)) {
				const name = m[1]!;
				const required = m[2]?.endsWith("?") ?? false;
				const fallback = m[2]?.endsWith("-") ? m[3]! : null;
				const seen = found.get(name);
				if (seen) {
					seen.required ||= required;
					seen.fallback ??= fallback;
				} else found.set(name, { name, required, fallback, service });
			}
		} else if (Array.isArray(value)) for (const v of value) visit(v, service);
		else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) visit(k, service), visit(v, service);
	};
	for (const [service, def] of Object.entries(compose.services)) visit(def, service);
	return [...found.values()];
}

/** The profiles compose.yml must have: each service in exactly one, and each profile with a service. */
export const PROFILES = ["server", "runner", "dev"] as const;

export function checkCompose(compose: Compose): string[] {
	const problems: string[] = [];
	for (const [name, def] of Object.entries(compose.services ?? {})) {
		const profiles = def.profiles ?? [];
		if (profiles.length !== 1 || !PROFILES.includes(profiles[0] as (typeof PROFILES)[number])) problems.push(`compose.yml: service ${name} must be in exactly one of the profiles ${PROFILES.join(", ")} (has ${profiles.join(", ") || "none"})`);
	}
	for (const profile of PROFILES) {
		if (!Object.values(compose.services ?? {}).some((s) => s.profiles?.includes(profile))) problems.push(`compose.yml: the profile ${profile} has no service`);
	}
	return problems;
}

/** `deploy/.env.example`: every variable compose.yml reads (the server and runner profiles), described by the schemas. */
export function deployEnvExample(compose: Compose): string {
	const describe = (name: string): Meta => {
		const meta = EXTRA[name] ?? metaOf(EnvSchema.shape, name) ?? metaOf(RunnerEnvSchema.shape, name);
		if (!meta) throw new Error(`compose.yml reads ${name}, which neither apps/api/src/env.ts, apps/runner/src/env.ts nor scripts/release/env.ts describes`);
		return meta;
	};
	const deployed: Compose = { services: Object.fromEntries(Object.entries(compose.services).filter(([, s]) => !s.profiles?.includes("dev"))) };
	const bySection = new Map<string, string[]>([["compose", ["COMPOSE_PROFILES", "COMPOSE_FILE"].map((name) => entry(name, describe(name), DEPLOY_VALUES[name]!, true))]]);
	for (const v of composeVariables(deployed)) {
		const profile = compose.services[v.service]?.profiles?.[0] ?? "";
		const title = `${v.service} (${profile} profile)`;
		const value = DEPLOY_VALUES[v.name] ?? v.fallback ?? "";
		const list = bySection.get(title) ?? [];
		list.push(entry(v.name, describe(v.name), value, v.required || v.name in DEPLOY_VALUES));
		bySection.set(title, list);
	}
	const head = [HEADER("compose.yml, apps/api/src/env.ts and apps/runner/src/env.ts"), "# Copy to deploy/.env and fill in: docker compose --env-file deploy/.env up -d --build (docs/deploy.md)."].join("\n");
	const sections = [...bySection].map(([title, entries]) => (title === "compose" ? entries.join("\n\n") : [section(title), ...entries].join("\n\n")));
	return `${[head, ...sections].join("\n\n")}\n`;
}

/** compose.yml with an override file's keys added to its services, as `docker compose -f compose.yml -f <override>` reads them. */
export function withOverride(compose: Compose, override: Partial<Compose>): Compose {
	const services = { ...compose.services };
	for (const [name, def] of Object.entries(override.services ?? {})) {
		if (!services[name]) throw new Error(`the override names ${name}, which compose.yml has no service for`);
		services[name] = { ...services[name], ...def };
	}
	return { services };
}

/** Each generated file with what it should hold, and what is wrong with compose.yml. */
export function generatedFiles(root = ROOT): { files: Record<string, string>; problems: string[] } {
	const compose = Bun.YAML.parse(readFileSync(join(root, "compose.yml"), "utf8")) as Compose;
	// The host ports the env example's COMPOSE_FILE turns on are read too, so their variables are listed.
	const ports = Bun.YAML.parse(readFileSync(join(root, "deploy/compose.ports.yml"), "utf8")) as Partial<Compose>;
	return {
		files: {
			".env.example": devEnvExample(),
			"deploy/.env.example": deployEnvExample(withOverride(compose, ports)),
			"deploy/runner-compose.yml": runnerCompose(REPO_COMPOSE_API),
		},
		problems: checkCompose(compose),
	};
}

/** Writes the files, or with `check` reports the ones that differ. Returns the problems (none: all is well). */
export function releaseEnv({ check = false, root = ROOT }: { check?: boolean; root?: string } = {}): string[] {
	const { files, problems } = generatedFiles(root);
	for (const [path, content] of Object.entries(files)) {
		const full = join(root, path);
		const current = existsSync(full) ? readFileSync(full, "utf8") : null;
		if (current === content) continue;
		if (check) problems.push(`${path} is out of date: run bun run release:env`);
		else writeFileSync(full, content);
	}
	return problems;
}

if (import.meta.main) {
	const check = process.argv.includes("--check");
	const problems = releaseEnv({ check });
	for (const p of problems) console.error(`✗ ${p}`);
	if (problems.length) process.exit(1);
	console.log(check ? "✓ env examples, deploy/runner-compose.yml and compose.yml are up to date" : "✓ wrote .env.example, deploy/.env.example and deploy/runner-compose.yml");
}
