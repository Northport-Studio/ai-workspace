<!--
	The selected hosted app (A72): Pane's `.p-deploy` beside the apps list with its status, address, why it crashed,
	where it runs, who can open it and what happens to its saves; Restart, Start, Stop, Deploy again and Move; then
	its logs (its own lines, the proxy's, or its starts) with follow, a filter and Download. Stateless: the page
	passes `HostedAppsState`'s app and `AppLogsState`'s fields. `href` opens the app's own page (A71).
	On a phone the page draws the same body in a BottomSheet (`sheet`: no aside, no head).
-->
<script lang="ts">
	import type { AppDeployEntry, AppLogEntry, HostedApp } from "@yard/shared/contract";
	import { Alert, Button, Icon, KeyValue } from "@yard/shared/ui";
	import AppLogs from "./AppLogs.svelte";
	import type { AppLogView } from "./app-logs.svelte.ts";
	import { ACCESS_WORDS, PERSISTENCE_WORDS, STATUS_LOOK, uptimeText } from "./hosted.ts";

	interface Props {
		app: HostedApp;
		busy?: boolean;
		view: AppLogView;
		lines: readonly AppLogEntry[];
		deploys: readonly AppDeployEntry[];
		online?: boolean;
		loading?: boolean;
		error?: string | null;
		follow: boolean;
		query: string;
		/** Another runner with hosting exists, so Move has somewhere to go. */
		canMove?: boolean;
		/** The app's own page (Overview, Logs, Config, Ports, Data). */
		href?: string;
		/** Drawn inside a BottomSheet on a phone: the body only. */
		sheet?: boolean;
		onview: (view: AppLogView) => void;
		onfollow: (on: boolean) => void;
		onquery: (q: string) => void;
		ondownload: () => void;
		onrestart: () => void;
		onwake: () => void;
		onstop: () => void;
		onredeploy: () => void;
		onmove: () => void;
		onclose: () => void;
	}

	let p: Props = $props();

	const look = $derived(STATUS_LOOK[p.app.status]);
	const asleep = $derived(p.app.status === "stopped" || p.app.status === "waiting");
	const rows = $derived([
		{ key: "Runs on", value: p.app.runsOn ? `${p.app.runsOn.name}${p.app.runsOn.online ? "" : " (offline)"}` : "No runner" },
		{ key: "Access", value: ACCESS_WORDS[p.app.access] },
		{ key: "Saves", value: PERSISTENCE_WORDS[p.app.persistence] },
		{ key: "Uptime", value: uptimeText(p.app) },
		{ key: "Stops", value: p.app.stopAfterDays ? `after ${p.app.stopAfterDays} idle ${p.app.stopAfterDays === 1 ? "day" : "days"}` : "never" },
	]);
</script>

{#snippet body()}
	<div class="p-deploy-body body">
		{#if p.sheet}
			<span class="p-c3 sub {look.tone}"><Icon name={look.icon} size="sm" class={look.spin ? "spin" : ""} />{look.label}</span>
		{/if}
		{#if p.app.url}
			<a class="p-link p-mono addr" href={p.app.url} target="_blank" rel="noreferrer">{p.app.url.replace(/^https?:\/\//, "")}<Icon name="external-link" size="sm" /></a>
		{/if}
		{#if p.app.status === "crashing" && p.app.error}
			<Alert tone="danger" title="It stopped with an error">{p.app.error}</Alert>
		{:else if p.app.status === "waiting"}
			<Alert tone="info" title="Waiting for its runner">It starts when {p.app.runsOn?.name ?? "its runner"} is online with hosting on.</Alert>
		{/if}

		<div class="p-hstack gap-2 wrap" data-app-actions>
			{#if asleep}
				<Button variant="primary" size="sm" icon="play" disabled={p.busy} onclick={p.onwake} data-app-wake>Start</Button>
			{:else}
				<Button variant="secondary" size="sm" icon="rotate-cw" disabled={p.busy} onclick={p.onrestart} data-app-restart>Restart</Button>
				<Button variant="ghost" size="sm" icon="circle-pause" disabled={p.busy} onclick={p.onstop}>Stop</Button>
			{/if}
			<Button variant="ghost" size="sm" icon="rocket" disabled={p.busy} onclick={p.onredeploy}>Deploy again</Button>
			<Button variant="ghost" size="sm" icon="arrow-right-left" disabled={p.busy || !p.canMove} onclick={p.onmove} data-app-move>Move…</Button>
			{#if p.href}<Button variant="ghost" size="sm" icon="arrow-up-right" href={p.href} data-app-open-page>Open page</Button>{/if}
		</div>

		<KeyValue {rows} keyWidth={96} />

		<AppLogs view={p.view} lines={p.lines} deploys={p.deploys} online={p.online} loading={p.loading} error={p.error} follow={p.follow} query={p.query} onview={p.onview} onfollow={p.onfollow} onquery={p.onquery} ondownload={p.ondownload} />
	</div>
{/snippet}

{#if p.sheet}
	<div class="sheet" data-app-panel={p.app.id}>{@render body()}</div>
{:else}
	<aside class="p-deploy" aria-label={p.app.title} data-app-panel={p.app.id}>
		<div class="p-thread-head">
			<Icon name="rocket" size="md" />{p.app.title}
			<span class="p-c3 sub {look.tone}"><Icon name={look.icon} size="sm" class={look.spin ? "spin" : ""} />{look.label}</span>
			<span class="close"><button type="button" class="p-ib" aria-label="Close" onclick={p.onclose}><Icon name="x" size="sm" /></button></span>
		</div>
		{@render body()}
	</aside>
{/if}

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.addr {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		word-break: break-all;
	}
	.sub {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.wrap {
		flex-wrap: wrap;
	}
	.body :global(.spin) {
		animation: p-spin 0.9s linear infinite;
	}
</style>
