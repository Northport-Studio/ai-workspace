<script lang="ts" module>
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
	}

	/** Pill tone and words for an instance state; null is an app that was never started. */
	export function appStateInfo(state: AppRowState | null): { label: string; tone: "green" | "amber" | "red" | "muted" | "accent"; working: boolean } {
		switch (state) {
			case "running":
				return { label: "running", tone: "green", working: false };
			case "pending":
			case "fetching":
			case "building":
			case "starting":
				return { label: state, tone: "amber", working: true };
			case "sleeping":
				return { label: "sleeping", tone: "accent", working: false };
			case "error":
				return { label: "failed", tone: "red", working: false };
			case "stopped":
				return { label: "stopped", tone: "muted", working: false };
			default:
				return { label: "not started", tone: "muted", working: false };
		}
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Button from "../Button.svelte";
	import Pill from "../Pill.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		name: string;
		repo: string;
		/** `service`, `static`, `dockerfile` or `database`. */
		kind: string;
		/** `postgres 16`, `bun run start · :3000`: what it runs, in a few words. */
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
		/** Apps cannot start at all right now (no hoster online …); the reason is shown elsewhere. */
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
	const LAYER_TONES: Record<AppRowLayer, string> = {
		org: "bg-paper-fill text-ink-3",
		workspace: "bg-paper-fill text-ink-2",
		project: "bg-accent/15 text-paper-accent",
	};
	const shortUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
</script>

<!-- One app of a project: its state, its hosted URLs and what can be done with it. -->
<div class="flex flex-col gap-[8px] rounded-[11px] border border-paper-line-2 bg-paper-white px-[12px] py-[10px] text-ink" data-app-row="{repo}/{name}" data-app-state={state ?? "none"} data-app-source={source}>
	<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]">
		<span class="flex min-w-0 flex-[1_1_160px] items-baseline gap-[8px]">
			<span class="min-w-0 truncate font-mono text-[13px] font-semibold">{name}</span>
			<span class="flex-none font-mono text-[11px] text-ink-5">{kind}</span>
		</span>
		<span class={cx("flex-none rounded-[4px] px-[6px] py-[2px] font-mono text-[10px] tracking-[.04em] uppercase", LAYER_TONES[source])} title={overrides ? `Replaces the ${overrides} app of the same name` : `Set up in the ${source} layer`} data-app-layer={source}>
			{source}{overrides ? ` · over ${overrides}` : ""}
		</span>
		{#if notOnBranch}
			<span title={`Missing on this branch: ${missing.join(", ")}`} data-app-missing><Pill tone="amber" round>Not on this branch</Pill></span>
		{:else}
			<Pill tone={info.tone} round class="inline-flex items-center gap-[5px]">
				{#if info.working}<Spinner size={7} tone="current" />{/if}{info.label}
			</Pill>
		{/if}
	</div>

	{#if detail}
		<span class="truncate font-mono text-[11.5px] text-ink-4">{detail}</span>
	{/if}

	{#if urls.length && state === "running"}
		<div class="flex flex-col gap-[3px]" data-app-urls>
			{#each urls as link (link.port)}
				<a href={link.href ?? link.url} target="_blank" rel="noopener noreferrer" class="flex min-w-0 items-baseline gap-[8px] text-[12px] text-paper-accent no-underline hover:underline">
					{#if urls.length > 1}<span class="flex-none font-mono text-[10.5px] text-ink-5">{link.port}</span>{/if}
					<span class="min-w-0 truncate font-mono">{shortUrl(link.url)}</span>
					{#if link.visibility === "team"}<span class="flex-none text-[10.5px] text-ink-5">team</span>{/if}
				</a>
			{/each}
		</div>
	{/if}

	{#if state === "error" && error}
		<p class="m-0 line-clamp-3 font-mono text-[11.5px] leading-[1.45] text-paper-red" data-app-error>{error}</p>
	{/if}

	{#if !readOnly}
		<div class="flex flex-wrap items-center gap-[6px]">
			{#if live}
				<Button variant="outline" size="xs" loading={busy === "stop"} disabled={!!busy} onclick={() => onstop?.()}>Stop</Button>
			{:else}
				<span title={startTitle} class="inline-flex">
					<Button variant="primary" size="xs" loading={busy === "start"} disabled={cannotStart || !!busy} onclick={() => onstart?.()}>Start</Button>
				</span>
			{/if}
			<Button variant="outline" size="xs" loading={busy === "restart"} disabled={!!busy || cannotStart || !(state === "running" || state === "error" || state === "sleeping")} onclick={() => onrestart?.()}>Restart</Button>
			<Button variant={active === "logs" ? "soft" : "ghost"} size="xs" onclick={() => onlogs?.()}>Logs</Button>
			{#if database && onbrowse}
				<Button variant={active === "data" ? "soft" : "ghost"} size="xs" disabled={state !== "running"} title={state === "running" ? undefined : "Start the database to browse it."} onclick={() => onbrowse()}>Browse data</Button>
			{/if}
			<span class="flex-1"></span>
			{#if onreset && state}<Button variant="ghost" size="xs" disabled={!!busy} onclick={() => onreset()}>Reset…</Button>{/if}
			{#if onedit}<Button variant="ghost" size="xs" onclick={() => onedit()}>Edit</Button>{/if}
			{#if source === "project" && onpromote}
				<Button variant="ghost" size="xs" loading={busy === "promote"} disabled={!!busy} onclick={() => onpromote()}>Promote to workspace</Button>
			{/if}
		</div>
	{/if}
</div>
