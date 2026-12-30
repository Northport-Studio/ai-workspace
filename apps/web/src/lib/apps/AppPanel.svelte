<!--
	The selected hosted app (A72): Pane's `.p-deploy` beside the apps list with its status, address, why it crashed,
	where it runs, who can open it and what happens to its saves; Restart, Start, Stop, Deploy again and Move; then
	its logs (its own lines, the proxy's, or its starts) with follow, a filter and Download. Stateless: the page
	passes `HostedAppsState`'s app and `AppLogsState`'s fields.
-->
<script lang="ts">
	import type { AppDeployEntry, AppLogEntry, HostedApp } from "@yard/shared/contract";
	import { Alert, Button, Icon, KeyValue, LogView, type LogLine, SearchField, Segmented, Toggle } from "@yard/shared/ui";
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

	const VIEWS = [
		{ value: "app", label: "App", icon: "terminal" },
		{ value: "proxy", label: "Requests", icon: "globe" },
		{ value: "deploys", label: "Starts", icon: "history" },
	] as const;
	const KIND_WORDS: Record<AppDeployEntry["kind"], string> = { deploy: "Deploy", restart: "Restart", wake: "Start", move: "Move", reset: "Daily reset" };
	const DEPLOY_LOOK: Record<AppDeployEntry["status"], { icon: "loader-circle" | "circle-check" | "circle-x"; tone: string }> = {
		running: { icon: "loader-circle", tone: "p-t-info" },
		live: { icon: "circle-check", tone: "p-t-success" },
		failed: { icon: "circle-x", tone: "p-t-danger" },
	};

	const look = $derived(STATUS_LOOK[p.app.status]);
	const asleep = $derived(p.app.status === "stopped" || p.app.status === "waiting");
	const rows = $derived([
		{ key: "Runs on", value: p.app.runsOn ? `${p.app.runsOn.name}${p.app.runsOn.online ? "" : " (offline)"}` : "No runner" },
		{ key: "Access", value: ACCESS_WORDS[p.app.access] },
		{ key: "Saves", value: PERSISTENCE_WORDS[p.app.persistence] },
		{ key: "Uptime", value: uptimeText(p.app) },
		{ key: "Stops", value: p.app.stopAfterDays ? `after ${p.app.stopAfterDays} idle ${p.app.stopAfterDays === 1 ? "day" : "days"}` : "never" },
	]);
	// LogView colours three streams; the proxy's lines read as the runner's own.
	const logLines = $derived<LogLine[]>(p.lines.map((l) => ({ ...l, stream: l.stream === "proxy" ? "system" : l.stream })));
	const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
</script>

<aside class="p-deploy" aria-label={p.app.title} data-app-panel={p.app.id}>
	<div class="p-thread-head">
		<Icon name="rocket" size="md" />{p.app.title}
		<span class="p-c3 sub {look.tone}"><Icon name={look.icon} size="sm" class={look.spin ? "spin" : ""} />{look.label}</span>
		<span class="close"><button type="button" class="p-ib" aria-label="Close" onclick={p.onclose}><Icon name="x" size="sm" /></button></span>
	</div>
	<div class="p-deploy-body body">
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
		</div>

		<KeyValue {rows} keyWidth={96} />

		<div class="p-vstack gap-2 logs">
			<div class="p-hstack gap-2">
				<Segmented items={[...VIEWS]} value={p.view} onchange={(v) => p.onview(v as AppLogView)} size="sm" role="tabs" label="Log" />
				<span class="grow"></span>
				{#if p.view !== "deploys"}<span class="p-hstack gap-1 p-c3"><Toggle checked={p.follow} label="Follow new lines" onchange={(on) => p.onfollow(on)} />Follow</span>{/if}
				<Button variant="ghost" size="sm" icon="download" onclick={p.ondownload}>Download</Button>
			</div>
			{#if p.view === "deploys"}
				{#if p.error}
					<Alert tone="danger" title={p.error} />
				{:else if !p.deploys.length}
					<p class="p-c3">{p.loading ? "Reading the starts…" : "No starts yet."}</p>
				{:else}
					<ul class="p-steps" data-app-deploys>
						{#each p.deploys as d (d.id)}
							<li class="p-step">
								<span class="p-step-ic {DEPLOY_LOOK[d.status].tone}"><Icon name={DEPLOY_LOOK[d.status].icon} size="sm" class={d.status === "running" ? "spin" : ""} /></span>
								<span class="p-step-text">
									{KIND_WORDS[d.kind]}{d.runnerName ? ` on ${d.runnerName}` : ""}{#if d.sourceSha}<span class="p-mono p-c3"> · {d.sourceSha.slice(0, 7)}</span>{/if}
									{#if d.error}<span class="p-c p-t-danger">{d.error}</span>{/if}
								</span>
								<span class="p-step-time">{when(d.startedAt)}</span>
							</li>
						{/each}
					</ul>
				{/if}
			{:else}
				<SearchField value={p.query} onchange={p.onquery} placeholder={p.view === "proxy" ? "Filter requests: path, status…" : "Filter lines"} />
				{#if !p.online}<p class="p-c3">The runner is offline; these are the last lines it sent.</p>{/if}
				<LogView lines={logLines} loading={p.loading} live={p.follow && p.online} error={p.error} class="log" />
			{/if}
		</div>
	</div>
</aside>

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
	.grow {
		flex: 1;
	}
	.logs :global(.log) {
		height: 340px;
		border: 1px solid var(--line);
		border-radius: var(--r-2);
	}
	aside :global(.spin) {
		animation: p-spin 0.9s linear infinite;
	}
</style>
