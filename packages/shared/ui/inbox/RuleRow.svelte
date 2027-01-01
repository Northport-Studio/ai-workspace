<script lang="ts">
	import Icon from "../Icon.svelte";
	import Toggle from "../Toggle.svelte";

	/**
	 * A rule on the Sources and rules page (Pane's `.p-row` with its actions): its name, "When …" and "Then …" in words,
	 * on or off, and move, edit and delete. Rules run top to bottom; the first that skips the inbox stops the rest.
	 */
	interface Props {
		id: string;
		name: string;
		when: string;
		then: string;
		enabled: boolean;
		first?: boolean;
		last?: boolean;
		/** It is the one in the editor. */
		editing?: boolean;
		ontoggle?: (on: boolean) => void;
		onedit?: () => void;
		onremove?: () => void;
		onmove?: (by: 1 | -1) => void;
	}

	let { id, name, when, then, enabled, first = false, last = false, editing = false, ontoggle, onedit, onremove, onmove }: Props = $props();
</script>

<div class={["p-row", "multi", "rule", { "is-selected": editing, off: !enabled }]} data-rule={id}>
	<Icon name="workflow" class="p-i p-c3" />
	<div class="p-row-main">
		<div class="p-row-line"><span class="p-row-title">{name || "Untitled rule"}</span></div>
		<div class="p-row-line"><span class="p-c3 p-sm"><b>When</b> {when}</span></div>
		<div class="p-row-line"><span class="p-c3 p-sm"><b>Then</b> {then}</span></div>
	</div>
	<div class="p-row-actions">
		{#if onmove}
			<button type="button" class="p-ib sm" aria-label="Move up" title="Move up" disabled={first} onclick={() => onmove(-1)}><Icon name="arrow-up" class="p-i" /></button>
			<button type="button" class="p-ib sm" aria-label="Move down" title="Move down" disabled={last} onclick={() => onmove(1)}><Icon name="arrow-down" class="p-i" /></button>
		{/if}
		{#if onedit}<button type="button" class="p-ib sm" aria-label="Edit {name}" title="Edit" onclick={onedit}><Icon name="pencil" class="p-i" /></button>{/if}
		{#if onremove}<button type="button" class="p-ib sm" aria-label="Delete {name}" title="Delete" onclick={onremove}><Icon name="trash-2" class="p-i" /></button>{/if}
		<Toggle checked={enabled} label="{name || 'Rule'} on" onchange={(on) => ontoggle?.(on)} />
	</div>
</div>

<style>
	.rule.off .p-row-main {
		opacity: 0.6;
	}
	.p-row-actions {
		display: flex;
		align-items: center;
		gap: 2px;
		opacity: 1;
	}
</style>
