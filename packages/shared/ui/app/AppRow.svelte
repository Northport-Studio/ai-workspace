<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

	export type AppRowState = "pending" | "fetching" | "building" | "starting" | "running" | "sleeping" | "stopped" | "error";
	export type AppRowLayer = "org" | "workspace" | "project";
	export type AppRowBusy = "start" | "stop" | "restart" | "reset" | "promote" | "rotate-link" | null;

	export interface AppRowUrl {
		/** The port's name: `web`, `api`. */
		port: string;
		url: string;
		/** `link`: anyone with the link, at an address of random characters. */
		visibility: "team" | "public" | "link";
		/** Where the link goes, when not straight to `url` (a team app signs in first). */
		href?: string;
		/** Which address it is, when an app has several: `own domain`, `yrd.sh`. */
		where?: string;
	}

	/** Status tone and words for an instance state; null is an app that was never started. */
	export function appStateInfo(state: AppRowState | null): { label: string; tone: StatusTone; working: boolean } {
		switch (state) {
			case "running":
				return { label: "Running", tone: "ok", working: false };
			case "pending":
			case "fetching":
			case "building":
			case "starting":
				return { label: state.charAt(0).toUpperCase() + state.slice(1), tone: "info", working: true };
			case "sleeping":
				return { label: "Sleeping", tone: "neutral", working: false };
			case "error":
				return { label: "Failed", tone: "danger", working: false };
			case "stopped":
				return { label: "Stopped", tone: "neutral", working: false };
			default:
				return { label: "Not started", tone: "neutral", working: false };
		}
	}
</script>

<script lang="ts">
	import type { EntityRef } from "../../src/entity/index.ts";
	import DragHandle from "../resource/DragHandle.svelte";
	import { resourceDrag } from "../resource/view.ts";
	import Button from "../Button.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import { contextMenuAt, type MenuPoint } from "../controls/context-menu.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		name: string;
		repo: string;
		/** `service`, `static`, `dockerfile` or `database`. */
		kind: string;
		/** `postgres 16`, `bun run start :3000`: what it runs, in a few words. */
		detail?: string;
		state: AppRowState | null;
		error?: string | null;
		urls?: AppRowUrl[];
		/** The config layer the app comes from. */
		source: AppRowLayer;
		/** A higher layer has the same app, which this one replaces. */
		overrides?: AppRowLayer | null;
		/** Paths this branch lacks: "Not on this branch". */
		missing?: string[];
		/** The project has no writable checkout of the repository. */
		noWorktree?: boolean;
		/** Apps cannot start at all right now (no runner with hosting online …); the reason is shown elsewhere. */
		blocked?: boolean;
		/** Viewers see the row without its actions. */
		readOnly?: boolean;
		busy?: AppRowBusy;
		/** The Logs or Browse data panel is open for this app. */
		active?: "logs" | "data" | null;
		onstart?: () => void;
		onstop?: () => void;
		onrestart?: () => void;
		onlogs?: () => void;
		/** Opens a shell in the running app's container. */
		onterminal?: () => void;
		/** Database apps only. */
		onbrowse?: () => void;
		/** Asks first (the caller's dialog): it removes the instance, and a database's data. */
		onreset?: () => void;
		onedit?: () => void;
		/** Project-layer apps only. */
		onpromote?: () => void;
		/**
		 * `card` (the default) is a project's Apps view: a card per app with its buttons. `line` is one row of a list
		 * (the workspace's Apps page): name over where it runs from (`detail`, else `summary`), its address, its state, one
		 * button (Open, Start or Set values) and the rest in a menu.
		 */
		layout?: "card" | "line";
		/** `line`: "Service, port 5173" (the name's tooltip) or "Its branch, web only" (under the name when there is no `detail`). */
		summary?: string;
		/** `line`: the name is a link (a project's preview links to the project). */
		href?: string;
		/** `line`: the app has no public port, so it never gets an address ("Internal only, no address"). Databases never do. */
		internal?: boolean;
		/** `line`: removes the app's config (asks first, in the caller's dialog). */
		onremove?: () => void;
		/** How many env variables need a value or link to an app that is not there. */
		envIssues?: number;
		/** Opens the app's Environment (its settings), from the count. */
		onenv?: () => void;
		/** The app keeps an address that spells a domain (`api-useyard-app`: browsers flag it), and the one a rename gives it. */
		hostRename?: { from: string; to: string } | null;
		/** Renames the address (restarts the app under the new one; the old address stops working). */
		onrename?: () => void;
		/** New random addresses for the app's `link` ports (New link, in the menu); offered when one of its URLs is `link`. */
		onrotatelink?: () => void;
		/** A `link` address of the app is listed in public certificate logs: why, shown under the row. */
		linkWarning?: string | null;
		/** The app has device links: "Open on a device" opens them (the caller's dialog, with their QR codes). */
		ondevice?: () => void;
	}

	// `state` comes in as `phase`: a variable of that name would turn `$state` into a store read.
	let { name, repo, kind, detail, state: phase, error = null, urls = [], source, overrides = null, missing = [], noWorktree = false, blocked = false, readOnly = false, busy = null, active = null, onstart, onstop, onrestart, onlogs, onterminal, onbrowse, onreset, onedit, onpromote, layout = "card", summary, href, internal = false, onremove, envIssues = 0, onenv, hostRename = null, onrename, onrotatelink, linkWarning = null, ondevice }: Props = $props();
	const hasLink = $derived(urls.some((u) => u.visibility === "link"));
	const opensFor = (v: AppRowUrl["visibility"]) => (v === "team" ? "Opens after a Yard sign-in" : v === "link" ? "Anyone with the link can open it; the address is random" : "Anyone can open it");
	const appRef: EntityRef = $derived({ kind: "url", id: urls[0]?.url ?? `${repo}/${name}`, label: name });

	const info = $derived(appStateInfo(phase));
	const notOnBranch = $derived(missing.length > 0);
	const live = $derived(info.working || phase === "running" || phase === "sleeping");
	const database = $derived(kind === "database");
	/** A database needs no source, so a missing checkout does not stop it. */
	const cannotStart = $derived(blocked || notOnBranch || (noWorktree && !database));
	const startTitle = $derived(notOnBranch ? `This branch lacks ${missing.join(", ")}. Merge the branch that adds it first.` : noWorktree && !database ? "The project has no writable checkout of this repository." : blocked ? "Apps cannot start right now." : undefined);
	const LAYERS: Record<AppRowLayer, string> = { org: "Organization", workspace: "Workspace", project: "Only in this project" };
	const shortUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
	/** `line` shows one address: the first, which is the one under the workspace's domain. */
	const address = $derived(urls[0] ?? null);
	const hasMenu = $derived(!!(onstart || onstop || onrestart || onlogs || onterminal || onbrowse || onreset || onedit || onremove || onenv || ondevice || (onrotatelink && hasLink)));
	/** `line`: missing values come first (they keep the app from starting), then a failure, then its state. */
	const lineStatus = $derived(
		phase === "error" ? info : envIssues > 0 ? { label: `${envIssues} ${envIssues === 1 ? "variable needs" : "variables need"} a value`, tone: "warn" as const, working: false } : info,
	);
	/** `line`: the one button the row shows beside its menu. */
	const rowAction = $derived(
		envIssues > 0 && onenv ? "secrets" : live ? (address && phase === "running" ? "open" : onedit ? "settings" : null) : onstart ? "start" : null,
	);
	let more = $state<HTMLElement | null>(null);
	let menuOpen = $state(false);
	/** Where a right-click on the row opened its menu. */
	let point = $state<MenuPoint | undefined>();
	function menuAt(event: MouseEvent) {
		if (!hasMenu || !more) return;
		const at = contextMenuAt(event);
		if (!at) return;
		point = at.point;
		menuOpen = true;
	}
	const choose = (run?: () => void) => {
		menuOpen = false;
		run?.();
	};
</script>

{#snippet linkNote()}
	<!-- A random address whose certificate is issued for that host alone: certificate logs make it public. -->
	{#if linkWarning}
		<div class="flex items-start gap-2 text-(length:--text-sm)/(--lh) text-warn-text" data-app-link-warning>
			<Icon name="circle-alert" size={14} class="mt-[2px] flex-none" />
			<span class="min-w-0 break-words">{linkWarning}</span>
		</div>
	{/if}
{/snippet}

{#snippet renameNote()}
	<!-- An address that looks like a domain: kept as it is until someone renames it, because the old one stops working. -->
	{#if hostRename}
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-(length:--text-sm)/(--lh) text-warn-text" data-app-host-rename={hostRename.to}>
			<Icon name="circle-alert" size={14} class="flex-none" />
			<span class="min-w-0 break-words">This address looks like a domain, so browsers may warn about it: <span class="font-mono">{hostRename.from}</span>. A rename gives <span class="font-mono">{hostRename.to}</span>; the old address stops working.</span>
			{#if onrename && !readOnly}<Button variant="secondary" size="sm" disabled={!!busy || blocked} onclick={() => onrename?.()}>Rename</Button>{/if}
		</div>
	{/if}
{/snippet}

{#snippet envCount()}
	<!-- What the app's env still lacks; opens its Environment when the row can be edited. -->
	{#if onenv && !readOnly}
		<button type="button" class="inline-flex min-h-6 items-center gap-1 rounded-(--r-2) border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) text-warn-text underline-offset-2 hover:underline" data-app-env-issues={envIssues} onclick={() => onenv()}>
			<Icon name="circle-alert" size={14} class="flex-none" />{envIssues} {envIssues === 1 ? "needs" : "need"} a value
		</button>
	{:else}
		<span class="inline-flex items-center gap-1 text-(length:--text-sm)/(--lh) text-warn-text" data-app-env-issues={envIssues}><Icon name="circle-alert" size={14} class="flex-none" />{envIssues} {envIssues === 1 ? "needs" : "need"} a value</span>
	{/if}
{/snippet}

{#if layout === "line"}
	<!-- One app as a row of a list: what it is, where it runs from, its address, its state. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -- a right-click opens the menu its More button opens -->
	<!-- On a phone: the name over its state, the buttons at the right; where it runs from and its address are left out. -->
	<div class="group relative flex cursor-grab flex-col gap-1 py-2 pl-6 pr-3 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) max-sm:px-3" {...resourceDrag(appRef)} data-app-row="{repo}/{name}" oncontextmenu={menuAt} data-app-state={phase ?? "none"} data-app-source={source} data-app-layout="line">
		<div class="grid min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,220px)_200px_180px]">
			<span class="flex min-w-0 flex-col" title={summary && detail ? summary : undefined}>
				{#if href}
					<a {href} class="truncate text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:underline">{name}</a>
				{:else}
					<span class="truncate text-(length:--text-md)/(--lh) font-medium">{name}</span>
				{/if}
				{#if detail || summary}<span class={["truncate text-(--text-2) max-sm:hidden", detail && !database && "font-mono"]} data-app-detail>{detail || summary}</span>{/if}
			</span>
			<span class="min-w-0 truncate max-sm:hidden" data-app-address={address ? shortUrl(address.url) : ""}>
				{#if address && phase === "running"}
					<a href={address.href ?? address.url} target="_blank" rel="noopener noreferrer" class="block truncate font-mono text-fg no-underline hover:underline" title={opensFor(address.visibility)}>{shortUrl(address.url)}</a>
				{:else if address}
					<span class="block truncate font-mono text-(--text-2)">{shortUrl(address.url)}</span>
				{:else if internal || database}
					<span class="text-(--text-2)">Internal only</span>
				{:else if notOnBranch}
					<span class="text-(--text-2)" title={`Missing: ${missing.join(", ")}`}>Not on this branch yet</span>
				{:else}
					<span class="text-(--text-2)">Gets its address when it starts</span>
				{/if}
			</span>
			<span class="flex min-w-0 max-sm:col-start-1 max-sm:row-start-2" title={lineStatus === info ? undefined : info.label} data-app-status={lineStatus.tone}>
				<Status variant="plain" tone={lineStatus.tone} label={lineStatus.label} class="min-w-0" />
			</span>
			<span class="flex min-w-0 items-center justify-end gap-2 max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1">
				{#if readOnly}
					{#if address && phase === "running"}<Button variant="secondary" size="sm" href={address.href ?? address.url} external>Open</Button>{/if}
				{:else}
					<span class="flex items-center gap-2" data-app-actions>
						{#if rowAction === "secrets"}
							<span class="inline-flex" data-app-env-issues={envIssues}><Button variant="secondary" size="sm" onclick={() => onenv?.()}>Set values</Button></span>
						{:else if rowAction === "open" && address}
							<Button variant="secondary" size="sm" href={address.href ?? address.url} external title={opensFor(address.visibility)}>Open</Button>
						{:else if rowAction === "settings"}
							<Button variant="secondary" size="sm" onclick={() => onedit?.()}>Open</Button>
						{:else if rowAction === "start"}
							<span title={startTitle} class="inline-flex">
								<Button variant="secondary" size="sm" loading={busy === "start"} disabled={cannotStart || !!busy} onclick={() => onstart?.()}>Start</Button>
							</span>
						{/if}
						{#if hasMenu}
							<span bind:this={more} class="inline-flex" data-app-more>
								<IconButton label="More for {name}" variant="outline" haspopup="menu" expanded={menuOpen} onclick={() => ((point = undefined), (menuOpen = !menuOpen))}><Icon name="ellipsis" size={16} /></IconButton>
							</span>
						{/if}
					</span>
				{/if}
			</span>
		</div>
		{#if phase === "error" && error}
			<p class="m-0 line-clamp-3 font-mono text-(length:--text-sm)/(--lh) text-danger-text" data-app-error>{error}</p>
		{/if}
		{@render renameNote()}
	{@render linkNote()}
	</div>
	{#if menuOpen}
		<Menu anchor={more} {point} placement="bottom-end" width={200} label="More for {name}" onclose={() => (menuOpen = false)}>
			{#if live && onstop}
				<MenuItem disabled={!!busy} onselect={() => choose(onstop)}><span data-app-command="stop">Stop</span></MenuItem>
			{:else if !live && onstart && rowAction !== "start"}
				<MenuItem disabled={cannotStart || !!busy} onselect={() => choose(onstart)}><span data-app-command="start" title={startTitle}>Start</span></MenuItem>
			{/if}
			{#if onrestart}<MenuItem disabled={!!busy || cannotStart || !(phase === "running" || phase === "error" || phase === "sleeping")} onselect={() => choose(onrestart)}><span data-app-command="restart">Restart</span></MenuItem>{/if}
			{#if onlogs}<MenuItem disabled={!phase} onselect={() => choose(onlogs)}><span data-app-command="logs">Logs</span></MenuItem>{/if}
			{#if onterminal}<MenuItem disabled={phase !== "running"} onselect={() => choose(onterminal)}><span data-app-command="terminal">Terminal</span></MenuItem>{/if}
			{#if database && onbrowse}<MenuItem disabled={phase !== "running"} onselect={() => choose(onbrowse)}><span data-app-command="data">Browse data</span></MenuItem>{/if}
			{#if onenv && rowAction !== "secrets"}<MenuItem onselect={() => choose(onenv)}><span data-app-command="env">Environment</span></MenuItem>{/if}
			{#if onedit}<MenuItem onselect={() => choose(onedit)}><span data-app-command="edit">Edit</span></MenuItem>{/if}
			{#if ondevice}<MenuItem onselect={() => choose(ondevice)}><span data-app-command="device">Open on a device</span></MenuItem>{/if}
			{#if onrotatelink && hasLink}<MenuItem disabled={!!busy} onselect={() => choose(onrotatelink)}><span data-app-command="rotate-link" title="A new random address; the old one stops working">New link</span></MenuItem>{/if}
			{#if onreset && phase}<MenuItem disabled={!!busy} onselect={() => choose(onreset)}><span data-app-command="reset">Reset</span></MenuItem>{/if}
			{#if onremove}<MenuItem tone="danger" disabled={!!busy} onselect={() => choose(onremove)}><span data-app-command="remove">Remove…</span></MenuItem>{/if}
		</Menu>
	{/if}
{:else}

<!-- One app of a project: its state, its hosted URLs and what can be done with it. -->
<!-- svelte-ignore a11y_no_static_element_interactions -- a right-click opens the menu its More button opens -->
<div class="group relative flex cursor-grab flex-col gap-2 p-card px-3 py-2.5 text-fg" {...resourceDrag(appRef)} data-app-row="{repo}/{name}" oncontextmenu={menuAt} data-app-state={phase ?? "none"} data-app-source={source}>
	<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
		<span class="flex min-w-0 flex-[1_1_160px] items-center gap-2">
			<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{name}</span>
			<Tag>{kind.charAt(0).toUpperCase() + kind.slice(1)}</Tag>
		</span>
		<span class="inline-flex" title={overrides ? `Replaces the ${overrides} app of the same name` : `Set up in the ${source} layer`} data-app-layer={source}>
			<Tag>{LAYERS[source]}{overrides ? `, replaces ${LAYERS[overrides].toLowerCase()}` : ""}</Tag>
		</span>
		{#if notOnBranch}
			<span title={`Missing on this branch: ${missing.join(", ")}`} data-app-missing><Status tone="warn" label="Not on this branch" /></span>
		{:else}
			<Status tone={info.tone} label={info.label} />
		{/if}
		{#if envIssues > 0}{@render envCount()}{/if}
	</div>

	{#if detail}
		<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{detail}</span>
	{/if}

	{#if urls.length && phase === "running"}
		<div class="flex flex-col gap-1" data-app-urls>
			{#each urls as link (link.url)}
				<a href={link.href ?? link.url} target="_blank" rel="noopener noreferrer" class="flex min-w-0 items-baseline gap-2 text-(length:--text-sm)/(--lh) text-accent-text no-underline hover:underline" data-app-url={link.where ?? ""}>
					{#if new Set(urls.map((u) => u.port)).size > 1}<span class="flex-none font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{link.port}</span>{/if}
					<span class="min-w-0 truncate font-mono">{shortUrl(link.url)}</span>
					{#if link.where}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{link.where}</span>{/if}
					{#if link.visibility === "team"}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">Team only</span>{:else if link.visibility === "link"}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-app-url-link>Anyone with the link</span>{/if}
				</a>
			{/each}
		</div>
	{/if}

	{#if phase === "error" && error}
		<p class="m-0 line-clamp-3 font-mono text-(length:--text-sm)/(--lh) text-danger-text" data-app-error>{error}</p>
	{/if}
	{@render renameNote()}
	{@render linkNote()}

	{#if !readOnly}
		<div class="flex flex-wrap items-center gap-1.5">
			{#if live}
				<Button variant="secondary" size="sm" loading={busy === "stop"} disabled={!!busy} onclick={() => onstop?.()}>Stop</Button>
			{:else}
				<span title={startTitle} class="inline-flex">
					<Button variant="primary" size="sm" loading={busy === "start"} disabled={cannotStart || !!busy} onclick={() => onstart?.()}>Start</Button>
				</span>
			{/if}
			<Button variant="secondary" size="sm" loading={busy === "restart"} disabled={!!busy || cannotStart || !(phase === "running" || phase === "error" || phase === "sleeping")} onclick={() => onrestart?.()}>Restart</Button>
			<Button variant={active === "logs" ? "secondary" : "ghost"} size="sm" onclick={() => onlogs?.()}>Logs</Button>
			{#if ondevice}
				<span class="inline-flex" data-app-command="device"><Button variant="secondary" size="sm" onclick={() => ondevice()}>Open on a device</Button></span>
			{/if}
			{#if database && onbrowse}
				<Button variant={active === "data" ? "secondary" : "ghost"} size="sm" disabled={phase !== "running"} title={phase === "running" ? undefined : "Start the database to browse it."} onclick={() => onbrowse()}>Browse data</Button>
			{/if}
			<span class="flex-1"></span>
			{#if onrotatelink && hasLink}<span class="inline-flex" data-app-command="rotate-link"><Button variant="ghost" size="sm" loading={busy === "rotate-link"} disabled={!!busy} title="A new random address; the old one stops working" onclick={() => onrotatelink()}>New link</Button></span>{/if}
			{#if onreset && phase}<Button variant="ghost" size="sm" disabled={!!busy} onclick={() => onreset()}>Reset…</Button>{/if}
			{#if onedit}<Button variant="ghost" size="sm" onclick={() => onedit()}>Edit</Button>{/if}
			{#if source === "project" && onpromote}
				<Button variant="ghost" size="sm" loading={busy === "promote"} disabled={!!busy} onclick={() => onpromote()}>Promote to workspace</Button>
			{/if}
		</div>
	{/if}
</div>
{/if}
