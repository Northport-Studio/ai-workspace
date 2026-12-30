<script lang="ts">
	/*
	 * The bar over an investigation's doc (or, for one from before, its tab): while the agent is at it, "Investigating"
	 * with its last step; once it ended, "Finished", what it answered in (or how many blocks it posted), and what that
	 * can be used for (start work, write a spec, build a prototype); when it failed, what happened and "Ask again".
	 */
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";

	interface Props {
		state: "running" | "finished" | "failed";
		/** While running: what the agent is doing right now. */
		step?: string | null;
		/** Finished: the blocks on the tab. */
		blocks?: number | null;
		/** Failed: why. */
		error?: string | null;
		/** The next steps offered once finished: each with its word and what it does. */
		actions?: { id: string; label: string; hint: string }[];
		/** The id of the one being made. */
		busy?: string | null;
		onaction?: (id: string) => void;
		onaskagain?: () => void;
		/** It answers in this doc rather than on a tab. */
		doc?: boolean;
	}

	let { state, step = null, blocks = null, error = null, actions = [], busy = null, onaction, onaskagain, doc = false }: Props = $props();
</script>

<div class="flex min-h-12 flex-none flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-(--panel) px-4 py-2" role="status" data-investigation-bar={state}>
	{#if state === "running"}
		<Status variant="plain" label="Working" tone="info" />
		<span class="min-w-0 flex-1 basis-[200px] truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-investigation-step>{step || (doc ? "The agent reads the repositories and writes the answer into this doc." : "The agent reads the repositories and posts what it finds to this tab.")}</span>
	{:else if state === "finished"}
		<Status variant="plain" label="Finished" tone="ok" />
		{#if doc}
			<span class="min-w-0 flex-1 basis-[200px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-investigation-blocks={blocks ?? undefined}>Answered in this doc{blocks ? `, with a canvas of ${blocks} ${blocks === 1 ? "block" : "blocks"}` : ""}. {actions.length ? "Use it for:" : ""}</span>
		{:else}
			<span class="min-w-0 flex-1 basis-[200px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-investigation-blocks={blocks ?? undefined}>{blocks === null ? "" : `${blocks} ${blocks === 1 ? "block" : "blocks"} posted. `}{actions.length ? "Use them for:" : ""}</span>
		{/if}
		<span class="flex flex-none flex-wrap items-center gap-2">
			{#each actions as action (action.id)}
				<span class="flex" data-investigation-action={action.id}><Button variant="secondary" size="sm" title={action.hint} loading={busy === action.id} disabled={busy !== null && busy !== action.id} onclick={() => onaction?.(action.id)}>{action.label}</Button></span>
			{/each}
		</span>
	{:else}
		<Status variant="plain" label="Stopped" tone="danger" />
		<span class="min-w-0 flex-1 basis-[200px] text-(length:--text-sm)/(--lh) text-fg" data-investigation-error>{error || "The agent stopped before it finished."}</span>
		{#if onaskagain}<span class="flex flex-none" data-investigation-again><Button variant="secondary" size="sm" onclick={onaskagain}>Ask again</Button></span>{/if}
	{/if}
</div>
