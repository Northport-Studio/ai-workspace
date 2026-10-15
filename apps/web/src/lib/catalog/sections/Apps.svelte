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









