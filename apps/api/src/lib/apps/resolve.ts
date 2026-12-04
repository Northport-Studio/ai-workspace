/**
 * App configs in three layers (docs/hosting.md, Where settings live): an org
 * default per repository, the workspace's, and a project's. A lower layer
 * replaces an app of a higher one as a whole, so what runs is easy to read;
 * a `disabled` row hides an inherited app.
 */
import { hostSafeSegment, RequestError, withoutDomainTail } from "@yard/shared";
import type { AppConfigLayer } from "@yard/shared/contract";
import { AppSpec, DB_ENGINES, type DbCredentials, deviceLinkProblem, isSealedToken, parseAppRef } from "@yard/shared/protocol";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { appConfig, appEnv } from "../../db/schema/index.ts";

export type AppConfigRow = typeof appConfig.$inferSelect;
export type AppEnvRow = typeof appEnv.$inferSelect;

export const layerOf = (scope: AppConfigRow["scope"]): AppConfigLayer => (scope === "container" ? "project" : scope);
const RANK: Record<AppConfigRow["scope"], number> = { org: 0, workspace: 1, container: 2 };

export interface MergedApp {
	repoId: string;
	name: string;
	row: AppConfigRow;
	spec: AppSpec;
	/** The higher layer this app replaces, if any. */
	overrides: AppConfigLayer | null;
}

/** Every config row that applies to a project (or, without `containerId`, to a workspace). */
export async function layerRows(db: Db, where: { orgId: string; workspaceId: string; containerId: string | null; repoIds: string[] }): Promise<AppConfigRow[]> {
	if (where.repoIds.length === 0) return [];
	return db
		.select()
		.from(appConfig)
		.where(
			and(
				eq(appConfig.orgId, where.orgId),
				inArray(appConfig.repoId, where.repoIds),
				or(
					eq(appConfig.scope, "org"),
					and(eq(appConfig.scope, "workspace"), eq(appConfig.workspaceId, where.workspaceId)),
					where.containerId ? and(eq(appConfig.scope, "container"), eq(appConfig.containerId, where.containerId)) : undefined,
				),
			),
		);
}

/** Merges the layers: for each repository and name, the lowest layer wins; a disabled winner hides the app. */
export function mergeLayers(rows: AppConfigRow[]): { apps: MergedApp[]; hidden: { repoId: string; name: string; by: AppConfigLayer }[] } {
	const byKey = new Map<string, AppConfigRow[]>();
	for (const row of rows) {
		const key = `${row.repoId}\u0000${row.name}`;
		byKey.set(key, [...(byKey.get(key) ?? []), row]);
	}
	const apps: MergedApp[] = [];
	const hidden: { repoId: string; name: string; by: AppConfigLayer }[] = [];
	for (const list of byKey.values()) {
		list.sort((a, b) => RANK[b.scope] - RANK[a.scope]);
		const [winner, next] = list as [AppConfigRow, AppConfigRow | undefined];
		if (winner.disabled) {
			if (next) hidden.push({ repoId: winner.repoId, name: winner.name, by: layerOf(winner.scope) });
			continue;
		}
		// A stored spec that no longer parses (the schema grew) is shown with its defaults filled in.
		const spec = AppSpec.safeParse(winner.spec);
		if (!spec.success) continue;
		apps.push({ repoId: winner.repoId, name: winner.name, row: winner, spec: spec.data, overrides: next ? layerOf(next.scope) : null });
	}
	return { apps, hidden };
}

/** What an app's kind needs; the schema alone cannot say it. */
export function checkSpec(spec: AppSpec): void {
	const bad = (message: string) => {
		throw new RequestError(400, "invalid_app", message);
	};
	if (spec.kind === "database" && !spec.engine) bad("A database app names its engine: postgres, mysql or redis.");
	if (spec.kind === "service" && !spec.start) bad("A service app needs a start command.");
	if (spec.kind === "static" && !spec.publishDir) bad("A static app needs the directory to publish (publishDir).");
	if (spec.release?.trim() && (spec.kind === "static" || spec.kind === "database")) bad(`release runs before a service or dockerfile app starts; a ${spec.kind} app has no release step.`);
	if ((spec.kind === "service" || spec.kind === "static" || spec.kind === "dockerfile") && !spec.ports.some((p) => p.protocol !== "tcp") && !spec.disabled) bad("Give the app at least one http port.");
	const names = spec.ports.map((p) => p.name);
	if (new Set(names).size !== names.length) bad("Each port needs its own name.");
}

/**
 * The apps one app depends on, among `apps`: its `dependsOn` (`<name>` in its own repository, `<repo>/<name>` in
 * another, found through `repoIdOf`) and the databases it binds. A reference to an app that is not there is left out.
 */
export function dependenciesOf<T extends { repoId: string; name: string; spec: AppSpec }>(app: T, apps: T[], repoIdOf: (slug: string) => string | undefined = () => undefined): T[] {
	const out: T[] = [];
	for (const ref of [...app.spec.dependsOn, ...app.spec.databases.map((d) => d.app)]) {
		const { repo, name } = parseAppRef(ref);
		const repoId = repo === null ? app.repoId : repoIdOf(repo);
		const found = repoId ? apps.find((a) => a.repoId === repoId && a.name === name) : undefined;
		if (found && found !== app && !out.includes(found)) out.push(found);
	}
	return out;
}

/** Orders apps so that each comes after the apps it depends on (and the databases it binds); a cycle keeps the given order. */
export function startOrder<T extends { repoId: string; name: string; spec: AppSpec }>(apps: T[], repoIdOf: (slug: string) => string | undefined = () => undefined): T[] {
	const key = (a: { repoId: string; name: string }) => `${a.repoId}\u0000${a.name}`;
	const out: T[] = [];
	const state = new Map<string, "visiting" | "done">();
	const visit = (app: T) => {
		const k = key(app);
		if (state.get(k)) return;
		state.set(k, "visiting");
		for (const found of dependenciesOf(app, apps, repoIdOf)) if (state.get(key(found)) !== "visiting") visit(found);
		state.set(k, "done");
		out.push(app);
	};
	for (const app of apps) visit(app);
	return out;
}

/** The paths a project's branch must have for an app to run there. */
export function requiredPaths(spec: AppSpec): string[] {
	if (spec.kind === "database") return [];
	const dir = spec.workdir?.replace(/\/+$/, "") || "";
	const join = (p: string) => (dir ? `${dir}/${p}` : p);
	const paths = dir ? [dir] : [];
	if (spec.kind === "dockerfile") paths.push(join(spec.file ?? "Dockerfile"));
	return paths;
}

/** The name an app goes by on its project's network. */
export const networkAlias = (repo: string, app: string) => `${app}-${repo}`.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 63);

/**
 * `<app>[-<port>]-<project>-<repo>` for a project's preview, `<app>[-<port>]-<workspace>` for an app of the workspace
 * itself (give its slug as `project` and no `repo`): one per public port, kept to a DNS label.
 */
export function hostLabel(app: string, port: string | null, project: string, repo: string | null): string {
	const pieces = [app, port, project, repo].filter((p): p is string => !!p);
	// A name shaped like a domain never becomes `useyard-app`, dotted or already dashed: browsers flag it as a lookalike.
	const safe = pieces.map((part, i) => {
		const cleaned = part.includes(".") ? (hostSafeSegment(part) ?? "") : part;
		return i === pieces.length - 1 ? withoutDomainTail(cleaned.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "")) : cleaned;
	});
	return cut(safe.filter(Boolean).join("-"));
}

/** What `hostLabel` made before names were kept from looking like domains: the address an app already running has. */
export function hostLabelLegacy(app: string, port: string | null, project: string, repo: string | null): string {
	return cut([app, port, project, repo].filter(Boolean).join("-"));
}

function cut(joined: string): string {
	const label = joined
		.toLowerCase()
		.replace(/[^a-z0-9-]/g, "-")
		.replace(/-+/g, "-");
	return label.length <= 63 ? label : `${label.slice(0, 54)}-${Bun.hash(label).toString(36).slice(0, 8)}`.replace(/-+/g, "-");
}

export interface PlannedHost {
	port: string;
	portNumber: number;
	host: string;
	url: string;
	visibility: HostVisibility;
	/** Under the runner's own verified domain, or a free name on the public edge. */
	kind: "domain" | "edge";
}

/** Who may open a host: `link` is `public` at an address of random characters. */
export type HostVisibility = "team" | "public" | "link";

/** The public http/ws ports of an app: the ones that get URLs. */
export const publicPorts = (spec: AppSpec) => (spec.kind === "database" ? [] : spec.ports.filter((p) => p.public && p.protocol !== "tcp"));

/** Who may open a port: what the port says, else what the app says, else (an app that says `team`) the default given. */
export const portVisibility = (spec: AppSpec, port: { visibility?: HostVisibility }, defaultVisibility: "team" | "public" = "team"): HostVisibility =>
	port.visibility ?? (spec.visibility === "team" ? defaultVisibility : spec.visibility);

/** What a runner is told: a `link` host is public to its proxy and the edge, its address is what keeps it to itself. */
export const runnerVisibility = (v: HostVisibility): "team" | "public" => (v === "team" ? "team" : "public");

/**
 * The hosted URLs of an app: per public http/ws port, one under the runner's verified domain (a single public port has
 * no port name in its host) and one on the public edge (`<label>.<edge domain>`) when the port has a label. Own-domain
 * hosts come first: `PUBLIC_URL` is the first.
 *
 * A project's preview is `<app>[-<port>]-<project>-<repo>.<domain>`. An app of the workspace itself (`project` null)
 * is `<app>[-<port>]-<workspace>.<domain>`; `repo` is given only when two repositories of the workspace have an app
 * of that name, and then goes between the two.
 *
 * `defaultVisibility` is the workspace's choice for previews: it opens a port to anyone with the link where neither
 * the port nor the app says who may open it (an app is `team` unless it says `public`).
 */
export function plannedHosts(
	spec: AppSpec,
	names: {
		app: string;
		project: string | null;
		repo: string | null;
		workspace?: string;
		/** An environment's slug: `<app>-<environment>-<workspace>` (the repository before it for twins). */
		environment?: string | null;
		domain: string | null;
		https: boolean;
		edge?: { domain: string; https: boolean; label: (port: string) => string | null } | null;
		/** A `link` port's stored label (`<app>-<random>`), used under the domain too; without one the port has no URL yet. */
		label?: (port: string) => string | null;
		defaultVisibility?: "team" | "public";
		/** The labels as they were before names were kept from looking like domains (an app that already runs under one). */
		legacy?: boolean;
	},
): PlannedHost[] {
	const ports = publicPorts(spec);
	const out: PlannedHost[] = [];
	const visibilityOf = (p: (typeof ports)[number]) => portVisibility(spec, p, names.defaultVisibility ?? "team");
	const label = names.legacy ? hostLabelLegacy : hostLabel;
	const labelOf = (port: string | null) =>
		names.project !== null
			? label(names.app, port, names.project, names.repo)
			: names.environment
				? label(names.app, port, [names.repo, names.environment].filter(Boolean).join("-"), names.workspace ?? "workspace")
				: label(names.app, port, [names.repo, names.workspace ?? "workspace"].filter(Boolean).join("-"), null);
	if (names.domain) {
		for (const p of ports) {
			const random = visibilityOf(p) === "link" ? (names.label?.(p.name) ?? null) : null;
			if (visibilityOf(p) === "link" && !random) continue;
			const host = `${random ?? labelOf(ports.length > 1 ? p.name : null)}.${names.domain}`;
			out.push({ port: p.name, portNumber: p.port, host, url: `${names.https ? "https" : "http"}://${host}`, visibility: visibilityOf(p), kind: "domain" });
		}
	}
	const edge = names.edge;
	if (edge) {
		for (const p of ports) {
			const label = edge.label(p.name);
			if (!label) continue;
			const host = `${label}.${edge.domain}`;
			out.push({ port: p.name, portNumber: p.port, host, url: `${edge.https ? "https" : "http"}://${host}`, visibility: visibilityOf(p), kind: "edge" });
		}
	}
	return out;
}

export interface EnvLayers {
	workspace: AppEnvRow[];
	/** The layer over the workspace's: a project's, or an environment's (`lower` says which; a project by default). */
	project: AppEnvRow[];
	lower?: "project" | "environment";
	/** Sealed values of the secret rows above, by row id. */
	secretValues: Map<string, string>;
}

/** Which env rows of a layer apply to one app: every-app rows first, then the repository's, then the app's own (later wins). */
export function applicable(rows: AppEnvRow[], repoId: string, app: string): AppEnvRow[] {
	const rank = (r: AppEnvRow) => (r.repoId ? (r.appName ? 2 : 1) : 0);
	return rows.filter((r) => (!r.repoId || r.repoId === repoId) && (!r.appName || (r.repoId === repoId && r.appName === app))).sort((a, b) => rank(a) - rank(b));
}

export interface SiblingInfo {
	name: string;
	alias: string;
	url: string | null;
	/** Visibility of its first port; absent when unknown. */
	visibility?: HostVisibility;
	kind: AppSpec["kind"];
	engine: AppSpec["engine"];
	port: number | null;
	db: DbCredentials | null;
	/**
	 * Named `<repo>/<name>`, for links from another repository (`{{app.backend/api.url}}`): it is never injected as
	 * `YARD_APP_…` and never bound as a database.
	 */
	qualified?: boolean;
}

export function databaseUrl(sibling: Pick<SiblingInfo, "alias" | "engine" | "port" | "db">): string | null {
	if (!sibling.engine) return null;
	const port = sibling.port ?? DB_ENGINES[sibling.engine].port;
	const db = sibling.db;
	if (sibling.engine === "redis") return `redis://${sibling.alias}:${port}`;
	if (!db) return null;
	// A sealed password is a token the runner fills in, URL-encoded (`sealedToken(key, "password")`).
	const auth = `${encodeURIComponent(db.user)}:${isSealedToken(db.password) ? db.password : encodeURIComponent(db.password)}`;
	return `${sibling.engine === "postgres" ? "postgres" : "mysql"}://${auth}@${sibling.alias}:${port}/${db.database}`;
}

const envKey = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, "_");

/** Where a variable's value comes from. A `row` is an `app_env` value of a layer, for every app, a repository or this app. */
export type EnvSource =
	| { kind: "injected" }
	| { kind: "database"; app: string }
	/** The app's own default that points at a sibling app (`{{app.<name>.url}}`). */
	| { kind: "link"; app: string }
	| { kind: "spec" }
	| { kind: "row"; rowId: string; layer: "workspace" | "project" | "environment"; scope: "all" | "repo" | "app" };

/**
 * One variable an app gets, as its Environment section and `yard app env` show it. `needs-value`: a secret nobody
 * has typed yet, or a `{{secret:NAME}}` with no value. `broken-link`: a placeholder or a database binding that names
 * an app that is not there (or one with no URL).
 */
export interface EnvVar {
	name: string;
	value: string;
	/** The value as written, when placeholders in it were filled in. */
	raw: string | null;
	secret: boolean;
	source: EnvSource;
	status: "ok" | "needs-value" | "broken-link";
	/** Why it is not `ok`, as the start log says it. */
	detail: string | null;
}

/** Names a front end bundles into browser code. */
const BROWSER_VAR = /^(PUBLIC_|VITE_|NEXT_PUBLIC_|NUXT_PUBLIC_|REACT_APP_|EXPO_PUBLIC_)/;
/** `{{secret:NAME}}`, and `{{app.<ref>.url|host}}` (`<ref>`: `<name>` or `<repo>/<name>`), optionally `|urlencode`. */
const PLACEHOLDER = /\{\{\s*(secret:([A-Za-z0-9_.-]+)|app\.((?:[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/)?[a-z0-9-]+)\.(url|host)(?:\s*\|\s*(urlencode))?)\s*\}\}/g;
const LINK_TO_URL = /\{\{\s*app\.(?:[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/)?[a-z0-9-]+\.url(?:\s*\|\s*urlencode)?\s*\}\}/;
const rowScope = (r: AppEnvRow) => (r.repoId ? (r.appName ? "app" : "repo") : "all");

/**
 * An app's device links filled in: every `{{app.<ref>.url|host}}` (optionally `|urlencode`) with that app's address.
 * Only while the app itself and every app a link names run (`running`, by the ref as written; the app's own name for
 * itself), so a code never points at an address nobody answers; otherwise none, and `pending`.
 */
export function renderDeviceLinks(spec: AppSpec, app: string, siblings: SiblingInfo[], running: (ref: string) => boolean): { links: { label: string; url: string }[]; pending: boolean } {
	if (!spec.deviceLinks.length) return { links: [], pending: false };
	if (!running(app)) return { links: [], pending: true };
	const links: { label: string; url: string }[] = [];
	for (const link of spec.deviceLinks) {
		let ready = true;
		const url = link.url.replace(PLACEHOLDER, (_all, _ref, secretName?: string, ref?: string, field?: string, filter?: string) => {
			const sibling = ref ? siblings.find((s) => s.name === ref) : undefined;
			const value = secretName || !sibling ? null : field === "url" ? sibling.url : sibling.alias;
			if (!value || (ref !== app && !running(ref!))) {
				ready = false;
				return "";
			}
			return filter === "urlencode" ? encodeURIComponent(value) : value;
		});
		if (!ready || deviceLinkProblem(url)) return { links: [], pending: true };
		links.push({ label: link.label, url });
	}
	return { links, pending: false };
}

/** The line a start writes to the app's log when values are missing, or null. */
export function missingLine(vars: EnvVar[]): string | null {
	const bad = vars.filter((v) => v.status !== "ok");
	return bad.length ? `missing: ${bad.map((v) => `${v.name} (${v.detail ?? "needs a value"})`).join(", ")}` : null;
}

/**
 * Notes on variables a browser reads (`PUBLIC_*`, `VITE_*`, `NEXT_PUBLIC_*`) that hold the URL of a sibling app:
 * a `team` app's host-only cookie is not sent to another host, so the browser is sent to sign-in (it looks like a
 * CORS error); a `public` one is open to anyone and needs its own auth and CORS. Written at the top of the log.
 */
export function browserLinkNotes(vars: EnvVar[], siblings: SiblingInfo[]): string[] {
	const notes: string[] = [];
	for (const v of vars) {
		if (!BROWSER_VAR.test(v.name) || v.source.kind !== "link" || !v.raw || !LINK_TO_URL.test(v.raw)) continue;
		const target = siblings.find((s) => s.name === (v.source as { app: string }).app);
		if (!target || target.kind === "database" || !target.visibility) continue;
		notes.push(
			target.visibility === "team"
				? `note: ${v.name} points the browser at the team app ${target.name}; the browser has no cookie for that host and is sent to sign-in. Use a same-origin path instead: set "forward": [{ "path": "/api", "app": "${target.name}" }] on this app's port and point ${v.name} at /api (or proxy it in this app's own server to http://{{app.${target.name}.host}}:${target.port ?? "<port>"}), or make ${target.name}'s port public with its own auth and CORS. See docs/hosting.md, "Web calls api".`
				: `note: ${v.name} points the browser at the ${target.visibility === "link" ? "link-only" : "public"} app ${target.name}: anyone ${target.visibility === "link" ? "with the link " : ""}can reach it, so it needs its own auth and CORS.`,
		);
	}
	return notes;
}

/**
 * The env one instance runs with, in this order (later wins): what hosting
 * injects (`PORT`, `HOST`, `PUBLIC_URL`, `YARD_HOSTING_DOMAIN(S)`, sibling and database
 * URLs), the app's own defaults, the workspace's values, the project's. It
 * depends on nobody's identity: whoever starts the app gets the same env.
 * Then `{{app.<name>.url}}` and `{{secret:NAME}}` are filled in. Returns
 * the names whose values are secret, so the runner can keep them out of logs,
 * and `vars`: every variable with where its value comes from and whether
 * something is missing, including the ones that have no value yet (a secret
 * row nobody filled in, a database whose credentials are made at its first
 * start) and so are not in `env`.
 */
export function renderEnv(input: {
	spec: AppSpec;
	repoId: string;
	app: string;
	hosts: PlannedHost[];
	/** The domain the hosts sit under (the runner's, else the edge's), or null when none is in use. */
	hostingDomain?: string | null;
	/**
	 * Every domain the app may be served under: the one in use first, then the hosting runner's other usable domains
	 * and the edge's. A dev server's host allowlist is built from it (`YARD_HOSTING_DOMAINS`).
	 */
	hostingDomains?: string[];
	siblings: SiblingInfo[];
	layers: EnvLayers;
	/** `{{secret:NAME}}` that no env row answers: an org secret, or null. */
	orgSecret: (name: string) => string | null;
}): { env: Record<string, string>; secretNames: string[]; missing: string[]; vars: EnvVar[] } {
	const { spec, layers } = input;
	const env: Record<string, string> = {};
	const from = new Map<string, EnvSource>();
	const secret = new Set<string>();
	/** Names with no value: why, and where the value would come from. */
	const open = new Map<string, { source: EnvSource; status: EnvVar["status"]; detail: string | null; secret: boolean }>();
	const put = (name: string, value: string, source: EnvSource) => {
		env[name] = value;
		from.set(name, source);
		open.delete(name);
	};
	const firstPort = spec.ports[0];
	if (firstPort && spec.kind !== "database") {
		put("PORT", String(firstPort.port), { kind: "injected" });
		put("HOST", "0.0.0.0", { kind: "injected" });
	}
	if (input.hosts[0]) put("PUBLIC_URL", input.hosts[0].url, { kind: "injected" });
	if (input.hosts[0] && input.hostingDomain) put("YARD_HOSTING_DOMAIN", input.hostingDomain.replace(/^\.+/, ""), { kind: "injected" });
	if (input.hosts[0]) {
		const domains = [...new Set([input.hostingDomain, ...(input.hostingDomains ?? [])].filter((d): d is string => !!d).map((d) => d.replace(/^\.+/, "")))];
		if (domains.length) put("YARD_HOSTING_DOMAINS", domains.join(","), { kind: "injected" });
	}
	for (const h of input.hosts) if (env[`PUBLIC_URL_${envKey(h.port)}`] === undefined) put(`PUBLIC_URL_${envKey(h.port)}`, h.url, { kind: "injected" });
	for (const s of input.siblings) {
		if (s.name === input.app || s.qualified) continue;
		if (s.url) put(`YARD_APP_${envKey(s.name)}_URL`, s.url, { kind: "injected" });
		put(`YARD_APP_${envKey(s.name)}_HOST`, s.alias, { kind: "injected" });
	}
	for (const binding of spec.databases) {
		const target = input.siblings.find((s) => s.name === binding.app && s.kind === "database" && !s.qualified);
		const url = target ? databaseUrl(target) : null;
		const source: EnvSource = { kind: "database", app: binding.app };
		if (url) {
			put(binding.env, url, source);
			secret.add(binding.env);
		} else if (target) open.set(binding.env, { source, status: "ok", detail: null, secret: true });
		else open.set(binding.env, { source, status: "broken-link", detail: `no database app named ${binding.app}`, secret: true });
	}
	for (const [name, value] of Object.entries(spec.env)) {
		put(name, value, { kind: "spec" });
	}
	for (const [layer, rows] of [["workspace", layers.workspace], [layers.lower ?? "project", layers.project]] as const) {
		for (const row of applicable(rows, input.repoId, input.app)) {
			const source: EnvSource = { kind: "row", rowId: row.id, layer, scope: rowScope(row) };
			const value = row.secret ? layers.secretValues.get(row.id) : row.value;
			if (value === undefined || value === null) {
				// A secret nobody typed yet: whatever a higher layer says stays, and without one the app is missing it.
				if (row.secret && env[row.name] === undefined) open.set(row.name, { source, status: "needs-value", detail: "needs a value", secret: true });
				continue;
			}
			put(row.name, value, source);
			if (row.secret) secret.add(row.name);
			else secret.delete(row.name);
		}
	}
	// Secret values any layer holds, by name: what `{{secret:NAME}}` reaches first.
	const named = new Map<string, string>();
	for (const row of [...layers.workspace, ...layers.project]) {
		const value = row.secret ? layers.secretValues.get(row.id) : undefined;
		if (value !== undefined) named.set(row.name, value);
	}
	const missing: string[] = [];
	const vars: EnvVar[] = [];
	for (const [name, raw] of Object.entries(env)) {
		let usesSecret = false;
		let status: EnvVar["status"] = "ok";
		let detail: string | null = null;
		let linked: string | null = null;
		const flag = (next: EnvVar["status"], why: string) => {
			if (status === "ok") [status, detail] = [next, why];
		};
		env[name] = raw.replace(PLACEHOLDER, (all, _ref, secretName?: string, app?: string, field?: string, filter?: string) => {
			if (secretName) {
				usesSecret = true;
				const value = named.get(secretName) ?? input.orgSecret(secretName);
				if (value === null) {
					missing.push(`secret:${secretName}`);
					flag("needs-value", `${all}: no secret named ${secretName} has a value`);
				}
				return value ?? "";
			}
			linked ??= app!;
			const sibling = input.siblings.find((s) => s.name === app);
			if (!sibling) {
				missing.push(`app.${app}`);
				flag("broken-link", `${all}: no app named ${app}`);
				return "";
			}
			if (field === "url" && !sibling.url) flag("broken-link", `${all}: the app ${app} has no URL (no domain yet, or no public port)`);
			// A variable that browser code reads (the bundler exposes PUBLIC_*, VITE_*, NEXT_PUBLIC_*) cannot reach an internal alias.
			if (field === "host" && BROWSER_VAR.test(name) && status === "ok") detail = `${all} is the internal host, which a browser cannot reach; use {{app.${app}.url}} for ${name}`;
			const value = (field === "url" ? sibling.url : sibling.alias) ?? "";
			return filter === "urlencode" ? encodeURIComponent(value) : value;
		});
		if (usesSecret) secret.add(name);
		const source = from.get(name)!;
		vars.push({ name, value: env[name]!, raw: env[name] === raw ? null : raw, secret: secret.has(name), source: source.kind === "spec" && linked ? { kind: "link", app: linked } : source, status, detail });
	}
	for (const [name, o] of open) vars.push({ name, value: "", raw: null, secret: o.secret, source: o.source, status: o.status, detail: o.detail });
	return { env, secretNames: [...secret], missing, vars };
}

/** Env rows of one layer owner: a project's, an environment's (`environmentId`), or the workspace's own. */
export async function envRows(db: Db, where: { workspaceId: string; containerId: string | null; environmentId?: string | null }): Promise<AppEnvRow[]> {
	return db.select().from(appEnv).where(envOwnerWhere(where));
}

/** The `app_env` rows of exactly one layer owner. */
export function envOwnerWhere(where: { workspaceId: string; containerId: string | null; environmentId?: string | null }) {
	if (where.containerId) return and(eq(appEnv.scope, "container"), eq(appEnv.containerId, where.containerId));
	if (where.environmentId) return and(eq(appEnv.scope, "environment"), eq(appEnv.workspaceId, where.workspaceId), eq(appEnv.environmentId, where.environmentId));
	return and(eq(appEnv.scope, "workspace"), eq(appEnv.workspaceId, where.workspaceId), isNull(appEnv.containerId));
}
