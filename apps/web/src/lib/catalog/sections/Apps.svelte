<script lang="ts">
	import { AppEnvList, AppProposalCard, AppRow, DbTableView, DomainOptionRow, EnvEditor, LogView, type AppEnvListDraft, type AppProposalLayer, type AppProposalSecret, type AppProposalSpec, type DbTableItem, type EnvRow } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";
	import { DEMO_APP_ENV, DEMO_ENV, DEMO_LOGS, DEMO_ROWS, DEMO_TABLES } from "../apps-demo.ts";

	let event = $state("");
	let domain = $state("yrd.sh");
	const say = (text: string) => () => (event = text);

	let logLines = $state(DEMO_LOGS.lines.map((line) => ({ ...line, stream: line.stream as "build" | "run" | "system" })));
	let table = $state<string | null>("public.users");
	let offset = $state(0);
	let query = $state("");
	let env = $state<EnvRow[]>(DEMO_ENV.entries.map((entry) => ({ ...entry })));
	const envDirty = $derived(JSON.stringify(env) !== JSON.stringify(DEMO_ENV.entries));

	// One app's Environment: try Set and Change; a save here only closes the row.
	let envDraft = $state<AppEnvListDraft | null>(null);
	const editEnv = (name: string | null) => {
		const found = DEMO_APP_ENV.vars.find((v) => v.name === name);
		envDraft = name === null ? { name: "", value: "", secret: false, isNew: true } : { name, value: found?.secret ? "" : (found?.raw ?? found?.value ?? ""), secret: found?.secret ?? false, isNew: false };
	};

	// An app card as the agent proposed it; edits here go nowhere.
	let proposalName = $state("web");
	let proposal = $state<AppProposalSpec>({ kind: "service", workdir: "apps/web", setup: "bun install", start: "bun run dev --host 0.0.0.0 --port 5173", ports: [{ name: "web", port: 5173 }], healthcheck: { path: "/" }, dependsOn: ["db"], databases: [{ app: "db", env: "DATABASE_URL" }] });
	let proposalLayer = $state<AppProposalLayer>("project");
	const database: AppProposalSpec = { kind: "database", engine: "postgres", version: "16" };
	const siblings = [{ name: "web", kind: "service" as const }, { name: "db", kind: "database" as const }];
	// An API as proposed for a real codebase: links to its siblings, bound databases, a generated key and one to type.
	const apiSiblings = [{ name: "web", kind: "service" as const }, { name: "api", kind: "service" as const }, { name: "db", kind: "database" as const }, { name: "redis", kind: "database" as const }];
	let apiProposal = $state<AppProposalSpec>({ kind: "service", workdir: "api", setup: "bun install", start: "bun run start", ports: [{ name: "api", port: 3000 }], healthcheck: { path: "/health" }, dependsOn: ["db", "redis"], databases: [{ app: "db", env: "DATABASE_URL" }, { app: "redis", env: "REDIS_URL" }], env: { APP_URL: "{{app.web.url}}", SECRET_ENCRYPTION_ACTIVE_KEY_ID: "k1", DOCS_URL: "{{app.docs.url}}/api" } });
	let apiSecrets = $state<AppProposalSecret[]>([
		{ name: "SECRET_ENCRYPTION_KEYS", generate: { bytes: 32, encoding: "base64", prefix: "k1:" }, why: "keyId:base64(32 bytes), read by api/src/env.ts" },
		{ name: "SESSION_SECRET", generate: { bytes: 32, encoding: "hex" }, own: true },
		{ name: "STRIPE_SECRET_KEY", why: "Billing does not start without it" },
	]);
</script>

{#if event}<p class="m-0 font-mono text-small text-fg-muted" data-catalog-event>last: {event}</p>{/if}

<Demo name="AppRow" note="running with a team URL and a public one; building; a database; failed; not on this branch; a project app; a viewer's row" surface="paper" column>
	<div class="flex max-w-[720px] flex-col gap-[10px]">
		<AppRow name="api" repo="atlas" kind="service" detail="apps/api/, bun run start, :8787 :8788" state="running" source="workspace" overrides="org" urls={[{ port: "api", url: "https://api-api-bulk-select-atlas.preview.northport.dev", visibility: "team" }, { port: "docs", url: "https://api-docs-bulk-select-atlas.preview.northport.dev", visibility: "public" }]} onstop={say("stop api")} onrestart={say("restart api")} onlogs={say("logs api")} onreset={say("reset api")} onedit={say("edit api")} active="logs" />
		<AppRow name="web" repo="atlas" kind="service" detail="apps/web/, bun run preview --port 3000, :3000" state="building" source="workspace" envIssues={2} onenv={say("environment of web")} onstop={say("stop web")} onlogs={say("logs web")} onedit={say("edit web")} />
		<AppRow name="db" repo="atlas" kind="database" detail="postgres 16, :5432" state="running" source="org" onstop={say("stop db")} onrestart={say("restart db")} onlogs={say("logs db")} onbrowse={say("browse db")} onreset={say("reset db")} onedit={say("edit db")} />
		<AppRow name="worker" repo="atlas" kind="service" detail="apps/worker/, bun run worker" state="error" error={"error: Cannot find module './jobs/index.ts' from '/app/apps/worker/src/main.ts'\n  exited with code 1 after 2s"} source="project" busy="restart" onstart={say("start worker")} onrestart={say("restart worker")} onlogs={say("logs worker")} onedit={say("edit worker")} onpromote={say("promote worker")} />
		<AppRow name="emails" repo="atlas" kind="service" detail="apps/emails/, bun run dev, :3030" state={null} missing={["apps/emails"]} source="workspace" onstart={say("start emails")} onlogs={say("logs emails")} onedit={say("edit emails")} />
		<AppRow name="docs" repo="atlas" kind="static" detail="publishes site/dist" state="stopped" source="project" busy="promote" onstart={say("start docs")} onlogs={say("logs docs")} onedit={say("edit docs")} onpromote={say("promote docs")} />
		<AppRow name="web" repo="design-system" kind="dockerfile" detail="Dockerfile, :8080" state="running" source="workspace" readOnly urls={[{ port: "web", url: "https://web-bulk-select-design-system.preview.northport.dev", visibility: "team" }]} />
	</div>
</Demo>

<Demo name="AppRow" note="as rows of a list (the workspace's Apps page): running with its address; a database, internal only; stopped; failed; a project's preview, read only" surface="paper" column>
	<div class="flex max-w-[1000px] flex-col divide-y divide-line rounded-panel border border-line bg-surface" data-demo="app-lines">
		<AppRow layout="line" name="web" repo="ai-workspace" kind="service" summary="Service, port 5173" detail="apps/web: bun run dev" state="running" source="workspace" urls={[{ port: "web", url: "https://web-useyard.apps.example.com", visibility: "team" }]} onstop={say("stop web")} onrestart={say("restart web")} onlogs={say("logs web")} onreset={say("reset web")} onedit={say("edit web")} onremove={say("remove web")} />
		<AppRow layout="line" name="db" repo="ai-workspace" kind="database" summary="Database, Postgres 16" detail="postgres:16" state="running" source="workspace" onstop={say("stop db")} onlogs={say("logs db")} onedit={say("edit db")} />
		<AppRow layout="line" name="api" repo="ai-workspace" kind="service" summary="Service, port 8787" detail="apps/api: bun run start" state="stopped" source="workspace" envIssues={1} onenv={say("environment of api")} urls={[{ port: "api", url: "https://api-useyard.apps.example.com", visibility: "team" }]} onstart={say("start api")} onlogs={say("logs api")} onedit={say("edit api")} />
		<AppRow layout="line" name="worker" repo="ai-workspace" kind="service" summary="Service" detail="apps/worker: bun run worker" internal state="error" error="error: Cannot find module './jobs/index.ts'" source="workspace" onstart={say("start worker")} onlogs={say("logs worker")} />
		<AppRow layout="line" name="Rework the docked chat panel" href="#project" repo="ai-workspace" kind="service" summary="Its branch, web only" state="running" source="workspace" readOnly urls={[{ port: "web", url: "https://web-docked-chat-ai-workspace.apps.example.com", visibility: "public" }]} />
	</div>
</Demo>

<Demo name="DomainOptionRow" note="the domains a workspace's apps can be served under: the edge's, which another runner proxies, chosen; the hosting runner's own" surface="paper" column>
	<div role="radiogroup" aria-label="Domain for this workspace's apps" class="flex max-w-[1000px] flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface">
		<DomainOptionRow domain="yrd.sh" runner="runner-1" reach="tunnel" proxiedBy="runner-1" selected={domain === "yrd.sh"} onselect={() => (domain = "yrd.sh")} />
		<DomainOptionRow domain="apps.example.com" runner="runner-2" reach="direct" selected={domain === "apps.example.com"} onselect={() => (domain = "apps.example.com")} />
	</div>
</Demo>

<Demo name="AppProposalCard" note="an app the agent proposed, editable (try the fields); a database; saving; saved; skipped; refused by the API; Edit as JSON; a viewer's card" surface="paper" column>
	<div class="grid max-w-[1120px] gap-[12px] lg:grid-cols-2">
		<AppProposalCard
			name={proposalName}
			repo="atlas"
			spec={proposal}
			why="apps/web/package.json runs vite dev; .env.example asks for DATABASE_URL"
			state="proposed"
			{siblings}
			layer={proposalLayer}
			projectName="Bulk select"
			onname={(value) => (proposalName = value)}
			onchange={(spec) => (proposal = spec)}
			onlayer={(layer) => (proposalLayer = layer)}
			onjson={say("edit as json")}
			onconfirm={say(`confirm ${proposalName} to ${proposalLayer}`)}
			onskip={say("skip web")}
		/>
		<div class="flex flex-col gap-[12px]">
			<AppProposalCard name="db" repo="atlas" spec={database} why="docker-compose.yml has postgres:16" state="proposed" {siblings} layer="workspace" onconfirm={say("confirm db")} onskip={say("skip db")} />
			<AppProposalCard name="db" repo="atlas" spec={database} state="saving" {siblings} layer="workspace" />
			<AppProposalCard name="web" repo="atlas" spec={proposal} state="saved" layer="workspace" savedText="Saved to the workspace as web: every project of it sees the app." onopen={say("open apps")} onreopen={say("change web")} />
			<AppProposalCard name="worker" repo="atlas" spec={{ kind: "service", start: "bun run worker" }} state="skipped" layer="workspace" onreopen={say("set up worker")} />
		</div>
		<AppProposalCard name="docs" repo="atlas" spec={{ kind: "static", build: "bun run build", publishDir: "dist", ports: [{ port: 8080, visibility: "public" }] }} state="error" error="Give the app at least one http port." layer="workspace" onconfirm={say("confirm docs")} onskip={say("skip docs")} />
		<AppProposalCard name="api" repo="atlas" spec={{ kind: "dockerfile", file: "Dockerfile" }} state="proposed" layer="workspace" json={'{\n  "kind": "dockerfile",\n  "file": "Dockerfile",\n  "ports": [{ "port": 8787 }],\n  "env": { "LOG_LEVEL": "info" }\n}'} onjson={say("back to the form")} />
		<AppProposalCard name="web" repo="atlas" spec={proposal} why="apps/web/package.json runs vite dev" state="proposed" {siblings} layer="project" projectName="Bulk select" readOnly />
	</div>
</Demo>

<Demo name="AppProposalCard" note="with env and secrets: values that link to a sibling app (and one that names an app that is not there), a key generated on save, one switched to pasting your own, one only a person has; the same for a viewer" surface="paper" column>
	<div class="grid max-w-[1120px] gap-[12px] lg:grid-cols-2" data-demo="app-proposal-env">
		<AppProposalCard name="api" repo="internalize" spec={apiProposal} secrets={apiSecrets} why="api/src/env.ts needs DATABASE_URL, REDIS_URL and an encryption key" state="proposed" siblings={apiSiblings} layer="workspace" onchange={(spec) => (apiProposal = spec)} onsecrets={(secrets) => (apiSecrets = secrets)} onjson={say("edit as json")} onconfirm={say("confirm api")} onskip={say("skip api")} />
		<AppProposalCard name="web" repo="internalize" spec={{ kind: "service", workdir: "web", setup: "bun install", start: "bun run dev --host 0.0.0.0 --port 5173", ports: [{ name: "web", port: 5173 }], dependsOn: ["api"], env: { PUBLIC_API_URL: "{{app.api.url}}/api/v1" } }} secrets={[{ name: "SENTRY_AUTH_TOKEN" }]} why="web/.env.example sets PUBLIC_API_URL" state="proposed" siblings={apiSiblings} layer="workspace" readOnly />
	</div>
</Demo>

<Demo name="LogView" note="a build and the first requests, live; reading the backlog; failed to read" surface="paper" column>
	<div class="grid gap-[12px] lg:grid-cols-[2fr_1fr]">
		<LogView class="h-[300px] rounded-panel" title="atlas/web" lines={logLines} live oncopy={say("copy logs")} onclear={() => (logLines = [])} onclose={say("close logs")} />
		<div class="flex flex-col gap-[12px]">
			<LogView class="h-[144px] rounded-panel" title="atlas/api" lines={[]} loading />
			<LogView class="h-[144px] rounded-panel" title="atlas/db" lines={[]} error="The runner these apps run on is offline." />
		</div>
	</div>
</Demo>

<Demo name="DbTableView" note="tables, a page of rows (with NULLs), the read-only query box; a refused query" surface="paper" column>
	<div class="flex flex-col gap-[12px]">
		<DbTableView
			class="h-[380px] overflow-hidden rounded-panel border border-line"
			tables={DEMO_TABLES.tables}
			selected={table}
			rows={table ? DEMO_ROWS : { columns: ["count"], rows: [["128"]], truncated: false }}
			{offset}
			limit={8}
			{query}
			onselect={(t: DbTableItem) => ((table = `${t.schema}.${t.name}`), (offset = 0))}
			onpage={(next) => (offset = next)}
			onquerychange={(sql) => (query = sql)}
			onrun={() => (table = null)}
		/>
		<DbTableView class="h-[240px] overflow-hidden rounded-panel border border-line" tables={DEMO_TABLES.tables} selected={null} rows={null} error="Refused: the query writes (drop). Queries are read only." query="drop table users" onselect={() => {}} onpage={() => {}} onquerychange={() => {}} onrun={() => {}} />
	</div>
</Demo>

<Demo name="AppEnvList" note="everything one app runs with, grouped by where it comes from, what needs attention first (try Set and Change); a row being edited with a link to another app; a viewer's list" surface="paper" column>
	<div class="grid max-w-[1120px] gap-[18px] lg:grid-cols-2" data-demo="app-env-list">
		<AppEnvList vars={DEMO_APP_ENV.vars} layer="workspace" siblings={["web"]} draft={envDraft} onedit={editEnv} ondraft={(patch) => envDraft && (envDraft = { ...envDraft, ...patch })} onlink={(app) => envDraft && (envDraft = { ...envDraft, value: `${envDraft.value}{{app.${app}.url}}` })} onsave={() => ((envDraft = null), say("save value")())} oncancel={() => (envDraft = null)} onremove={(name) => say(`remove ${name}`)()} />
		<div class="flex flex-col gap-[18px]">
			<AppEnvList vars={DEMO_APP_ENV.vars.slice(0, 2)} layer="project" siblings={["web", "worker"]} draft={{ name: "DOCS_URL", value: "{{app.web.url}}/docs", secret: false, isNew: false }} error="Names use letters, digits and _, and do not start with a digit." />
			<AppEnvList vars={DEMO_APP_ENV.vars.slice(0, 5)} layer="workspace" readOnly />
			<AppEnvList vars={[]} layer="workspace" draft={{ name: "", value: "", secret: true, isNew: true }} saving />
		</div>
	</div>
</Demo>

<Demo name="EnvEditor" note="grouped by what a value applies to: all apps, a repository, one app (with a way to that app's own Environment); a secret that is set (masked) and one that needs a value; edit to see Save; a viewer's list" surface="paper" column>
	<div class="flex max-w-[760px] flex-col gap-[18px]">
		<EnvEditor entries={env} repos={["atlas", "design-system"]} apps={[{ repo: "atlas", name: "web" }, { repo: "atlas", name: "api" }, { repo: "atlas", name: "db" }]} dirty={envDirty} onchange={(entries) => (env = entries)} onsave={say("save env")} onopenapp={(repo, app) => say(`open ${repo}/${app} environment`)()} />
		<EnvEditor entries={[{ name: "LOG_LEVEL", value: "info", secret: false, set: true, repo: null, app: null }, { name: "1BAD", value: "x", secret: false, set: true, repo: null, app: null }]} dirty onchange={() => {}} onsave={() => {}} />
		<EnvEditor entries={DEMO_ENV.entries} readOnly onchange={() => {}} onsave={() => {}} />
	</div>
</Demo>
