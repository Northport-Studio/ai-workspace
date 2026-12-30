<!--
	A hosted app's own page (A71): its title and status, Deploy (the Deploy panel, which confirms and shows each step),
	Move (to another runner, confirmed in `MoveDialog`), Restart / Start / Stop, then tabs: Overview (status,
	address, access, runner, the latest starts), Logs (`AppLogs`, as in the list's panel), Config (`ConfigTab`,
	app.yaml), Ports (`PortsPanel`) and Data (`DataBrowser`). The route keeps the tab in `?tab=`. Stateless: the page
	passes `AppPageState`'s and `AppLogsState`'s fields.

	Seam: the frame is Pane's PageShell with the tabs in its bar. When `lib/objects/ObjectPage.svelte` lands (the
	object page frame every object shares), this frame becomes it, and the tabs its tab set.
-->
<script lang="ts">
	import type { AppDeployEntry, HostedApp, HostedAppConfig } from "@yard/shared/contract";
	import { Alert, Button, EmptyState, Icon, KeyValue, Menu, MenuItem, PageShell, TabBar, type TabBarItem } from "@yard/shared/ui";
	import AppLogs from "./AppLogs.svelte";
	import AppStarts from "./AppStarts.svelte";
	import ConfigTab from "./ConfigTab.svelte";
	import DataBrowser from "./DataBrowser.svelte";
	import PortsPanel from "./PortsPanel.svelte";
	import type { AppLogView } from "./app-logs.svelte.ts";
	import type { AppBundleFile, AppPageLogs, AppTab } from "./app-page.svelte.ts";
	import { ACCESS_WORDS, PERSISTENCE_WORDS, STATUS_LOOK, uptimeBars, uptimeText } from "./hosted.ts";

	interface Props {
		app: HostedApp | null;
		tab: AppTab;
		loading?: boolean;
		error?: string | null;
		busy?: boolean;
		/** The Apps list, for the way back. */
		backHref: string;
		/** A phone: one column, the tabs scroll. */
		phone?: boolean;
		deploys: readonly AppDeployEntry[];
		logs: AppPageLogs;
		config: HostedAppConfig | null;
		draft: string;
		dirty?: boolean;
		saving?: boolean;
		saveErrors?: readonly string[];
		readOnly?: boolean;
		seedFiles: readonly AppBundleFile[];
		metaFiles: readonly AppBundleFile[];
		fileHref?: (path: string) => string;
		ontab: (tab: AppTab) => void;
		onrestart: () => void;
		onwake: () => void;
		onstop: () => void;
		/** Deploy again: opens the Deploy panel for this app (it asks before it starts, and shows its steps). */
		onredeploy?: () => void;
		/** Move to another runner: opens the Move dialog. */
		onmove?: () => void;
		/** Move to another project of the org: opens the Move to project dialog. */
		onmoveproject?: () => void;
		/** Another runner with hosting on could take it. */
		canMove?: boolean;
		/** A deploy or move of this app is under way. */
		deploying?: boolean;
		moving?: boolean;
		onview: (view: AppLogView) => void;
		onfollow: (on: boolean) => void;
		onquery: (q: string) => void;
		ondownload: () => void;
		ondraft: (text: string) => void;
		onsave: () => void;
		onrevert: () => void;
	}

	let p: Props = $props();

	let moveAnchor = $state<HTMLElement | null>(null); // ui-state: the Move button whose menu is open

	const tabs = $derived<TabBarItem[]>([
		{ value: "overview", label: "Overview", icon: "app-window", controls: "app-tab-panel" },
		{ value: "logs", label: "Logs", icon: "terminal", controls: "app-tab-panel" },
		{ value: "config", label: "Config", icon: "file-code", controls: "app-tab-panel" },
		{ value: "ports", label: "Ports", icon: "plug", count: p.config?.ports.length || undefined, controls: "app-tab-panel" },
		{ value: "data", label: "Data", icon: "database", controls: "app-tab-panel" },
	]);
	const look = $derived(p.app ? STATUS_LOOK[p.app.status] : null);
	const asleep = $derived(p.app?.status === "stopped" || p.app?.status === "waiting");
	const unread = $derived(!p.config ? (p.loading ? "Reading app.yaml…" : "app.yaml could not be read.") : !p.config.online ? "The project's runner is offline." : p.config.error);
	const rows = $derived(
		p.app
			? [
					{ key: "Project", value: p.app.projectName },
					{ key: "Runs on", value: p.app.runsOn ? `${p.app.runsOn.name}${p.app.runsOn.online ? "" : " (offline)"}` : "No runner" },
					{ key: "Access", value: ACCESS_WORDS[p.app.access] },
					{ key: "Saves", value: PERSISTENCE_WORDS[p.app.persistence] },
					{ key: "Stops", value: p.app.stopAfterDays ? `after ${p.app.stopAfterDays} idle ${p.app.stopAfterDays === 1 ? "day" : "days"}` : "never" },
					{ key: "Address", value: p.app.url ? p.app.url.replace(/^https?:\/\//, "") : `${p.app.subdomain} (no hosting domain yet)`, mono: true },
				]
			: [],
	);
</script>

{#snippet lead()}
	<a class="p-ib" href={p.backHref} aria-label="Back to apps" title="Back to apps" data-app-back><Icon name="arrow-left" size="sm" /></a>
{/snippet}

{#snippet actions()}
	{#if p.app}
		{#if look}<span class="p-c3 status {look.tone}" data-app-status={p.app.status}><Icon name={look.icon} size="sm" class={look.spin ? "spin" : ""} />{look.label}</span>{/if}
		{#if p.app.url}<Button variant="ghost" size="sm" icon="external-link" href={p.app.url} external data-app-visit>Visit</Button>{/if}
		{#if p.onmove || p.onmoveproject}
			<Button variant="ghost" size="sm" icon="arrow-right-left" disabled={p.busy} loading={p.moving} haspopup="menu" expanded={!!moveAnchor} onclick={(e: MouseEvent) => (moveAnchor = e.currentTarget as HTMLElement)} data-app-move>{p.phone ? "Move" : "Move…"}</Button>
			{#if moveAnchor}
				<Menu anchor={moveAnchor} placement="bottom-end" label="Move" onclose={() => (moveAnchor = null)} data={{ "data-app-move-menu": "" }}>
					{#if p.onmove}<MenuItem icon="server" disabled={!p.canMove} hint={p.canMove ? undefined : "No other runner hosts apps"} onselect={() => p.onmove?.()}>To another runner…</MenuItem>{/if}
					{#if p.onmoveproject}<MenuItem icon="folder-input" onselect={() => p.onmoveproject?.()}>To another project…</MenuItem>{/if}
				</Menu>
			{/if}
		{/if}
		{#if p.onredeploy}<Button variant="secondary" size="sm" icon="rocket" disabled={p.busy} loading={p.deploying} onclick={p.onredeploy} data-app-deploy>Deploy</Button>{/if}
		{#if asleep}
			<Button variant="primary" size="sm" icon="play" disabled={p.busy} onclick={p.onwake} data-app-wake>Start</Button>
		{:else}
			<Button variant="secondary" size="sm" icon="rotate-cw" disabled={p.busy} onclick={p.onrestart} data-app-restart>Restart</Button>
			{#if !p.phone}<Button variant="ghost" size="sm" icon="circle-pause" disabled={p.busy} onclick={p.onstop} data-app-stop>Stop</Button>{/if}
		{/if}
	{/if}
{/snippet}

{#snippet bar()}
	<TabBar items={tabs} value={p.tab} label="App" onchange={(v) => p.ontab(v as AppTab)} class={p.phone ? "scroll" : ""} data-app-tabs />
{/snippet}

<PageShell title={p.app?.title ?? "App"} {lead} {actions} bar={p.app ? bar : undefined} class={["app-page", p.phone && "phone"].filter(Boolean).join(" ")}>
	{#if p.error}
		<EmptyState title="This app could not be opened" icon="triangle-alert">{p.error}</EmptyState>
	{:else if !p.app}
		<EmptyState title={p.loading ? "Opening the app…" : "No such app"} icon="rocket">{p.loading ? "" : "There is no such app here, or you cannot open it."}</EmptyState>
	{:else}
		<div id="app-tab-panel" class="panel" role="tabpanel" data-app-page={p.app.id} data-app-tab={p.tab}>
			{#if p.tab === "overview"}
				<div class="overview">
					{#if p.app.status === "crashing" && p.app.error}
						<Alert tone="danger" title="It stopped with an error">{p.app.error}</Alert>
					{:else if p.app.status === "waiting"}
						<Alert tone="info" title="Waiting for its runner">It starts when {p.app.runsOn?.name ?? "its runner"} is online with hosting on.</Alert>
					{/if}
					<section class="p-card">
						<div class="p-card-body"><KeyValue {rows} keyWidth={96} layout={p.phone ? "stack" : "grid"} /></div>
					</section>
					<section class="p-card">
						<div class="p-card-head">Uptime, 14 days<span class="p-c3 end">{uptimeText(p.app)}</span></div>
						<div class="p-card-body"><span class="p-uptime">{#each uptimeBars(p.app.uptime.days) as b, i (i)}<i class={b}></i>{/each}</span></div>
					</section>
					<section class="p-card">
						<div class="p-card-head">
							Latest starts
							{#if p.onredeploy}<Button variant="ghost" size="sm" icon="rocket" disabled={p.busy} onclick={p.onredeploy}>Deploy again</Button>{/if}
						</div>
						<div class="p-card-body"><AppStarts deploys={p.deploys} loading={p.loading} limit={5} /></div>
					</section>
				</div>
			{:else if p.tab === "logs"}
				<AppLogs {...p.logs} fill onview={p.onview} onfollow={p.onfollow} onquery={p.onquery} ondownload={p.ondownload} />
			{:else if p.tab === "config"}
				<ConfigTab config={p.config} draft={p.draft} dirty={p.dirty} saving={p.saving} loading={p.loading} errors={p.saveErrors} readOnly={p.readOnly} oninput={p.ondraft} onsave={p.onsave} onrevert={p.onrevert} />
			{:else if p.tab === "ports"}
				<PortsPanel app={p.app} ports={p.config?.ports ?? []} {unread} />
			{:else}
				<DataBrowser app={p.app} volumes={p.config?.volumes ?? []} seed={p.config?.seed ?? null} seedFiles={p.seedFiles} metaFiles={p.metaFiles} fileHref={p.fileHref} unread={p.config && !p.config.online ? unread : null} />
			{/if}
		</div>
	{/if}
</PageShell>

<style>
	.panel {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-height: 100%;
		padding: 16px;
	}
	:global(.app-page.phone) .panel {
		padding: 12px;
	}
	.overview {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 14px;
		align-items: start;
	}
	.overview > :global(.p-alert) {
		grid-column: 1 / -1;
	}
	@container (max-width: 720px) {
		.overview {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.status {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.end {
		margin-left: auto;
		font-weight: 400;
	}
	:global(.app-page.phone) :global([data-app-tabs].scroll) {
		overflow-x: auto;
		scrollbar-width: none;
	}
	.panel :global(.spin),
	.status :global(.spin) {
		animation: p-spin 0.9s linear infinite;
	}
</style>
