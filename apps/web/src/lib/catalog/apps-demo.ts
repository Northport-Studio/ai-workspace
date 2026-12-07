/**
 * Demo data for apps: the /design-system entries and the API answers the
 * screenshot capture stands in for (there is no runner with hosting in the capture stack).
 * Plain data, so bun scripts can import it.
 */

const HOUR = 3_600_000;
/** A fixed clock, so screenshots do not change from run to run. */
const T0 = Date.UTC(2026, 9, 4, 9, 41, 0);

const spec = (over: Record<string, unknown>) => ({
	kind: "service",
	workdir: null,
	setup: null,
	build: null,
	start: null,
	baseImage: null,
	publishDir: null,
	file: null,
	engine: null,
	version: null,
	ports: [],
	env: {},
	dependsOn: [],
	databases: [],
	healthcheck: null,
	volumes: [],
	visibility: "team",
	disabled: false,
	deviceLinks: [],
	...over,
});

const instance = (id: string, state: string, urls: { port: string; url: string; visibility: "team" | "public"; kind?: "domain" | "edge" }[] = [], error: string | null = null) => ({
	id,
	state,
	urls: urls.map((u) => ({ kind: "domain" as const, ...u })),
	sourceSha: "4f2c9e1",
	runnerId: "rnr_preview01",
	startedBy: "usr_alex",
	error,
	updatedAt: new Date(T0 - HOUR).toISOString(),
});

const RUNS_ON = { id: "rnr_preview01", name: "preview-01", domain: "preview.northport.dev", edgeDomain: "yrd.sh", online: true, kind: "org" as const };

/** `GET /v1/containers/{id}/apps` for a project whose apps run. */
export const DEMO_PROJECT_APPS = {
	runsOn: RUNS_ON,
	blocked: null,
	hidden: [{ repo: "atlas", name: "storybook", by: "workspace" as const }],
	apps: [
		{
			repo: "atlas",
			repoId: "repo_atlas",
			name: "web",
			source: "workspace",
			overrides: null,
			missing: [],
			noWorktree: false,
			envIssues: 2,
			spec: spec({ workdir: "apps/web", build: "bun install && bun run build", start: "bun run preview --port 3000", ports: [{ name: "web", port: 3000, protocol: "http", public: true }], dependsOn: ["api"] }),
			instance: instance("ins_web", "running", [
				{ port: "web", url: "https://web-bulk-select-atlas.preview.northport.dev", visibility: "team" },
				{ port: "web", url: "https://web-k3j2m1x9.yrd.sh", visibility: "team", kind: "edge" },
			]),
		},
		{
			repo: "atlas",
			repoId: "repo_atlas",
			name: "api",
			source: "workspace",
			overrides: "org",
			missing: [],
			noWorktree: false,
			envIssues: 0,
			spec: spec({ workdir: "apps/api", build: "bun install", start: "bun run start", ports: [{ name: "api", port: 8787, protocol: "http", public: true }, { name: "docs", port: 8788, protocol: "http", public: true, visibility: "public" }], databases: [{ app: "db", env: "DATABASE_URL" }] }),
			instance: instance("ins_api", "running", [
				{ port: "api", url: "https://api-api-bulk-select-atlas.preview.northport.dev", visibility: "team" },
				{ port: "docs", url: "https://api-docs-bulk-select-atlas.preview.northport.dev", visibility: "public" },
			]),
		},
		{
			repo: "atlas",
			repoId: "repo_atlas",
			name: "db",
			source: "org",
			overrides: null,
			missing: [],
			noWorktree: false,
			envIssues: 0,
			spec: spec({ kind: "database", engine: "postgres", version: "16", ports: [{ name: "db", port: 5432, protocol: "tcp", public: false }], volumes: [{ name: "data", path: "/var/lib/postgresql/data" }] }),
			instance: instance("ins_db", "running"),
		},
		{
			repo: "atlas",
			repoId: "repo_atlas",
			name: "worker",
			source: "project",
			overrides: null,
			missing: [],
			noWorktree: false,
			envIssues: 0,
			spec: spec({ workdir: "apps/worker", build: "bun install", start: "bun run worker" }),
			instance: instance("ins_worker", "building"),
		},
		{
			repo: "atlas",
			repoId: "repo_atlas",
			name: "emails",
			source: "workspace",
			overrides: null,
			missing: ["apps/emails"],
			noWorktree: false,
			envIssues: 0,
			spec: spec({ workdir: "apps/emails", start: "bun run dev", ports: [{ name: "web", port: 3030, protocol: "http", public: true }] }),
			instance: null,
		},
	],
};

/** The same project before any app is set up. */
export const DEMO_PROJECT_APPS_EMPTY = { runsOn: RUNS_ON, blocked: null, hidden: [], apps: [] };

const LOG_TEXT: [stream: "build" | "run" | "system", text: string][] = [
	["system", "fetching source 4f2c9e1 (2.1 MB)"],
	["build", "$ bun install"],
	["build", "bun install v1.2.19"],
	["build", " + vite@6.3.5"],
	["build", " + svelte@5.38.1"],
	["build", " 214 packages installed [1.84s]"],
	["build", "$ bun run build"],
	["build", "vite v6.3.5 building for production..."],
	["build", "✓ 812 modules transformed."],
	["build", "dist/index.html                 0.61 kB │ gzip:  0.38 kB"],
	["build", "dist/assets/index-BdQ3x1.js   184.20 kB │ gzip: 58.11 kB"],
	["build", "✓ built in 3.42s"],
	["system", "image built in 9s · starting"],
	["run", "$ bun run preview --port 3000"],
	["run", "  ➜  Local:   http://0.0.0.0:3000/"],
	["system", "healthy on :3000 · https://web-bulk-select-atlas.preview.northport.dev"],
	["run", "GET / 200 12ms"],
	["run", "GET /assets/index-BdQ3x1.js 200 4ms"],
	["run", "GET /api/users?page=1 200 38ms"],
	["run", "POST /api/users/bulk 200 112ms"],
];

/** `GET …/logs`: one build and the first requests. */
export const DEMO_LOGS = { lines: LOG_TEXT.map(([stream, text], i) => ({ seq: i + 1, t: T0 - 60_000 + i * 1300, stream, text })) };

export const DEMO_TABLES = {
	tables: [
		{ schema: "public", name: "users", rows: 128 },
		{ schema: "public", name: "projects", rows: 42 },
		{ schema: "public", name: "sessions", rows: 311 },
		{ schema: "audit", name: "events", rows: 2048 },
	],
};

const NAMES = ["Alex Kim", "Hannah Lee", "Sam Ortiz", "Priya Nair", "Jonas Berg", "Mei Chen", "Tomás Ruiz", "Ada Novak"];
export const DEMO_ROWS = {
	columns: ["id", "email", "name", "role", "created_at", "deleted_at"],
	rows: NAMES.map((name, i) => [String(i + 1), `${name.split(" ")[0]!.toLowerCase()}@northport.dev`, name, i === 0 ? "admin" : "member", `2026-0${(i % 9) + 1}-1${i} 10:2${i}:00`, i === 6 ? "2026-09-30 08:00:00" : null]),
	truncated: true,
};

export const DEMO_ENV = {
	entries: [
		{ repo: null, app: null, name: "NODE_ENV", value: "production", secret: false, set: true },
		{ repo: "atlas", app: "api", name: "STRIPE_KEY", value: null, secret: true, set: true },
		{ repo: "atlas", app: "api", name: "POSTMARK_API_KEY", value: null, secret: true, set: false },
		{ repo: "atlas", app: null, name: "SENTRY_ENV", value: "preview", secret: false, set: true },
		{ repo: "atlas", app: "web", name: "PUBLIC_API_URL", value: "{{app.api.url}}", secret: false, set: true },
	],
};

export const DEMO_WORKSPACE_ENV = {
	entries: [
		{ repo: null, app: null, name: "LOG_LEVEL", value: "info", secret: false, set: true },
		{ repo: "atlas", app: null, name: "SENTRY_DSN", value: null, secret: true, set: true },
		{ repo: "atlas", app: "api", name: "SECRET_ENCRYPTION_KEYS", value: null, secret: true, set: true },
		{ repo: "atlas", app: "api", name: "STRIPE_SECRET_KEY", value: null, secret: true, set: false },
	],
};

const config = (layer: "org" | "workspace", name: string, over: Record<string, unknown>, disabled = false) => ({
	id: `cfg_${layer}_${name}`,
	layer,
	repo: "atlas",
	repoId: "repo_atlas",
	name,
	spec: spec({ ...over, disabled }),
	disabled,
	updatedBy: "usr_alex",
	updatedAt: new Date(T0 - 24 * HOUR).toISOString(),
});

/** `GET /v1/workspaces/{ws}/apps`: the workspace layer. */
export const DEMO_WORKSPACE_CONFIGS = [
	config("workspace", "web", { workdir: "apps/web", start: "bun run preview --port 3000", ports: [{ name: "web", port: 3000, protocol: "http", public: true }] }),
	config("workspace", "api", { workdir: "apps/api", start: "bun run start", ports: [{ name: "api", port: 8787, protocol: "http", public: true }] }),
	config("workspace", "storybook", { workdir: "apps/web", start: "bun run storybook" }, true),
];

/** `GET /v1/orgs/{org}/repos/{repo}/apps`: the org defaults. */
export const DEMO_ORG_CONFIGS = [
	config("org", "api", { workdir: "apps/api", start: "bun run start", ports: [{ name: "api", port: 8787, protocol: "http", public: true }] }),
	config("org", "db", { kind: "database", engine: "postgres", version: "16" }),
	config("org", "storybook", { workdir: "apps/web", start: "bun run storybook" }),
];

const wsApp = (name: string, over: Record<string, unknown>, inst: ReturnType<typeof instance> | null, envIssues = 0) => ({
	repo: "atlas",
	repoId: "repo_atlas",
	name,
	source: "workspace" as const,
	overrides: null,
	missing: [],
	noWorktree: false,
	envIssues,
	spec: spec(over),
	instance: inst,
});

/**
 * `GET /v1/workspaces/{ws}/apps/view`: the workspace's own apps of one repository, running under the edge's domain
 * (which another runner than the one hosting holds), and one project's preview.
 */
export const DEMO_WORKSPACE_APPS = {
	runsOn: { id: "rnr_runner2", name: "runner-2", domain: "apps.example.com", edgeDomain: "yrd.sh", online: true, kind: "org" as const },
	blocked: null,
	hidden: [],
	apps: [
		wsApp("web", { workdir: "apps/web", start: "bun run dev", ports: [{ name: "web", port: 5173, protocol: "http", public: true }] }, instance("hin_ws_web", "running", [{ port: "web", url: "https://web-asset-library.yrd.sh", visibility: "team", kind: "edge" }])),
		wsApp("api", { workdir: "apps/api", start: "bun run start", ports: [{ name: "api", port: 8787, protocol: "http", public: true }] }, instance("hin_ws_api", "running", [{ port: "api", url: "https://api-asset-library.yrd.sh", visibility: "team", kind: "edge" }]), 2),
		wsApp("db", { kind: "database", engine: "postgres", version: "16" }, instance("hin_ws_db", "running")),
	],
	previews: [
		{ containerId: "ctr_docked_chat", slug: "docked-chat", title: "Rework the docked chat panel", repo: "atlas", name: "web", instance: instance("hin_preview_web", "running", [{ port: "web", url: "https://web-docked-chat.yrd.sh", visibility: "team", kind: "edge" }]) },
	],
};

/** `GET /v1/workspaces/{ws}/apps/settings` for the above: two domains, the chosen one proxied by the runner it belongs to. */
export const DEMO_WORKSPACE_APPS_SETTINGS = {
	runnerId: null,
	runners: [
		{ id: "rnr_runner2", name: "runner-2", domain: "apps.example.com", edgeDomain: "yrd.sh", online: true, kind: "org" as const },
		{ id: "rnr_preview01", name: "preview-01", domain: "preview.northport.dev", edgeDomain: null, online: true, kind: "org" as const },
	],
	hostedOn: { id: "rnr_runner2", name: "runner-2" },
	domain: "yrd.sh",
	domains: [
		{ domain: "yrd.sh", runnerId: "rnr_runner1", runnerName: "runner-1", reach: "tunnel" as const, proxiedBy: "runner-1" },
		{ domain: "apps.example.com", runnerId: "rnr_runner2", runnerName: "runner-2", reach: "direct" as const, proxiedBy: null },
	],
	previewVisibility: "team" as const,
};

/** The same workspace before its first app: a runner hosts and has a domain, nothing is set up. */
export const DEMO_WORKSPACE_APPS_EMPTY = { runsOn: DEMO_WORKSPACE_APPS.runsOn, blocked: null, hidden: [], apps: [], previews: [] };
export const DEMO_WORKSPACE_APPS_EMPTY_SETTINGS = { ...DEMO_WORKSPACE_APPS_SETTINGS, domain: "apps.example.com", domains: [DEMO_WORKSPACE_APPS_SETTINGS.domains[1]!] };

/** One app's resolved env, as `GET …/apps/{repo}/{name}/env` answers it: what needs attention first. */
export const DEMO_APP_ENV = {
	repo: "internalize",
	app: "api",
	issues: 2,
	vars: [
		{ name: "STRIPE_SECRET_KEY", value: null, raw: null, secret: true, source: { kind: "row" as const, app: null, layer: "workspace" as const, scope: "app" as const }, status: "needs-value" as const, detail: "needs a value" },
		{ name: "DOCS_URL", value: "", raw: "{{app.docs.url}}", secret: false, source: { kind: "link" as const, app: "docs", layer: null, scope: null }, status: "broken-link" as const, detail: "{{app.docs.url}}: no app named docs" },
		{ name: "SECRET_ENCRYPTION_KEYS", value: null, raw: null, secret: true, source: { kind: "row" as const, app: null, layer: "workspace" as const, scope: "app" as const }, status: "ok" as const, detail: null },
		{ name: "LOG_LEVEL", value: "info", raw: null, secret: false, source: { kind: "row" as const, app: null, layer: "workspace" as const, scope: "all" as const }, status: "ok" as const, detail: null },
		{ name: "APP_URL", value: "https://web-internalize.apps.northport.dev", raw: "{{app.web.url}}", secret: false, source: { kind: "link" as const, app: "web", layer: null, scope: null }, status: "ok" as const, detail: null },
		{ name: "SECRET_ENCRYPTION_ACTIVE_KEY_ID", value: "k1", raw: null, secret: false, source: { kind: "spec" as const, app: null, layer: null, scope: null }, status: "ok" as const, detail: null },
		{ name: "DATABASE_URL", value: null, raw: null, secret: true, source: { kind: "database" as const, app: "db", layer: null, scope: null }, status: "ok" as const, detail: null },
		{ name: "REDIS_URL", value: null, raw: null, secret: true, source: { kind: "database" as const, app: "redis", layer: null, scope: null }, status: "ok" as const, detail: null },
		{ name: "PORT", value: "3000", raw: null, secret: false, source: { kind: "injected" as const, app: null, layer: null, scope: null }, status: "ok" as const, detail: null },
		{ name: "PUBLIC_URL", value: "https://api-internalize.apps.northport.dev", raw: null, secret: false, source: { kind: "injected" as const, app: null, layer: null, scope: null }, status: "ok" as const, detail: null },
	],
};
