import { describe, expect, test } from "bun:test";
import { AppSpec } from "@yard/shared/protocol";
import { type AppEnvRow, browserLinkNotes, hostLabel, hostLabelLegacy, missingLine, plannedHosts, renderDeviceLinks, renderEnv, type SiblingInfo } from "./resolve.ts";

const web = AppSpec.parse({ kind: "service", start: "bun run dev", ports: [{ name: "web", port: 5173 }] });
const two = AppSpec.parse({ kind: "service", start: "bun run dev", ports: [{ name: "site", port: 3000 }, { name: "admin", port: 3001, visibility: "public" }] });
const db = AppSpec.parse({ kind: "database", engine: "postgres" });
const base = { app: "web", domain: "apps.example.com", https: true };

describe("plannedHosts", () => {
	test("a project's preview is <app>-<project>-<repo> under the domain", () => {
		expect(plannedHosts(web, { ...base, project: "docked-chat", repo: "atlas" })).toEqual([{ port: "web", portNumber: 5173, host: "web-docked-chat-atlas.apps.example.com", url: "https://web-docked-chat-atlas.apps.example.com", visibility: "team", kind: "domain" }]);
	});

	test("an app of the workspace itself is <app>-<workspace>, with the port's name when it has several", () => {
		expect(plannedHosts(web, { ...base, project: null, repo: null, workspace: "useyard" }).map((h) => h.host)).toEqual(["web-useyard.apps.example.com"]);
		expect(plannedHosts(two, { ...base, project: null, repo: null, workspace: "useyard" }).map((h) => [h.host, h.visibility])).toEqual([
			["web-site-useyard.apps.example.com", "team"],
			["web-admin-useyard.apps.example.com", "public"],
		]);
	});

	test("two repositories with an app of one name: the repository goes between app and workspace", () => {
		expect(plannedHosts(web, { ...base, project: null, repo: "atlas", workspace: "useyard" })[0]!.host).toBe("web-atlas-useyard.apps.example.com");
	});

	test("an environment's app is <app>-<environment>-<workspace>, the repository before the environment for twins", () => {
		expect(plannedHosts(web, { ...base, project: null, repo: null, workspace: "useyard", environment: "staging" })[0]!.host).toBe("web-staging-useyard.apps.example.com");
		expect(plannedHosts(web, { ...base, project: null, repo: "atlas", workspace: "useyard", environment: "staging" })[0]!.host).toBe("web-atlas-staging-useyard.apps.example.com");
		expect(plannedHosts(two, { ...base, project: null, repo: null, workspace: "useyard", environment: "qa" }).map((h) => h.host)).toEqual(["web-site-qa-useyard.apps.example.com", "web-admin-qa-useyard.apps.example.com"]);
		// The workspace's own app keeps its address.
		expect(plannedHosts(web, { ...base, project: null, repo: null, workspace: "useyard", environment: null })[0]!.host).toBe("web-useyard.apps.example.com");
	});

	test("a database has no address, and neither has an app without a domain or an edge name", () => {
		expect(plannedHosts(db, { ...base, app: "db", project: null, repo: null, workspace: "useyard" })).toEqual([]);
		expect(plannedHosts(web, { ...base, domain: null, project: null, repo: null, workspace: "useyard" })).toEqual([]);
	});

	test("the edge alone: the label the port was given, under the edge's domain", () => {
		const hosts = plannedHosts(web, { ...base, domain: null, project: null, repo: null, workspace: "useyard", edge: { domain: "yrd.sh", https: true, label: (port) => (port === "web" ? "web-useyard" : null) } });
		expect(hosts).toEqual([{ port: "web", portNumber: 5173, host: "web-useyard.yrd.sh", url: "https://web-useyard.yrd.sh", visibility: "team", kind: "edge" }]);
	});

	test("the workspace's choice for previews opens what says nothing; a port that says team stays team", () => {
		const names = { ...base, project: "docked-chat", repo: "atlas", defaultVisibility: "public" as const };
		expect(plannedHosts(web, names)[0]!.visibility).toBe("public");
		const strict = AppSpec.parse({ kind: "service", start: "x", ports: [{ name: "web", port: 1, visibility: "team" }] });
		expect(plannedHosts(strict, names)[0]!.visibility).toBe("team");
		expect(plannedHosts(web, { ...names, defaultVisibility: "team" })[0]!.visibility).toBe("team");
	});

	test("a domain-shaped name never leaves a TLD-like tail", () => {
		const label = hostLabel("api", null, "useyard.app", null);
		expect(label).not.toMatch(/-app$/);
		expect(label).not.toContain("useyard-app");
		expect(label).toStartWith("api-useyard-");
		expect(hostLabel("api", null, "useyard.app", null)).toBe(label);
		expect(hostLabel("api", null, "useyard.io", null)).not.toBe(label);
		expect(hostLabel("api", null, "useyard", null)).toBe("api-useyard");
		expect(hostLabel("web", null, "a-very-long-name-that-goes-on-and-on-and-on.useyard.app", "x").length).toBeLessThanOrEqual(63);
	});

	test("a slug that came from a domain (useyard-app) loses its TLD-like tail; plain names keep their labels", () => {
		const label = hostLabel("api", null, "useyard-app", null);
		expect(label).not.toMatch(/-app$/);
		expect(label).toMatch(/^api-useyard-[0-9a-z]{6}$/);
		expect(hostLabelLegacy("api", null, "useyard-app", null)).toBe("api-useyard-app");
		for (const same of ["docked-chat", "my-web", "atlas"]) expect(hostLabel("web", null, same, null)).toBe(`web-${same}`);
		expect(hostLabel("web", null, "docked-chat", "atlas")).toBe("web-docked-chat-atlas");
		// A label of a single word stays.
		expect(hostLabel("app", null, "docs", null)).toBe("app-docs");
	});

	test("the legacy option plans the address an app that already runs has", () => {
		const names = { ...base, project: "docked-app", repo: "useyard-app" };
		expect(plannedHosts(web, { ...names, legacy: true })[0]!.host).toBe("web-docked-app-useyard-app.apps.example.com");
		expect(plannedHosts(web, names)[0]!.host).toMatch(/^web-docked-app-useyard-[0-9a-z]{6}\.apps\.example\.com$/);
	});

	test("a label longer than a DNS label is cut and made unique", () => {
		const label = hostLabel("web", null, "a-very-long-workspace-name-that-goes-on-and-on-and-on-past-the-limit", null);
		expect(label.length).toBeLessThanOrEqual(63);
		expect(label).toStartWith("web-a-very-long-workspace");
	});
});

describe("renderEnv", () => {
	// The internalize apps: a web front end that calls the API, the API with Postgres, Redis and an encryption key.
	const webApp = AppSpec.parse({ kind: "service", start: "bun run dev", ports: [{ name: "web", port: 5173 }], env: { PUBLIC_API_URL: "{{app.api.url}}/api/v1", DOCS_URL: "{{app.docs.url}}" } });
	const apiApp = AppSpec.parse({
		kind: "service",
		start: "bun run start",
		ports: [{ name: "api", port: 3000 }],
		databases: [{ app: "db", env: "DATABASE_URL" }, { app: "redis", env: "REDIS_URL" }, { app: "search", env: "SEARCH_URL" }],
		env: { APP_URL: "{{app.web.url}}", SECRET_ENCRYPTION_ACTIVE_KEY_ID: "k1", INTERNAL_WEB: "http://{{app.web.host}}:5173", WEBHOOK_SECRET: "whsec_{{secret:WEBHOOK}}", LOG_LEVEL: "info" },
	});
	const siblings: SiblingInfo[] = [
		{ name: "web", alias: "web-internalize", url: "https://web-internalize.apps.example.com", kind: "service", engine: null, port: 5173, db: null },
		{ name: "api", alias: "api-internalize", url: "https://api-internalize.apps.example.com", kind: "service", engine: null, port: 3000, db: null },
		{ name: "db", alias: "db-internalize", url: null, kind: "database", engine: "postgres", port: null, db: { user: "app", password: "pw", database: "db" } },
		{ name: "redis", alias: "redis-internalize", url: null, kind: "database", engine: "redis", port: null, db: null },
	];
	const row = (over: Partial<AppEnvRow>): AppEnvRow => ({ id: "aen_x", scope: "workspace", orgId: "org_1", workspaceId: "ws_1", containerId: null, environmentId: null, repoId: null, appName: null, name: "X", value: null, secret: false, updatedBy: null, updatedAt: new Date(), ...over });
	const hosts = (app: string) => [{ port: app, portNumber: 1, host: `${app}-internalize.apps.example.com`, url: `https://${app}-internalize.apps.example.com`, visibility: "team" as const, kind: "domain" as const }];
	const byName = <T extends { name: string }>(vars: T[]) => Object.fromEntries(vars.map((v) => [v.name, v]));

	test("an app links to an app of another repository as <repo>/<name>, URL-encoded on request; an unknown one is broken and nothing is injected for it", () => {
		const metro = AppSpec.parse({
			kind: "service",
			start: "npx expo start --dev-client --port $PORT",
			ports: [{ name: "web", port: 8081 }],
			env: { EXPO_PUBLIC_API_URL: "{{app.backend/api.url}}", ENCODED: "{{app.backend/api.url|urlencode}}", GONE: "{{app.nowhere/api.url}}" },
		});
		const across: SiblingInfo[] = [
			{ name: "metro", alias: "metro-mobile", url: "https://metro-p1-mobile.apps.example.com", kind: "service", engine: null, port: 8081, db: null },
			{ name: "backend/api", alias: "api-backend", url: "https://api-p1-backend.apps.example.com", kind: "service", engine: null, port: 3000, db: null, qualified: true },
			{ name: "backend/db", alias: "db-backend", url: null, kind: "database", engine: "postgres", port: null, db: null, qualified: true },
		];
		const out = renderEnv({ spec: { ...metro, databases: [{ app: "backend/db", env: "DATABASE_URL" }] }, repoId: "rep_mobile", app: "metro", hosts: hosts("metro"), siblings: across, layers: { workspace: [], project: [], secretValues: new Map() }, orgSecret: () => null });
		const vars = byName(out.vars);
		expect(out.env.EXPO_PUBLIC_API_URL).toBe("https://api-p1-backend.apps.example.com");
		expect(vars.EXPO_PUBLIC_API_URL).toMatchObject({ source: { kind: "link", app: "backend/api" }, status: "ok" });
		expect(out.env.ENCODED).toBe("https%3A%2F%2Fapi-p1-backend.apps.example.com");
		expect(vars.GONE).toMatchObject({ status: "broken-link", detail: "{{app.nowhere/api.url}}: no app named nowhere/api" });
		// Nothing of another repository is injected, and its database is never bound.
		expect(Object.keys(out.env).filter((k) => k.startsWith("YARD_APP_"))).toEqual([]);
		expect(vars.DATABASE_URL).toMatchObject({ status: "broken-link" });
	});

	test("a browser-style variable that links to a sibling's host is warned about, and one that links to its url is not", () => {
		const spec = { ...webApp, env: { PUBLIC_API_URL: "http://{{app.api.host}}:3000", VITE_API_URL: "{{app.api.url}}", API_INTERNAL: "http://{{app.api.host}}:3000" } };
		const out = renderEnv({ spec, repoId: "rep_1", app: "web", hosts: hosts("web"), siblings, layers: { workspace: [], project: [], secretValues: new Map() }, orgSecret: () => null });
		const vars = byName(out.vars);
		expect(vars.PUBLIC_API_URL?.status).toBe("ok");
		expect(vars.PUBLIC_API_URL?.detail).toContain("a browser cannot reach");
		expect(vars.VITE_API_URL?.detail).toBeNull();
		expect(vars.API_INTERNAL?.detail).toBeNull();
	});

	test("a web app's link to its API is the API's hosted URL plus the path; a link to an app that is not there is broken", () => {
		const out = renderEnv({ spec: webApp, repoId: "rep_1", app: "web", hosts: hosts("web"), siblings, layers: { workspace: [], project: [], secretValues: new Map() }, orgSecret: () => null });
		expect(out.env.PUBLIC_API_URL).toBe("https://api-internalize.apps.example.com/api/v1");
		const vars = byName(out.vars);
		expect(vars.PUBLIC_API_URL).toEqual({ name: "PUBLIC_API_URL", value: "https://api-internalize.apps.example.com/api/v1", raw: "{{app.api.url}}/api/v1", secret: false, source: { kind: "link", app: "api" }, status: "ok", detail: null });
		expect(vars.DOCS_URL).toMatchObject({ value: "", source: { kind: "link", app: "docs" }, status: "broken-link", detail: "{{app.docs.url}}: no app named docs" });
		expect(vars.PORT).toMatchObject({ value: "5173", source: { kind: "injected" }, status: "ok" });
		expect(vars.YARD_APP_API_URL).toMatchObject({ source: { kind: "injected" } });
		expect(missingLine(out.vars)).toBe("missing: DOCS_URL ({{app.docs.url}}: no app named docs)");
	});

	test("YARD_HOSTING_DOMAIN is injected for an app with hosts, absent without hosts, a domain or for a database, and an override wins", () => {
		const run = (over: Partial<Parameters<typeof renderEnv>[0]>) => renderEnv({ spec: webApp, repoId: "rep_1", app: "web", hosts: hosts("web"), hostingDomain: "apps.example.com", siblings, layers: { workspace: [], project: [], secretValues: new Map() }, orgSecret: () => null, ...over });
		const injected = run({});
		expect(injected.env.YARD_HOSTING_DOMAIN).toBe("apps.example.com");
		expect(byName(injected.vars).YARD_HOSTING_DOMAIN).toMatchObject({ source: { kind: "injected" }, status: "ok" });
		expect(run({ hostingDomain: ".yrd.sh" }).env.YARD_HOSTING_DOMAIN).toBe("yrd.sh");
		expect(run({ hostingDomain: null }).env.YARD_HOSTING_DOMAIN).toBeUndefined();
		expect(run({ hosts: [] }).env.YARD_HOSTING_DOMAIN).toBeUndefined();
		const db = AppSpec.parse({ kind: "database", engine: "postgres", version: "16" });
		expect(run({ spec: db, hosts: [] }).env.YARD_HOSTING_DOMAIN).toBeUndefined();
		const specOverride = run({ spec: AppSpec.parse({ ...webApp, env: { ...webApp.env, YARD_HOSTING_DOMAIN: "spec.example.com" } }) });
		expect(specOverride.env.YARD_HOSTING_DOMAIN).toBe("spec.example.com");
		const rowOverride = run({ layers: { workspace: [row({ id: "aen_d", name: "YARD_HOSTING_DOMAIN", value: "row.example.com" })], project: [], secretValues: new Map() } });
		expect(rowOverride.env.YARD_HOSTING_DOMAIN).toBe("row.example.com");
		expect(byName(rowOverride.vars).YARD_HOSTING_DOMAIN!.source).toMatchObject({ kind: "row" });
	});

	test("YARD_HOSTING_DOMAINS lists the domain in use first, then every other domain on offer, once each", () => {
		const run = (over: Partial<Parameters<typeof renderEnv>[0]>) => renderEnv({ spec: webApp, repoId: "rep_1", app: "web", hosts: hosts("web"), hostingDomain: "npsruntime.com", hostingDomains: ["apps.example.com", "npsruntime.com", ".yrd.sh"], siblings, layers: { workspace: [], project: [], secretValues: new Map() }, orgSecret: () => null, ...over });
		const injected = run({});
		expect(injected.env.YARD_HOSTING_DOMAINS).toBe("npsruntime.com,apps.example.com,yrd.sh");
		expect(byName(injected.vars).YARD_HOSTING_DOMAINS).toMatchObject({ source: { kind: "injected" }, status: "ok" });
		expect(run({ hostingDomain: null, hostingDomains: ["yrd.sh"] }).env.YARD_HOSTING_DOMAINS).toBe("yrd.sh");
		expect(run({ hostingDomain: null, hostingDomains: [] }).env.YARD_HOSTING_DOMAINS).toBeUndefined();
		expect(run({ hosts: [] }).env.YARD_HOSTING_DOMAINS).toBeUndefined();
	});

	test("every variable says where it comes from: databases, the app's defaults, layer rows by scope, and secrets nobody typed", () => {
		const workspace = [
			row({ id: "aen_all", name: "LOG_LEVEL", value: "warn" }),
			row({ id: "aen_key", repoId: "rep_1", appName: "api", name: "SECRET_ENCRYPTION_KEYS", secret: true }),
			row({ id: "aen_stripe", repoId: "rep_1", appName: "api", name: "STRIPE_SECRET_KEY", secret: true }),
			row({ id: "aen_other", repoId: "rep_1", appName: "web", name: "ONLY_WEB", value: "1" }),
			row({ id: "aen_repo", repoId: "rep_1", name: "REGION", value: "eu" }),
		];
		const project = [row({ id: "aen_proj", scope: "container", containerId: "ctr_1", repoId: "rep_1", appName: "api", name: "LOG_LEVEL", value: "debug" })];
		const out = renderEnv({ spec: apiApp, repoId: "rep_1", app: "api", hosts: hosts("api"), siblings, layers: { workspace, project, secretValues: new Map([["aen_key", "k1:c2VjcmV0"]]) }, orgSecret: () => null });
		const vars = byName(out.vars);
		expect(out.env).toMatchObject({ APP_URL: "https://web-internalize.apps.example.com", INTERNAL_WEB: "http://web-internalize:5173", DATABASE_URL: "postgres://app:pw@db-internalize:5432/db", REDIS_URL: "redis://redis-internalize:6379", SECRET_ENCRYPTION_KEYS: "k1:c2VjcmV0", SECRET_ENCRYPTION_ACTIVE_KEY_ID: "k1", LOG_LEVEL: "debug", REGION: "eu" });
		expect(out.env.ONLY_WEB).toBeUndefined();
		expect(vars.APP_URL!.source).toEqual({ kind: "link", app: "web" });
		expect(vars.DATABASE_URL).toMatchObject({ secret: true, source: { kind: "database", app: "db" }, status: "ok" });
		expect(vars.SEARCH_URL).toMatchObject({ value: "", source: { kind: "database", app: "search" }, status: "broken-link", detail: "no database app named search" });
		expect(vars.SECRET_ENCRYPTION_ACTIVE_KEY_ID!.source).toEqual({ kind: "spec" });
		expect(vars.SECRET_ENCRYPTION_KEYS).toMatchObject({ secret: true, source: { kind: "row", rowId: "aen_key", layer: "workspace", scope: "app" }, status: "ok" });
		expect(vars.REGION!.source).toEqual({ kind: "row", rowId: "aen_repo", layer: "workspace", scope: "repo" });
		// The project's value wins over the workspace's and the app's own default.
		expect(vars.LOG_LEVEL!.source).toEqual({ kind: "row", rowId: "aen_proj", layer: "project", scope: "app" });
		// A secret row with no sealed value is not in the env, and is listed as needing one.
		expect(out.env.STRIPE_SECRET_KEY).toBeUndefined();
		expect(vars.STRIPE_SECRET_KEY).toEqual({ name: "STRIPE_SECRET_KEY", value: "", raw: null, secret: true, source: { kind: "row", rowId: "aen_stripe", layer: "workspace", scope: "app" }, status: "needs-value", detail: "needs a value" });
		expect(vars.WEBHOOK_SECRET).toMatchObject({ value: "whsec_", secret: true, status: "needs-value", detail: "{{secret:WEBHOOK}}: no secret named WEBHOOK has a value" });
		expect(out.secretNames.sort()).toEqual(["DATABASE_URL", "REDIS_URL", "SECRET_ENCRYPTION_KEYS", "WEBHOOK_SECRET"]);
		expect(missingLine(out.vars)).toBe("missing: WEBHOOK_SECRET ({{secret:WEBHOOK}}: no secret named WEBHOOK has a value), SEARCH_URL (no database app named search), STRIPE_SECRET_KEY (needs a value)");
		expect(missingLine(out.vars.filter((v) => v.status === "ok"))).toBeNull();
	});

	test("a link to an app with no URL yet, and a database whose credentials come at its first start", () => {
		const noUrls = siblings.map((s) => ({ ...s, url: null, db: null }));
		const vars = byName(renderEnv({ spec: apiApp, repoId: "rep_1", app: "api", hosts: [], siblings: noUrls, layers: { workspace: [], project: [], secretValues: new Map() }, orgSecret: (name) => (name === "WEBHOOK" ? "abc" : null) }).vars);
		expect(vars.APP_URL).toMatchObject({ value: "", status: "broken-link", detail: "{{app.web.url}}: the app web has no URL (no domain yet, or no public port)" });
		expect(vars.INTERNAL_WEB).toMatchObject({ value: "http://web-internalize:5173", status: "ok" });
		expect(vars.DATABASE_URL).toMatchObject({ value: "", secret: true, source: { kind: "database", app: "db" }, status: "ok" });
		expect(vars.WEBHOOK_SECRET).toMatchObject({ value: "whsec_abc", secret: true, status: "ok" });
	});
});

describe("device links", () => {
	const metro = AppSpec.parse({
		kind: "service",
		start: "npx expo start --dev-client --port $PORT",
		ports: [{ name: "web", port: 8081, visibility: "link" }],
		deviceLinks: [{ label: "Development build", url: "exp+atlas://expo-development-client/?url={{app.metro.url|urlencode}}" }],
	});
	const siblings: SiblingInfo[] = [
		{ name: "metro", alias: "metro-mobile", url: "https://metro-k3j9xq2mwp.apps.example.com", kind: "service", engine: null, port: 8081, db: null },
		{ name: "backend/api", alias: "api-backend", url: "https://api-p7r2kd8nfz.apps.example.com", kind: "service", engine: null, port: 3000, db: null, qualified: true },
	];

	test("filled in with the URL-encoded Metro address once the app runs; none, and pending, before", () => {
		expect(renderDeviceLinks(metro, "metro", siblings, () => true)).toEqual({ links: [{ label: "Development build", url: "exp+atlas://expo-development-client/?url=https%3A%2F%2Fmetro-k3j9xq2mwp.apps.example.com" }], pending: false });
		expect(renderDeviceLinks(metro, "metro", siblings, () => false)).toEqual({ links: [], pending: true });
	});

	test("a link that names another app waits for it too; an app without links is never pending", () => {
		const spec = { ...metro, deviceLinks: [{ label: "API", url: "{{app.backend/api.url}}/health" }] };
		expect(renderDeviceLinks(spec, "metro", siblings, (ref) => ref === "metro")).toEqual({ links: [], pending: true });
		expect(renderDeviceLinks(spec, "metro", siblings, () => true).links).toEqual([{ label: "API", url: "https://api-p7r2kd8nfz.apps.example.com/health" }]);
		expect(renderDeviceLinks(AppSpec.parse({ kind: "service", start: "x", ports: [{ port: 1 }] }), "web", siblings, () => false)).toEqual({ links: [], pending: false });
	});

	test("javascript:, data: and file: links and secrets are refused when the config is saved", () => {
		for (const url of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "exp+atlas://x?token={{secret:API_TOKEN}}", "no-scheme-here"]) {
			expect(AppSpec.safeParse({ ...metro, deviceLinks: [{ label: "x", url }] }).success).toBe(false);
		}
		for (const url of ["exp+atlas://expo-development-client/?url={{app.metro.url|urlencode}}", "exps://u.expo.dev/abc", "https://expo.dev/@me/app", "{{app.metro.url}}/status", "myapp://open"]) {
			expect(AppSpec.safeParse({ ...metro, deviceLinks: [{ label: "x", url }] }).success).toBe(true);
		}
	});
});

describe("browserLinkNotes", () => {
	const sib = (visibility: "team" | "public"): SiblingInfo[] => [{ name: "api", alias: "api-x", url: "https://api-x.apps.example.com", visibility, kind: "service", engine: null, port: 3000, db: null }];
	const vars = (name: string, raw: string | null = "{{app.api.url}}/v1") => [{ name, value: "https://api-x.apps.example.com/v1", raw, secret: false, source: { kind: "link" as const, app: "api" }, status: "ok" as const, detail: null }];
	test("a team api behind a browser variable is flagged, a server variable is not", () => {
		expect(browserLinkNotes(vars("PUBLIC_API_URL"), sib("team"))[0]).toContain("sent to sign-in");
		expect(browserLinkNotes(vars("VITE_API"), sib("team"))).toHaveLength(1);
		expect(browserLinkNotes(vars("API_URL"), sib("team"))).toEqual([]);
	});
	test("a public api needs its own auth and CORS", () => {
		expect(browserLinkNotes(vars("NEXT_PUBLIC_API"), sib("public"))[0]).toContain("own auth and CORS");
	});
});
