/** Demo data for the Apps stories of /design-system: an app's logs, its data browser and env values. */

/** A fixed clock, so screenshots do not change from run to run. */
const T0 = Date.UTC(2026, 9, 4, 9, 41, 0);

const LOG_TEXT: [stream: "build" | "run" | "system", text: string][] = [
	["system", "fetching source 4f2c9e1 (2.1 MB)"],
	["build", "$ bun install"],
	["build", " 214 packages installed [1.84s]"],
	["build", "$ bun run build"],
	["build", "vite v6.3.5 building for production..."],
	["build", "✓ 812 modules transformed."],
	["build", "✓ built in 3.42s"],
	["system", "image built in 9s · starting"],
	["run", "$ bun run preview --port 3000"],
	["system", "healthy on :3000 · https://web-bulk-select-atlas.preview.northport.dev"],
	["run", "GET / 200 12ms"],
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

const row = (scope: "app" | "all") => ({ kind: "row" as const, app: null, layer: "workspace" as const, scope });
const link = (app: string) => ({ kind: "link" as const, app, layer: null, scope: null });
const from = (kind: "spec" | "database" | "injected", app: string | null = null) => ({ kind, app, layer: null, scope: null });

/** One app's resolved env, as `GET …/apps/{repo}/{name}/env` answers it: what needs attention first. */
export const DEMO_APP_ENV = {
	repo: "internalize",
	app: "api",
	issues: 2,
	vars: [
		{ name: "STRIPE_SECRET_KEY", value: null, raw: null, secret: true, source: row("app"), status: "needs-value" as const, detail: "needs a value" },
		{ name: "DOCS_URL", value: "", raw: "{{app.docs.url}}", secret: false, source: link("docs"), status: "broken-link" as const, detail: "{{app.docs.url}}: no app named docs" },
		{ name: "SECRET_ENCRYPTION_KEYS", value: null, raw: null, secret: true, source: row("app"), status: "ok" as const, detail: null },
		{ name: "LOG_LEVEL", value: "info", raw: null, secret: false, source: row("all"), status: "ok" as const, detail: null },
		{ name: "APP_URL", value: "https://web-internalize.apps.northport.dev", raw: "{{app.web.url}}", secret: false, source: link("web"), status: "ok" as const, detail: null },
		{ name: "SECRET_ENCRYPTION_ACTIVE_KEY_ID", value: "k1", raw: null, secret: false, source: from("spec"), status: "ok" as const, detail: null },
		{ name: "DATABASE_URL", value: null, raw: null, secret: true, source: from("database", "db"), status: "ok" as const, detail: null },
		{ name: "PORT", value: "3000", raw: null, secret: false, source: from("injected"), status: "ok" as const, detail: null },
	],
};
