/**
 * App configs in three layers (docs/hosting.md, Where settings live): an org
 * default per repository, the workspace's, and a project's. A lower layer
 * replaces an app of a higher one as a whole, so what runs is easy to read;
 * a `disabled` row hides an inherited app.
 */
import { RequestError } from "@yard/shared";
import type { AppConfigLayer } from "@yard/shared/contract";
import { AppSpec, DB_ENGINES, type DbCredentials, isSealedToken } from "@yard/shared/protocol";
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
	if ((spec.kind === "service" || spec.kind === "static" || spec.kind === "dockerfile") && !spec.ports.some((p) => p.protocol !== "tcp") && !spec.disabled) bad("Give the app at least one http port.");
	const names = spec.ports.map((p) => p.name);
	if (new Set(names).size !== names.length) bad("Each port needs its own name.");
}

/** Orders apps so that each comes after the apps it depends on (and the databases it binds); a cycle keeps the given order. */
export function startOrder<T extends { repoId: string; name: string; spec: AppSpec }>(apps: T[]): T[] {
	const key = (a: { repoId: string; name: string }) => `${a.repoId}\u0000${a.name}`;
	const byKey = new Map(apps.map((a) => [key(a), a]));
	const out: T[] = [];
	const state = new Map<string, "visiting" | "done">();
	const visit = (app: T) => {
		const k = key(app);
		if (state.get(k)) return;
		state.set(k, "visiting");
		for (const dep of [...app.spec.dependsOn, ...app.spec.databases.map((d) => d.app)]) {
			const found = byKey.get(key({ repoId: app.repoId, name: dep }));
			if (found && state.get(key(found)) !== "visiting") visit(found);
		}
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
	const label = [app, port, project, repo]
		.filter(Boolean)
		.join("-")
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
	visibility: "team" | "public";
	/** Under the runner's own verified domain, or a free name on the public edge. */
	kind: "domain" | "edge";
}

/** The public http/ws ports of an app: the ones that get URLs. */
export const publicPorts = (spec: AppSpec) => (spec.kind === "database" ? [] : spec.ports.filter((p) => p.public && p.protocol !== "tcp"));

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
		domain: string | null;
		https: boolean;
		edge?: { domain: string; https: boolean; label: (port: string) => string | null } | null;
		defaultVisibility?: "team" | "public";
	},
): PlannedHost[] {
	const ports = publicPorts(spec);
	const out: PlannedHost[] = [];
	const visibilityOf = (p: (typeof ports)[number]) => p.visibility ?? (spec.visibility === "public" ? "public" : (names.defaultVisibility ?? "team"));
	const labelOf = (port: string | null) => (names.project === null ? hostLabel(names.app, port, [names.repo, names.workspace ?? "workspace"].filter(Boolean).join("-"), null) : hostLabel(names.app, port, names.project, names.repo));
	if (names.domain) {
		for (const p of ports) {
			const host = `${labelOf(ports.length > 1 ? p.name : null)}.${names.domain}`;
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
	project: AppEnvRow[];
	/** Sealed values of the secret rows above, by row id. */
	secretValues: Map<string, string>;
}

/** Which env rows of a layer apply to one app: every-app rows first, then the repository's, then the app's own (later wins). */
function applicable(rows: AppEnvRow[], repoId: string, app: string): AppEnvRow[] {
	const rank = (r: AppEnvRow) => (r.repoId ? (r.appName ? 2 : 1) : 0);
	return rows.filter((r) => (!r.repoId || r.repoId === repoId) && (!r.appName || (r.repoId === repoId && r.appName === app))).sort((a, b) => rank(a) - rank(b));
}

export interface SiblingInfo {
	name: string;
	alias: string;
	url: string | null;
	kind: AppSpec["kind"];
	engine: AppSpec["engine"];
	port: number | null;
	db: DbCredentials | null;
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

/**
 * The env one instance runs with, in this order (later wins): what hosting
 * injects (`PORT`, `HOST`, `PUBLIC_URL`, sibling and database
 * URLs), the app's own defaults, the workspace's values, the project's. It
 * depends on nobody's identity: whoever starts the app gets the same env.
 * Then `{{app.<name>.url}}` and `{{secret:NAME}}` are filled in. Returns
 * the names whose values are secret, so the runner can keep them out of logs.
 */
export function renderEnv(input: {
	spec: AppSpec;
	repoId: string;
	app: string;
	hosts: PlannedHost[];
	siblings: SiblingInfo[];
	layers: EnvLayers;
	/** `{{secret:NAME}}` that no env row answers: an org secret, or null. */
	orgSecret: (name: string) => string | null;
}): { env: Record<string, string>; secretNames: string[]; missing: string[] } {
	const { spec, layers } = input;
	const env: Record<string, string> = {};
	const secret = new Set<string>();
	const firstPort = spec.ports[0];
	if (firstPort && spec.kind !== "database") {
		env.PORT = String(firstPort.port);
		env.HOST = "0.0.0.0";
	}
	if (input.hosts[0]) env.PUBLIC_URL = input.hosts[0].url;
	for (const h of input.hosts) env[`PUBLIC_URL_${envKey(h.port)}`] ??= h.url;
	for (const s of input.siblings) {
		if (s.name === input.app) continue;
		if (s.url) env[`YARD_APP_${envKey(s.name)}_URL`] = s.url;
		env[`YARD_APP_${envKey(s.name)}_HOST`] = s.alias;
	}
	for (const binding of spec.databases) {
		const target = input.siblings.find((s) => s.name === binding.app && s.kind === "database");
		const url = target ? databaseUrl(target) : null;
		if (url) {
			env[binding.env] = url;
			secret.add(binding.env);
		}
	}
	Object.assign(env, spec.env);
	for (const layer of [layers.workspace, layers.project]) {
		for (const row of applicable(layer, input.repoId, input.app)) {
			const value = row.secret ? layers.secretValues.get(row.id) : row.value;
			if (value === undefined || value === null) continue;
			env[row.name] = value;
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
	for (const [name, raw] of Object.entries(env)) {
		let usesSecret = false;
		env[name] = raw.replace(/\{\{\s*(secret:([A-Za-z0-9_.-]+)|app\.([a-z0-9-]+)\.(url|host))\s*\}\}/g, (_all, _ref, secretName?: string, app?: string, field?: string) => {
			if (secretName) {
				usesSecret = true;
				const value = named.get(secretName) ?? input.orgSecret(secretName);
				if (value === null) missing.push(`secret:${secretName}`);
				return value ?? "";
			}
			const sibling = input.siblings.find((s) => s.name === app);
			if (!sibling) {
				missing.push(`app.${app}`);
				return "";
			}
			return (field === "url" ? sibling.url : sibling.alias) ?? "";
		});
		if (usesSecret) secret.add(name);
	}
	return { env, secretNames: [...secret], missing };
}

/** Env rows of one layer owner. */
export async function envRows(db: Db, where: { workspaceId: string; containerId: string | null }): Promise<AppEnvRow[]> {
	return db
		.select()
		.from(appEnv)
		.where(where.containerId ? and(eq(appEnv.scope, "container"), eq(appEnv.containerId, where.containerId)) : and(eq(appEnv.scope, "workspace"), eq(appEnv.workspaceId, where.workspaceId), isNull(appEnv.containerId)));
}
