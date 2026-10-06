<script lang="ts">
	import { AppRow, DbTableView, EnvEditor, LogView, type DbTableItem, type EnvRow } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";
	import { DEMO_ENV, DEMO_LOGS, DEMO_ROWS, DEMO_TABLES } from "../apps-demo.ts";

	let event = $state("");
	const say = (text: string) => () => (event = text);

	let logLines = $state(DEMO_LOGS.lines.map((line) => ({ ...line, stream: line.stream as "build" | "run" | "system" })));
	let table = $state<string | null>("public.users");
	let offset = $state(0);
	let query = $state("");
	let env = $state<EnvRow[]>(DEMO_ENV.entries.map((entry) => ({ ...entry })));
	const envDirty = $derived(JSON.stringify(env) !== JSON.stringify(DEMO_ENV.entries));
</script>

{#if event}<p class="m-0 font-mono text-[11.5px] text-fg-4" data-catalog-event>last: {event}</p>{/if}

<Demo name="AppRow" note="running with a team URL and a public one; building; a database; failed; not on this branch; a project app; a viewer's row" surface="paper" column>
	<div class="flex max-w-[720px] flex-col gap-[10px]">
		<AppRow name="api" repo="atlas" kind="service" detail="apps/api/ · bun run start · :8787 :8788" state="running" source="workspace" overrides="org" urls={[{ port: "api", url: "https://api-api-bulk-select-atlas.preview.northport.dev", visibility: "team" }, { port: "docs", url: "https://api-docs-bulk-select-atlas.preview.northport.dev", visibility: "public" }]} onstop={say("stop api")} onrestart={say("restart api")} onlogs={say("logs api")} onreset={say("reset api")} onedit={say("edit api")} active="logs" />
		<AppRow name="web" repo="atlas" kind="service" detail="apps/web/ · bun run preview --port 3000 · :3000" state="building" source="workspace" onstop={say("stop web")} onlogs={say("logs web")} onedit={say("edit web")} />
		<AppRow name="db" repo="atlas" kind="database" detail="postgres 16 · :5432" state="running" source="org" onstop={say("stop db")} onrestart={say("restart db")} onlogs={say("logs db")} onbrowse={say("browse db")} onreset={say("reset db")} onedit={say("edit db")} />
		<AppRow name="worker" repo="atlas" kind="service" detail="apps/worker/ · bun run worker" state="error" error={"error: Cannot find module './jobs/index.ts' from '/app/apps/worker/src/main.ts'\n  exited with code 1 after 2s"} source="project" busy="restart" onstart={say("start worker")} onrestart={say("restart worker")} onlogs={say("logs worker")} onedit={say("edit worker")} onpromote={say("promote worker")} />
		<AppRow name="emails" repo="atlas" kind="service" detail="apps/emails/ · bun run dev · :3030" state={null} missing={["apps/emails"]} source="workspace" onstart={say("start emails")} onlogs={say("logs emails")} onedit={say("edit emails")} />
		<AppRow name="docs" repo="atlas" kind="static" detail="publishes site/dist" state="stopped" source="project" busy="promote" onstart={say("start docs")} onlogs={say("logs docs")} onedit={say("edit docs")} onpromote={say("promote docs")} />
		<AppRow name="web" repo="design-system" kind="dockerfile" detail="Dockerfile · :8080" state="running" source="workspace" readOnly urls={[{ port: "web", url: "https://web-bulk-select-design-system.preview.northport.dev", visibility: "team" }]} />
	</div>
</Demo>

<Demo name="LogView" note="a build and the first requests, live; reading the backlog; failed to read" surface="paper" column>
	<div class="grid gap-[12px] lg:grid-cols-[2fr_1fr]">
		<LogView class="h-[300px] rounded-[10px]" title="atlas/web" lines={logLines} live oncopy={say("copy logs")} onclear={() => (logLines = [])} onclose={say("close logs")} />
		<div class="flex flex-col gap-[12px]">
			<LogView class="h-[144px] rounded-[10px]" title="atlas/api" lines={[]} loading />
			<LogView class="h-[144px] rounded-[10px]" title="atlas/db" lines={[]} error="The hoster is offline." />
		</div>
	</div>
</Demo>

<Demo name="DbTableView" note="tables, a page of rows (with NULLs), the read-only query box; a refused query" surface="paper" column>
	<div class="flex flex-col gap-[12px]">
		<DbTableView
			class="h-[380px] overflow-hidden rounded-[10px] border border-paper-line-2"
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
		<DbTableView class="h-[240px] overflow-hidden rounded-[10px] border border-paper-line-2" tables={DEMO_TABLES.tables} selected={null} rows={null} error="Refused: the query writes (drop). Queries are read only." query="drop table users" onselect={() => {}} onpage={() => {}} onquerychange={() => {}} onrun={() => {}} />
	</div>
</Demo>

<Demo name="EnvEditor" note="a value, a secret that is set (masked), a scoped value; edit to see Save; a viewer's list" surface="paper" column>
	<div class="flex max-w-[760px] flex-col gap-[18px]">
		<EnvEditor entries={env} repos={["atlas", "design-system"]} apps={[{ repo: "atlas", name: "web" }, { repo: "atlas", name: "api" }, { repo: "atlas", name: "db" }]} dirty={envDirty} onchange={(entries) => (env = entries)} onsave={say("save env")} />
		<EnvEditor entries={[{ name: "LOG_LEVEL", value: "info", secret: false, set: true, repo: null, app: null }, { name: "1BAD", value: "x", secret: false, set: true, repo: null, app: null }]} dirty onchange={() => {}} onsave={() => {}} />
		<EnvEditor entries={DEMO_ENV.entries} readOnly onchange={() => {}} onsave={() => {}} />
	</div>
</Demo>
