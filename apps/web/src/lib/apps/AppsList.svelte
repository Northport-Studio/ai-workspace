<!--
	The hosted apps table (A68): each app with its project, address, status, the runner it runs on, 14 days of
	uptime and what happens to its saves; a row's actions open it, deploy it again and stop it. Stateless: the page
	passes `HostedAppsState`'s apps.
-->
<script lang="ts">
	import type { HostedApp } from "@yard/shared/contract";
	import { Button, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Skeleton, Table, type TableColumn } from "@yard/shared/ui";
	import { contextMenuAt, type MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import { hueOf } from "#lib/shell/chip/objects.ts";
	import { PERSISTENCE_WORDS, STATUS_LOOK, uptimeBars, uptimeLow, uptimeText } from "./hosted.ts";

	interface Props {
		apps: readonly HostedApp[];
		selected?: string | null;
		loading?: boolean;
		error?: string | null;
		busy?: string | null;
		/** Shown with an empty list: there is no runner with hosting, so nothing can be deployed. */
		noRunner?: boolean;
		/** The list is narrowed to one runner's apps. */
		filtered?: boolean;
		/** Show which project each app is of (the `all` scope). */
		showProject?: boolean;
		/** The app's own page (A71): its title links there. */
		href?: (app: HostedApp) => string;
		/** A phone: a list of rows (title, status, address) instead of the table. */
		compact?: boolean;
		onselect?: (id: string) => void;
		onredeploy?: (app: HostedApp) => void;
		onstop?: (app: HostedApp) => void;
		ondeploy?: () => void;
		/** The row's ⋯ menu: its logs, Restart, Move, Ask Claude why it restarted, Delete. Each shows when given. */
		onlogs?: (app: HostedApp) => void;
		onrestart?: (app: HostedApp) => void;
		/** Whether the app has another runner to move to. */
		canMove?: (app: HostedApp) => boolean;
		onmove?: (app: HostedApp) => void;
		onask?: (app: HostedApp) => void;
		ondelete?: (app: HostedApp) => void;
		oncopylink?: (app: HostedApp) => void;
	}

	let { apps, selected = null, loading = false, error = null, busy = null, noRunner = false, filtered = false, showProject = true, href, compact = false, onselect, onredeploy, onstop, ondeploy, onlogs, onrestart, canMove, onmove, onask, ondelete, oncopylink }: Props = $props();

	const columns: TableColumn[] = [
		{ key: "app", label: "App" },
		{ key: "status", label: "Status", width: "104px" },
		{ key: "runs", label: "Runs on", width: "160px" },
		{ key: "uptime", label: "Uptime, 14 days", width: "124px" },
		{ key: "saves", label: "Saves", width: "124px" },
		{ key: "actions", label: "", width: "44px", align: "end" },
	];

	// The ⋯ menu's button and its app while it is open.
	let menu = $state<{ anchor: HTMLElement; app: HostedApp; point?: MenuPoint } | null>(null); // ui-state: which row's menu is open, and where it hangs
	const restarted = (app: HostedApp) => app.status === "crashing" || !!app.error;

	function toggle(event: MouseEvent, app: HostedApp) {
		event.stopPropagation();
		menu = menu?.app.id === app.id ? null : { anchor: event.currentTarget as HTMLElement, app };
	}
	/** A right-click on a row opens the same menu, at the pointer. */
	function oncontextmenu(event: MouseEvent) {
		const row = (event.target as Element | null)?.closest<HTMLElement>("[data-app-row], tr[data-id]");
		const app = row && apps.find((a) => a.id === (row.dataset.appRow ?? row.dataset.id));
		const at = app && contextMenuAt(event);
		if (at) menu = { anchor: row, app, point: at.point };
	}
	function run(call: ((app: HostedApp) => void) | undefined) {
		const app = menu?.app;
		menu = null;
		if (app) call?.(app);
	}
</script>

{#snippet more(app: HostedApp)}
	<IconButton label="More actions for {app.title}" size={compact ? 32 : 20} haspopup="menu" expanded={menu?.app.id === app.id} disabled={busy === app.id} onclick={(e: MouseEvent) => toggle(e, app)} data-app-more={app.id}><Icon name="ellipsis" size="sm" /></IconButton>
{/snippet}

{#if menu}
	{@const app = menu.app}
	<Menu anchor={menu.anchor} point={menu.point} label="{app.title} actions" placement="bottom-end" onclose={() => (menu = null)} data={{ "data-app-menu": app.id }}>
		{#if app.url}<MenuItem icon="external-link" onselect={() => run((a) => window.open(a.url!, "_blank", "noopener"))}>Open app</MenuItem>{/if}
		{#if oncopylink}<MenuItem icon="link" onselect={() => run(oncopylink)}>Copy link</MenuItem>{/if}
		{#if onlogs}<MenuItem icon="scroll-text" onselect={() => run(onlogs)}>Logs</MenuItem>{/if}
		{#if onrestart}<MenuItem icon="rotate-cw" onselect={() => run(onrestart)}>Restart</MenuItem>{/if}
		{#if onredeploy}<MenuItem icon="rocket" onselect={() => run(onredeploy)}>Deploy again…</MenuItem>{/if}
		{#if onmove}<MenuItem icon="arrow-right-left" disabled={canMove ? !canMove(app) : false} onselect={() => run(onmove)}>Move to another runner…</MenuItem>{/if}
		{#if onask && restarted(app)}<MenuItem icon="bot" onselect={() => run(onask)}>Ask Claude why it restarted</MenuItem>{/if}
		{#if (onstop && app.status !== "stopped") || ondelete}<MenuDivider />{/if}
		{#if onstop && app.status !== "stopped"}<MenuItem icon="square" onselect={() => run(onstop)}>Stop</MenuItem>{/if}
		{#if ondelete}<MenuItem icon="trash-2" tone="danger" onselect={() => run(ondelete)}>Delete app and saves…</MenuItem>{/if}
	</Menu>
{/if}

{#snippet deployAction()}<Button variant="primary" icon="rocket" onclick={ondeploy}>Deploy demo</Button>{/snippet}

{#if error}
	<div class="p-alert danger" role="alert"><div class="p-alert-title">The apps could not be read</div><div>{error}</div></div>
{:else if loading && !apps.length}
	<div class="pad">{#each [90, 76, 84] as width (width)}<Skeleton width="{width}%" height="32px" />{/each}</div>
{:else if !apps.length}
	<EmptyState size="page" title={filtered ? "No apps match" : "No hosted apps yet"} icon="rocket" action={!filtered && !noRunner && ondeploy ? deployAction : undefined}>
		{#if filtered}
			Pick the runner or status again to see every app.
		{:else if noRunner}
			Turn on hosting on a runner in Settings, then deploy a demo of a project to its own address.
		{:else}
			Deploy a demo of a project and it gets its own address, served by one of your runners.
		{/if}
	</EmptyState>
{:else if compact}
	<div class="p-card" role="presentation" {oncontextmenu}>
		<ul class="p-list lined" aria-label="Hosted apps" data-apps-list>
			{#each apps as app (app.id)}
				{@const look = STATUS_LOOK[app.status]}
				<li class="p-row xtall" class:is-selected={selected === app.id} data-app-row={app.id}>
					<Icon name={look.icon} size="sm" class="{look.tone}{look.spin ? ' spin' : ''}" />
					<button type="button" class="p-row-main pick" onclick={() => onselect?.(app.id)}>
						<span class="p-int-name">{app.title}{#if showProject && app.projectKey}<span class="p-c3"> · {app.projectKey}</span>{/if}</span>
						<span class="p-row-sub p-mono">{app.url ? app.url.replace(/^https?:\/\//, "") : app.subdomain}</span>
						<span class="p-row-sub" data-status={app.status}>{look.label}{app.runsOn ? ` on ${app.runsOn.name}` : ""} · {uptimeText(app)}</span>
					</button>
					{@render more(app)}
					{#if href}<a class="p-ib" href={href(app)} aria-label="Open {app.title}" data-app-open><Icon name="chevron-right" size="sm" /></a>{/if}
				</li>
			{/each}
		</ul>
	</div>
{:else}
	<div class="p-card" role="presentation" {oncontextmenu}>
		<Table {columns} rows={apps as HostedApp[]} selected={selected ? [selected] : []} onselect={(id) => onselect?.(id)} class="tall" label="Hosted apps" data-apps-list>
			{#snippet cell(app, column)}
				{#if column.key === "app"}
					<div class="p-cellstack">
						<span class="p-int-name">
							{#if href}<a class="title" href={href(app)} onclick={(e) => e.stopPropagation()} data-app-open>{app.title}</a>{:else}{app.title}{/if}
							{#if showProject && app.projectKey}
								<span class="p-proj" title={app.projectName}><span class="p-pdot p-hue{hueOf(app.projectKey)}" aria-hidden="true"></span>{app.projectKey}</span>
							{/if}
						</span>
						{#if app.url}
							<a class="p-mono" href={app.url} target="_blank" rel="noopener noreferrer" onclick={(e) => e.stopPropagation()}>{app.url.replace(/^https?:\/\//, "")}</a>
						{:else}
							<span class="p-mono p-c3">{app.subdomain}</span>
						{/if}
					</div>
				{:else if column.key === "status"}
					{@const look = STATUS_LOOK[app.status]}
					<span class="p-trig" data-status={app.status}><Icon name={look.icon} size="sm" class="{look.tone}{look.spin ? ' spin' : ''}" />{look.label}</span>
				{:else if column.key === "runs"}
					{#if app.runsOn}
						<span class="p-where remote" class:off={!app.runsOn.online} title={app.runsOn.online ? undefined : `${app.runsOn.name} is offline`}><Icon name="server" size="sm" />{app.runsOn.name}</span>
					{:else}
						<span class="p-c3">Nowhere yet</span>
					{/if}
				{:else if column.key === "uptime"}
					<div class="p-cellstack">
						<span class="p-uptime">{#each uptimeBars(app.uptime.days) as bar, i (i)}<i class={bar}></i>{/each}</span>
						<span class:p-t-danger={uptimeLow(app)}>{uptimeText(app)}</span>
					</div>
				{:else if column.key === "saves"}
					<div class="p-cellstack">
						<span>{PERSISTENCE_WORDS[app.persistence]}</span>
						{#if app.stopAfterDays}<span class="p-c3">stops after {app.stopAfterDays}d idle</span>{/if}
					</div>
				{:else}
					{@render more(app)}
				{/if}
			{/snippet}
		</Table>
	</div>
{/if}

<style>
	.pad {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px;
	}
	.title {
		color: inherit;
		text-decoration: none;
	}
	.title:hover {
		text-decoration: underline;
	}
	.pick {
		all: unset;
		cursor: pointer;
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.pick:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.p-cellstack a.p-mono {
		color: var(--text-3);
		text-decoration: none;
	}
	.p-cellstack a.p-mono:hover {
		text-decoration: underline;
	}
	:global(.p-trig .spin),
	.p-list :global(.spin) {
		animation: p-spin 0.9s linear infinite;
	}
</style>
