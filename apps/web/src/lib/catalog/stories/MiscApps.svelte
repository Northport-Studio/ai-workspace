<script lang="ts">
	import { AppEnvList, AppRow, DbTableView, EnvEditor, LogView, type AppEnvListDraft, type DbTableItem, type EnvRow } from "@yard/shared/ui";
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
		logMode = "live",
		title = "atlas/web",
		query = "",
		editing = "none",
		saving = false,
		varCount = 6,
		dirty = false,
		invalid = false,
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
		logMode?: string;
		title?: string;
		query?: string;
		editing?: string;
		saving?: boolean;
		varCount?: number;
		dirty?: boolean;
		invalid?: boolean;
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
