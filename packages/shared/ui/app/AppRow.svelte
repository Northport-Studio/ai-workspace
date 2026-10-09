<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

	export type AppRowState = "pending" | "fetching" | "building" | "starting" | "running" | "sleeping" | "stopped" | "error";
	export type AppRowLayer = "org" | "workspace" | "project";
	export type AppRowBusy = "start" | "stop" | "restart" | "reset" | "promote" | null;

	export interface AppRowUrl {
		/** The port's name: `web`, `api`. */
		port: string;
		url: string;
		visibility: "team" | "public";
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
	import Button from "../Button.svelte";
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
		/** Database apps only. */
		onbrowse?: () => void;
		/** Asks first (the caller's dialog): it removes the instance, and a database's data. */
		onreset?: () => void;
		onedit?: () => void;
		/** Project-layer apps only. */
		onpromote?: () => void;
	}

	let { name, repo, kind, detail, state, error = null, urls = [], source, overrides = null, missing = [], noWorktree = false, blocked = false, readOnly = false, busy = null, active = null, onstart, onstop, onrestart, onlogs, onbrowse, onreset, onedit, onpromote }: Props = $props();

	const info = $derived(appStateInfo(state));
	const notOnBranch = $derived(missing.length > 0);
	const live = $derived(info.working || state === "running" || state === "sleeping");
	const database = $derived(kind === "database");
	/** A database needs no source, so a missing checkout does not stop it. */
	const cannotStart = $derived(blocked || notOnBranch || (noWorktree && !database));
	const startTitle = $derived(notOnBranch ? `This branch lacks ${missing.join(", ")}. Merge the branch that adds it first.` : noWorktree && !database ? "The project has no writable checkout of this repository." : blocked ? "Apps cannot start right now." : undefined);
	const LAYERS: Record<AppRowLayer, string> = { org: "Organization", workspace: "Workspace", project: "Only in this project" };
	const shortUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
</script>

<!-- One app of a project: its state, its hosted URLs and what can be done with it. -->
<div class="flex flex-col gap-2 rounded-panel border border-line bg-surface px-3 py-2.5 text-fg" data-app-row="{repo}/{name}" data-app-state={state ?? "none"} data-app-source={source}>
	<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
		<span class="flex min-w-0 flex-[1_1_160px] items-center gap-2">
			<span class="min-w-0 truncate text-body font-semibold">{name}</span>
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
	</div>

	{#if detail}
		<span class="truncate font-mono text-small text-fg-muted">{detail}</span>
	{/if}

	{#if urls.length && state === "running"}
		<div class="flex flex-col gap-1" data-app-urls>
			{#each urls as link (link.url)}
				<a href={link.href ?? link.url} target="_blank" rel="noopener noreferrer" class="flex min-w-0 items-baseline gap-2 text-small text-accent-text no-underline hover:underline" data-app-url={link.where ?? ""}>
					{#if new Set(urls.map((u) => u.port)).size > 1}<span class="flex-none font-mono text-small text-fg-muted">{link.port}</span>{/if}
					<span class="min-w-0 truncate font-mono">{shortUrl(link.url)}</span>
					{#if link.where}<span class="flex-none text-small text-fg-muted">{link.where}</span>{/if}
					{#if link.visibility === "team"}<span class="flex-none text-small text-fg-muted">Team only</span>{/if}
				</a>
			{/each}
		</div>
	{/if}

	{#if state === "error" && error}
		<p class="m-0 line-clamp-3 font-mono text-small text-danger-text" data-app-error>{error}</p>
	{/if}

	{#if !readOnly}
		<div class="flex flex-wrap items-center gap-1.5">
			{#if live}
				<Button variant="secondary" size="sm" loading={busy === "stop"} disabled={!!busy} onclick={() => onstop?.()}>Stop</Button>
			{:else}
				<span title={startTitle} class="inline-flex">
					<Button variant="primary" size="sm" loading={busy === "start"} disabled={cannotStart || !!busy} onclick={() => onstart?.()}>Start</Button>
				</span>
			{/if}
			<Button variant="secondary" size="sm" loading={busy === "restart"} disabled={!!busy || cannotStart || !(state === "running" || state === "error" || state === "sleeping")} onclick={() => onrestart?.()}>Restart</Button>
			<Button variant={active === "logs" ? "secondary" : "ghost"} size="sm" onclick={() => onlogs?.()}>Logs</Button>
			{#if database && onbrowse}
				<Button variant={active === "data" ? "secondary" : "ghost"} size="sm" disabled={state !== "running"} title={state === "running" ? undefined : "Start the database to browse it."} onclick={() => onbrowse()}>Browse data</Button>
			{/if}
			<span class="flex-1"></span>
			{#if onreset && state}<Button variant="ghost" size="sm" disabled={!!busy} onclick={() => onreset()}>Reset…</Button>{/if}
			{#if onedit}<Button variant="ghost" size="sm" onclick={() => onedit()}>Edit</Button>{/if}
			{#if source === "project" && onpromote}
				<Button variant="ghost" size="sm" loading={busy === "promote"} disabled={!!busy} onclick={() => onpromote()}>Promote to workspace</Button>
			{/if}
		</div>
	{/if}
</div>
