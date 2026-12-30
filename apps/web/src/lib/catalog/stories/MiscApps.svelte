<script lang="ts">
	import { AppEnvList, AppProposalCard, AppRow, DbTableView, DomainOptionRow, EnvEditor, EnvironmentRow, LogView, type AppEnvListDraft, type AppProposalLayer, type AppProposalSecret, type AppProposalSpec, type DbTableItem, type EnvRow } from "@yard/shared/ui";
	import { DEMO_APP_ENV, DEMO_ENV, DEMO_LOGS, DEMO_ROWS, DEMO_TABLES } from "../apps-demo.ts";

	let {
		kind = "AppRow",
		layout = "card",
		appKind = "service",
		appState = "running",
		source = "workspace",
		busy = "",
		envIssues = 0,
		internal = false,
		readOnly = false,
		withUrls = true,
		error = "",
		domain = "yrd.sh",
		reach = "tunnel",
		selected = true,
		layer = "workspace",
		why = "apps/web/package.json runs vite dev; .env.example asks for DATABASE_URL",
		withEnv = false,
		showJson = false,
		logMode = "live",
		title = "atlas/web",
		query = "",
		editing = "none",
		saving = false,
		varCount = 6,
		dirty = false,
		invalid = false,
		envState = "running",
		branch = "feat/checkout",
		open = false,
		mobile = false,
	}: {
		kind?: string;
		layout?: string;
		appKind?: string;
		appState?: string;
		source?: string;
		busy?: string;
		envIssues?: number;
		internal?: boolean;
		readOnly?: boolean;
		withUrls?: boolean;
		error?: string;
		domain?: string;
		reach?: string;
		selected?: boolean;
		layer?: string;
		why?: string;
		withEnv?: boolean;
		showJson?: boolean;
		logMode?: string;
		title?: string;
		query?: string;
		editing?: string;
		saving?: boolean;
		varCount?: number;
		dirty?: boolean;
		invalid?: boolean;
		envState?: string;
		branch?: string;
		open?: boolean;
		/** Metro of a mobile app: a `link` address, device links, and the certificate-log warning. */
		mobile?: boolean;
	} = $props();

	let event = $state("");
	const say = (text: string) => () => (event = text);
	const noop = () => {};

	// AppRow
	const rowState = $derived(appState === "none" ? null : (appState as "running"));
	const urls = $derived(
		withUrls && appKind !== "database"
			? mobile
				? [{ port: "web", url: "https://metro-k3j9xq2mwp.preview.northport.dev", visibility: "link" as const }]
				: [{ port: "web", url: "https://web-bulk-select-atlas.preview.northport.dev", visibility: "team" as const }, { port: "docs", url: "https://docs-bulk-select-atlas.preview.northport.dev", visibility: "public" as const }]
			: undefined,
	);
	const detail = $derived(appKind === "database" ? "postgres 16, :5432" : appKind === "static" ? "publishes site/dist" : appKind === "dockerfile" ? "Dockerfile, :8080" : "apps/web/, bun run dev, :5173");

	// AppProposalCard
	const siblings = [{ name: "web", kind: "service" as const }, { name: "db", kind: "database" as const }, { name: "redis", kind: "database" as const }];
	const specs: Record<string, AppProposalSpec> = {
		service: { kind: "service", workdir: "apps/web", setup: "bun install", start: "bun run dev --host 0.0.0.0 --port 5173", ports: [{ name: "web", port: 5173 }], healthcheck: { path: "/" }, dependsOn: ["db"], databases: [{ app: "db", env: "DATABASE_URL" }] },
		database: { kind: "database", engine: "postgres", version: "16" },
		static: { kind: "static", build: "bun run build", publishDir: "dist", ports: [{ port: 8080, visibility: "public" }] },
		dockerfile: { kind: "dockerfile", file: "Dockerfile" },
	};
	const envSpec: AppProposalSpec = { kind: "service", workdir: "api", setup: "bun install", start: "bun run start", ports: [{ name: "api", port: 3000 }], healthcheck: { path: "/health" }, dependsOn: ["db", "redis"], databases: [{ app: "db", env: "DATABASE_URL" }, { app: "redis", env: "REDIS_URL" }], env: { APP_URL: "{{app.web.url}}", SECRET_ENCRYPTION_ACTIVE_KEY_ID: "k1", DOCS_URL: "{{app.docs.url}}/api" } };
	const envSecrets: AppProposalSecret[] = [
		{ name: "SECRET_ENCRYPTION_KEYS", generate: { bytes: 32, encoding: "base64", prefix: "k1:" }, why: "keyId:base64(32 bytes), read by api/src/env.ts" },
		{ name: "SESSION_SECRET", generate: { bytes: 32, encoding: "hex" }, own: true },
		{ name: "STRIPE_SECRET_KEY", why: "Billing does not start without it" },
	];
	let name = $state("web");
	let spec = $state<AppProposalSpec>(specs.service!);
	let secrets = $state<AppProposalSecret[]>(envSecrets);
	let pLayer = $state<AppProposalLayer>("workspace");
	$effect(() => {
		spec = withEnv ? envSpec : (specs[appKind] ?? specs.service!);
		name = withEnv ? "api" : appKind === "database" ? "db" : "web";
		pLayer = layer as AppProposalLayer;
	});
	const json = '{\n  "kind": "dockerfile",\n  "file": "Dockerfile",\n  "ports": [{ "port": 8787 }],\n  "env": { "LOG_LEVEL": "info" }\n}';

	// LogView
	let lines = $state(DEMO_LOGS.lines.map((line) => ({ ...line, stream: line.stream as "build" | "run" | "system" })));

	// DbTableView
	let table = $state<string | null>("public.users");
	let offset = $state(0);
	let sql = $state("");
	$effect(() => {
		sql = query;
	});

	// AppEnvList
	let draft = $state<AppEnvListDraft | null>(null);
	const draftFor = (name: string | null): AppEnvListDraft => {
		const found = DEMO_APP_ENV.vars.find((v) => v.name === name);
		return name === null ? { name: "", value: "", secret: false, isNew: true } : { name, value: found?.secret ? "" : (found?.raw ?? found?.value ?? ""), secret: found?.secret ?? false, isNew: false };
	};
	$effect(() => {
		draft = editing === "new" ? draftFor(null) : editing === "existing" ? { name: "DOCS_URL", value: "{{app.web.url}}/docs", secret: false, isNew: false } : null;
	});

	// EnvEditor
	let env = $state<EnvRow[]>([]);
	$effect(() => {
		env = invalid
			? [{ name: "LOG_LEVEL", value: "info", secret: false, set: true, repo: null, app: null }, { name: "1BAD", value: "x", secret: false, set: true, repo: null, app: null }]
			: DEMO_ENV.entries.map((entry) => ({ ...entry }));
	});
</script>

{#if kind === "AppRow"}
	<div class={layout === "line" ? "flex max-w-[1000px] flex-col rounded-(--r-3) border border-line bg-(--panel)" : "flex max-w-[720px] flex-col"}>
		<AppRow
			layout={layout as "card"}
			name="web"
			repo="atlas"
			kind={appKind as "service"}
			{detail}
			summary={appKind === "database" ? "Database, Postgres 16" : "Service, port 5173"}
			state={rowState}
			missing={appState === "none" ? ["apps/web"] : undefined}
			error={appState === "error" ? error || "error: Cannot find module './jobs/index.ts'\n  exited with code 1 after 2s" : undefined}
			source={source as "workspace"}
			busy={(busy || undefined) as "restart"}
			{envIssues}
			{internal}
			{readOnly}
			{urls}
			onenv={envIssues ? say("environment of web") : undefined}
			onstart={say("start web")}
			onstop={say("stop web")}
			onrestart={say("restart web")}
			onlogs={say("logs web")}
			onreset={say("reset web")}
			onedit={say("edit web")}
			onpromote={source === "project" ? say("promote web") : undefined}
			onbrowse={appKind === "database" ? say("browse db") : undefined}
			ondevice={mobile ? say("open on a device") : undefined}
			onrotatelink={mobile ? say("new link") : undefined}
			linkWarning={mobile ? "metro-k3j9xq2mwp.preview.northport.dev is listed publicly in certificate logs; use the yrd.sh name or a wildcard certificate." : null}
		/>
	</div>
{:else if kind === "DomainOptionRow"}
	<div role="radiogroup" aria-label="Domain for this workspace's apps" class="flex max-w-[1000px] flex-col divide-y divide-line overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		<DomainOptionRow {domain} runner="runner-1" reach={reach as "tunnel"} proxiedBy={reach === "tunnel" ? "runner-1" : undefined} {selected} onselect={say(`select ${domain}`)} />
	</div>
{:else if kind === "EnvironmentRow"}
	<div class="flex max-w-[1000px] flex-col divide-y divide-line overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		<EnvironmentRow
			name="Staging"
			slug="staging"
			sources={[{ repo: "atlas", branch: branch || "main", base: !branch || branch === "main", gone: envState === "gone" }, { repo: "atlas-api", branch: "main", base: true, gone: false }]}
			running={envState === "running" ? 3 : envState === "partly" ? 1 : 0}
			total={envState === "new" ? 0 : 3}
			{open}
			{readOnly}
			busy={busy === "start" || busy === "stop" ? busy : null}
			ontoggle={say("toggle staging")}
			onstart={say("start staging")}
			onstop={say("stop staging")}
			onmenu={say("menu staging")}
		>
			<div class="flex flex-col divide-y divide-line">
				<AppRow layout="line" name="web" repo="atlas" kind="service" summary="Service, port 5173" detail="apps/web: bun run dev" state={envState === "running" || envState === "partly" ? "running" : "stopped"} source="workspace" urls={[{ port: "web", url: "https://web-staging-useyard.apps.example.com", visibility: "team", href: "#" }]} {readOnly} />
				<AppRow layout="line" name="db" repo="atlas" kind="database" summary="Database, Postgres 16" detail="postgres:16" state={envState === "running" ? "running" : "stopped"} source="workspace" internal {readOnly} />
			</div>
		</EnvironmentRow>
		<EnvironmentRow name="QA" slug="qa" sources={[{ repo: "atlas", branch: "main", base: true, gone: false }]} running={0} total={0} {readOnly} ontoggle={say("toggle qa")} onstart={say("start qa")} onmenu={say("menu qa")} />
	</div>
{:else if kind === "AppProposalCard"}
	<div class="max-w-[560px]">
		<AppProposalCard
			{name}
			repo="atlas"
			{spec}
			secrets={withEnv ? secrets : undefined}
			{why}
			state={appState as "proposed"}
			error={appState === "error" ? error || "Give the app at least one http port." : undefined}
			siblings={siblings}
			layer={pLayer}
			projectName="Bulk select"
			json={showJson ? json : undefined}
			{readOnly}
			savedText={appState === "saved" ? "Saved to the workspace: every project of it sees the app." : undefined}
			onname={(value) => (name = value)}
			onchange={(next) => (spec = next)}
			onsecrets={(next) => (secrets = next)}
			onlayer={(next) => (pLayer = next)}
			onjson={say("edit as json")}
			onconfirm={say(`confirm ${name}`)}
			onskip={say(`skip ${name}`)}
			onopen={say("open apps")}
			onreopen={say(`change ${name}`)}
		/>
	</div>
{:else if kind === "LogView"}
	<LogView
		class="h-[320px] rounded-(--r-3)"
		{title}
		lines={logMode === "live" || logMode === "backlog" ? lines : []}
		live={logMode === "live"}
		loading={logMode === "loading"}
		error={logMode === "error" ? error || "The computer these apps run on is offline." : undefined}
		oncopy={say("copy logs")}
		onclear={() => (lines = [])}
		onclose={say("close logs")}
	/>
{:else if kind === "DbTableView"}
	<DbTableView
		class="h-[380px] overflow-hidden rounded-(--r-3) border border-line"
		tables={DEMO_TABLES.tables}
		selected={error ? null : table}
		rows={error ? null : table ? DEMO_ROWS : { columns: ["count"], rows: [["128"]], truncated: false }}
		{error}
		{offset}
		limit={8}
		query={sql}
		onselect={(t: DbTableItem) => ((table = `${t.schema}.${t.name}`), (offset = 0))}
		onpage={(next) => (offset = next)}
		onquerychange={(value) => (sql = value)}
		onrun={() => (table = null)}
	/>
{:else if kind === "AppEnvList"}
	<div class="max-w-[560px]">
		<AppEnvList
			vars={varCount === 0 ? [] : DEMO_APP_ENV.vars.slice(0, varCount)}
			layer={layer as "workspace"}
			siblings={["web", "worker"]}
			{readOnly}
			{saving}
			error={error || undefined}
			{draft}
			onedit={(n) => (draft = draftFor(n))}
			ondraft={(patch) => draft && (draft = { ...draft, ...patch })}
			onlink={(app) => draft && (draft = { ...draft, value: `${draft.value}{{app.${app}.url}}` })}
			onsave={() => ((draft = null), say("save value")())}
			oncancel={() => (draft = null)}
			onremove={(n) => say(`remove ${n}`)()}
		/>
	</div>
{:else}
	<!-- 860: a row with "Needs a value" also fits its remove button on the line. -->
	<div class="w-full max-w-[860px]">
		<EnvEditor
			entries={env}
			repos={["atlas", "design-system"]}
			apps={[{ repo: "atlas", name: "web" }, { repo: "atlas", name: "api" }, { repo: "atlas", name: "db" }]}
			{readOnly}
			dirty={dirty || invalid}
			onchange={(entries) => (env = entries)}
			onsave={say("save env")}
			onopenapp={(repo, app) => say(`open ${repo}/${app} environment`)()}
		/>
	</div>
{/if}
{#if event}<p class="m-0 mt-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-catalog-event>last: {event}</p>{/if}
