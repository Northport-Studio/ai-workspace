<script lang="ts" module>
	/** The one set of states a page or panel can be in. `offline`: the runner is away, the saved state still shows. */
	export type ViewStateName = "loading" | "empty" | "error" | "offline" | "ready";
</script>

<script lang="ts">
	/*
	 * Loading, empty, error and offline get one treatment, so every page and panel has all four. The caller says which
	 * it is. Offline shows the saved content under a banner that says so, and tells the content, so it can disable
	 * what cannot run.
	 */
	import type { Snippet } from "svelte";
	import OfflineBanner from "../app/OfflineBanner.svelte";
	import Button from "../Button.svelte";
	import Banner from "../controls/Banner.svelte";
	import EmptyState from "../controls/EmptyState.svelte";
	import Skeleton from "../controls/Skeleton.svelte";

	interface Props {
		viewState: ViewStateName;
		/** What is shown when ready, and offline with `offline: true`. */
		children: Snippet<[{ offline: boolean }]>;
		/** Replaces the skeleton lines. */
		loading?: Snippet;
		/** Replaces the empty message; `emptyTitle` and `emptyText` are for the plain one. */
		empty?: Snippet;
		emptyTitle?: string;
		emptyText?: string;
		/** Replaces the error banner; `errorText` is for the plain one. */
		error?: Snippet;
		errorText?: string;
		/** Shows Try again on the error. */
		onretry?: () => void;
		/** Names the runner in the offline banner. Without one the banner says `offlineText`. */
		runnerName?: string;
		lastSynced?: string;
		/** Whether the organization has a storage bucket (`OfflineBanner`). */
		storage?: boolean;
		offlineText?: string;
		/** Skeleton lines while loading. */
		lines?: number;
		/** `page` for a whole page, `sm` for a panel. */
		size?: "sm" | "page";
	}

	let { viewState, children, loading, empty, emptyTitle, emptyText = "Nothing here yet.", error, errorText = "This could not be loaded.", onretry, runnerName, lastSynced, storage, offlineText = "The computer is offline. This is the saved state, and what needs the computer is turned off.", lines = 4, size = "sm" }: Props = $props();
</script>

<div class="flex w-full min-w-0 flex-col gap-3" data-view-state={viewState} aria-busy={viewState === "loading" || undefined}>
	{#if viewState === "loading"}
		{#if loading}
			{@render loading()}
		{:else}
			<div class="flex flex-col gap-2" role="status" aria-label="Loading">
				{#each { length: lines } as _, i (i)}<Skeleton width={i === lines - 1 ? "60%" : "100%"} />{/each}
			</div>
		{/if}
	{:else if viewState === "empty"}
		{#if empty}
			{@render empty()}
		{:else}
			<EmptyState title={emptyTitle} {size}>{emptyText}</EmptyState>
		{/if}
	{:else if viewState === "error"}
		{#if error}
			{@render error()}
		{:else}
			<Banner tone="red">
				{errorText}
				{#snippet action()}
					{#if onretry}<Button size="sm" onclick={onretry}>Try again</Button>{/if}
				{/snippet}
			</Banner>
		{/if}
	{:else}
		{#if viewState === "offline"}
			{#if runnerName}
				<OfflineBanner {runnerName} {lastSynced} {storage} />
			{:else}
				<Banner tone="amber">{offlineText}</Banner>
			{/if}
		{/if}
		{@render children({ offline: viewState === "offline" })}
	{/if}
</div>
