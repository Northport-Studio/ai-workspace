<!--
	A hosted app's logs (A72): its own lines, the proxy's requests, or its starts, with Follow, a filter and Download.
	Stateless: the page passes `AppLogsState`'s fields. Shared by the apps list's panel and the app page's Logs tab.
-->
<script lang="ts">
	import type { AppDeployEntry, AppLogEntry } from "@yard/shared/contract";
	import { Button, LogView, type LogLine, SearchField, Segmented, Toggle } from "@yard/shared/ui";
	import AppStarts from "./AppStarts.svelte";
	import type { AppLogView } from "./app-logs.svelte.ts";

	interface Props {
		view: AppLogView;
		lines: readonly AppLogEntry[];
		deploys: readonly AppDeployEntry[];
		online?: boolean;
		loading?: boolean;
		error?: string | null;
		follow: boolean;
		query: string;
		/** The log's height: fixed in the panel, the rest of the page on the app page. */
		fill?: boolean;
		onview: (view: AppLogView) => void;
		onfollow: (on: boolean) => void;
		onquery: (q: string) => void;
		ondownload: () => void;
	}

	let p: Props = $props();

	const VIEWS = [
		{ value: "app", label: "App", icon: "terminal" },
		{ value: "proxy", label: "Requests", icon: "globe" },
		{ value: "deploys", label: "Starts", icon: "history" },
	] as const;
	// LogView colours three streams; the proxy's lines read as the runner's own.
	const logLines = $derived<LogLine[]>(p.lines.map((l) => ({ ...l, stream: l.stream === "proxy" ? "system" : l.stream })));
</script>

<div class="p-vstack gap-2 logs" class:fill={p.fill} data-app-logs>
	<div class="p-hstack gap-2 wrap">
		<Segmented items={[...VIEWS]} value={p.view} onchange={(v) => p.onview(v as AppLogView)} size="sm" role="tabs" label="Log" />
		<span class="grow"></span>
		{#if p.view !== "deploys"}<span class="p-hstack gap-1 p-c3"><Toggle checked={p.follow} label="Follow new lines" onchange={(on) => p.onfollow(on)} />Follow</span>{/if}
		<Button variant="ghost" size="sm" icon="download" onclick={p.ondownload}>Download</Button>
	</div>
	{#if p.view === "deploys"}
		<AppStarts deploys={p.deploys} loading={p.loading} error={p.error} />
	{:else}
		<SearchField value={p.query} onchange={p.onquery} placeholder={p.view === "proxy" ? "Filter requests: path, status…" : "Filter lines"} />
		{#if !p.online}<p class="p-c3">The runner is offline; these are the last lines it sent.</p>{/if}
		<LogView lines={logLines} loading={p.loading} live={p.follow && p.online} error={p.error} class="log" />
	{/if}
</div>

<style>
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
	.logs.fill {
		flex: 1;
		min-height: 0;
	}
	.logs.fill :global(.log) {
		height: auto;
		flex: 1;
		min-height: 280px;
	}
</style>
