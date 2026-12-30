<script lang="ts">
	/*
	 * The phone's More sheet (F46): the places that are not tabs (Docs, Files, Runs…), then the mods' rows marked
	 * `phone: true` (each a `phone.more` slot for the inspect layer), then the sidebar and the classic view. A Pane
	 * bottom sheet; choosing a row closes it. Stateless: the rows come from `phone.svelte.ts`.
	 */
	import { BottomSheet, Icon } from "@yard/shared/ui";
	import type { MoreRow } from "./phone.svelte.ts";

	interface Props {
		rows: MoreRow[];
		onclose: () => void;
		/** Opens the sidebar drawer (projects, saved views, pins); none while the sidebar mod is off. */
		onsidebar?: () => void;
		/** Back to the classic chrome. */
		onclassic?: () => void;
		/** Drawn in the phone frame's box (the design system), not over the page. */
		inline?: boolean;
	}

	let { rows, onclose, onsidebar, onclassic, inline = false }: Props = $props();
	const own = $derived(rows.filter((r) => !r.mod));
	const mods = $derived(rows.filter((r) => r.mod));
</script>

{#snippet row(r: MoreRow)}
	<a class="p-mi" href={r.href} aria-current={r.current ? "page" : undefined} data-slot={r.mod ? "phone.more" : undefined} data-mod={r.mod} onclick={onclose}>
		<Icon name={r.icon} class="p-i" />
		<span class="label">{r.label}</span>
		{#if r.count}<span class="p-count">{r.count}</span>{/if}
	</a>
{/snippet}

<BottomSheet label="More" title="More" {onclose} {inline} data-phone-more data-tap-region>
	<nav aria-label="More places">
		{#each own as r (r.key)}{@render row(r)}{/each}
		{#if mods.length}
			<div class="p-msep" role="separator"></div>
			{#each mods as r (r.key)}{@render row(r)}{/each}
		{/if}
		{#if onsidebar}
			<div class="p-msep" role="separator"></div>
			<button
				type="button"
				class="p-mi"
				onclick={() => {
					onclose();
					onsidebar();
				}}><Icon name="panel-left" class="p-i" /><span class="label">Projects and views</span></button
			>
		{/if}
		{#if onclassic}
			<button type="button" class="p-mi" onclick={onclassic}><Icon name="history" class="p-i" /><span class="label">Classic view</span></button>
		{/if}
	</nav>
</BottomSheet>

<style>
	.p-mi {
		width: 100%;
		color: var(--text);
		text-decoration: none;
	}
	.label {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-align: left;
	}
	.p-mi[aria-current="page"] {
		color: var(--accent-text);
		font-weight: 500;
	}
</style>
