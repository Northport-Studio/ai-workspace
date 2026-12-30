<script lang="ts" module>
	/** One repository of an environment: the branch its apps run from. */
	export interface EnvironmentRowSource {
		repo: string;
		branch: string;
		/** The repository's base branch (nothing was chosen). */
		base: boolean;
		/** The branch is not on the remote any more. */
		gone: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Status, { type StatusTone } from "../Status.svelte";

	interface Props {
		name: string;
		/** Goes in its apps' addresses, `<app>-<slug>-<workspace>`. */
		slug: string;
		sources: EnvironmentRowSource[];
		/** How many of its apps run, and how many have been started. */
		running: number;
		total: number;
		/** Its apps are listed under the row. */
		open?: boolean;
		busy?: "start" | "stop" | null;
		/** Apps cannot start at all right now; the reason is shown elsewhere. */
		blocked?: boolean;
		readOnly?: boolean;
		ontoggle: () => void;
		onstart?: () => void;
		onstop?: () => void;
		/** Rename, change a branch, env, delete. */
		onmenu?: (anchor: HTMLElement) => void;
		/** The environment's apps, when open. */
		children?: Snippet;
	}

	let { name, slug, sources, running, total, open = false, busy = null, blocked = false, readOnly = false, ontoggle, onstart, onstop, onmenu, children }: Props = $props();

	const gone = $derived(sources.some((s) => s.gone));
	const status = $derived.by((): { label: string; tone: StatusTone } => {
		if (gone) return { label: "Branch gone", tone: "warn" };
		if (total === 0) return { label: "Not started", tone: "neutral" };
		if (running === 0) return { label: "Stopped", tone: "neutral" };
		return { label: running === total ? "Running" : `${running} of ${total} running`, tone: running === total ? "ok" : "warn" };
	});
</script>

<!-- One app environment of a workspace: its name, the branch of each repository, how much of it runs; open, its apps under it. -->
<div class="flex flex-col" data-environment={slug} data-open={open ? "true" : "false"}>
	<div class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
		<button type="button" class="flex min-w-0 flex-1 basis-[220px] items-center gap-2 border-none bg-transparent p-0 text-left text-fg" aria-expanded={open} onclick={() => ontoggle()} data-environment-toggle>
			<Icon name={open ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-(--text-2)" />
			<span class="min-w-0">
				<span class="block truncate text-(length:--text-md)/(--lh) font-medium">{name}</span>
				<span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
					{#each sources as source (source.repo)}
						<span class={["inline-flex min-w-0 items-center gap-1", source.gone && "text-warn-text"]} data-environment-branch={source.repo} title={source.gone ? `${source.branch} is not on the remote any more: its apps keep what they have` : undefined}>
							<Icon name="git-branch" size={12} class="flex-none" />
							{#if sources.length > 1}<span class="truncate">{source.repo}</span><span aria-hidden="true">·</span>{/if}
							<span class="truncate font-mono">{source.branch}</span>
							{#if source.base}<span>(base)</span>{/if}
						</span>
					{/each}
				</span>
			</span>
		</button>
		<span class="flex-none" data-environment-status={status.label}><Status variant="plain" tone={status.tone} label={status.label} /></span>
		{#if !readOnly}
			<span class="flex flex-none items-center gap-1">
				{#if running > 0}
					<Button variant="ghost" size="sm" loading={busy === "stop"} disabled={!!busy} onclick={() => onstop?.()}><span data-environment-action="stop">Stop all</span></Button>
				{:else}
					<Button variant="secondary" size="sm" loading={busy === "start"} disabled={!!busy || blocked} onclick={() => onstart?.()}><span data-environment-action="start">Start all</span></Button>
				{/if}
				{#if onmenu}
					<IconButton label="More for {name}" size={28} variant="bare" onclick={(event) => onmenu(event.currentTarget as HTMLElement)}><Icon name="ellipsis" size={16} /></IconButton>
				{/if}
			</span>
		{/if}
	</div>
	{#if open && children}
		<div class="border-t border-line bg-bg" data-environment-apps>{@render children()}</div>
	{/if}
</div>
