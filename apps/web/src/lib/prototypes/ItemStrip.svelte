<!-- What is in the round, as small pictures in a row: a press shows it. Stateless. -->
<script lang="ts">
	import type { ProtoClip } from "@yard/shared/objects";
	import { Icon } from "@yard/shared/ui";
	import { CLIP_ICON, clipName } from "./viewer.svelte.ts";

	interface Props {
		items: readonly ProtoClip[];
		current: string | null;
		thumb: (clip: ProtoClip) => string | null;
		/** Open comments by item. */
		comments?: Readonly<Record<string, number>>;
		onpick: (id: string) => void;
	}

	let { items, current, thumb, comments = {}, onpick }: Props = $props();

	let root: HTMLElement | undefined;
	// The one looked at stays in sight when the arrow keys go past the strip's edge.
	$effect(() => {
		const el = current ? root?.querySelector<HTMLElement>(`[data-proto-item="${CSS.escape(current)}"]`) : null;
		if (!el || !root) return;
		const left = el.offsetLeft - root.offsetLeft;
		if (left < root.scrollLeft) root.scrollLeft = left - 12;
		else if (left + el.offsetWidth > root.scrollLeft + root.clientWidth) root.scrollLeft = left + el.offsetWidth - root.clientWidth + 12;
	});
</script>

<div class="strip" role="group" aria-label="In this round" bind:this={root} data-proto-items>
	{#each items as item (item.id)}
		{@const src = thumb(item)}
		{@const n = comments[item.id] ?? 0}
		<button type="button" class="p-shot item" class:is-current={item.id === current} aria-current={item.id === current ? "true" : undefined} title={clipName(item)} onclick={() => onpick(item.id)} data-proto-item={item.id}>
			<span class="p-shot-thumb thumb">
				{#if src}<img {src} alt="" draggable="false" />{:else}<Icon name={CLIP_ICON[item.kind]} />{/if}
				{#if n}<span class="count" title="{n} open">{n}</span>{/if}
			</span>
			<span class="p-shot-name"><span class="p-ell">{clipName(item)}</span></span>
		</button>
	{/each}
</div>

<style>
	.strip {
		display: flex;
		gap: 4px;
		flex: none;
		height: 104px;
		padding: 6px 8px;
		overflow: auto hidden;
		border-top: 1px solid var(--line);
		background: var(--bg);
	}
	.item {
		flex: 0 0 112px;
		border: 0;
		background: none;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.thumb {
		display: grid;
		place-items: center;
		aspect-ratio: auto;
		height: 62px;
		background: var(--sunken);
		color: var(--text-3);
	}
	.thumb img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: top;
	}
	.count {
		position: absolute;
		top: 4px;
		right: 4px;
		min-width: 18px;
		height: 18px;
		padding: 0 5px;
		border-radius: 999px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: var(--text-xs); /* tokens-allow: a count */
		font-weight: 600;
		line-height: 18px;
		text-align: center;
	}
</style>
