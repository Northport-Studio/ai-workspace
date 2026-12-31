<script lang="ts">
	import type { Snippet } from "svelte";

	/*
	 * Pane's compact form layout: `.p-form-grid` sets `Field`s two to a row (Name and Key side by side), one to a row
	 * on a phone; `actions` is the form's `.p-form-actions` row under it, buttons at the end, Cancel before the one
	 * primary.
	 */
	interface Props {
		/** The fields, two to a row. */
		children: Snippet;
		/** The form's buttons, right-aligned under the grid. */
		actions?: Snippet;
		class?: string;
	}

	let { children, actions, class: klass = "" }: Props = $props();
</script>

<div class={["p-form-grid form-grid", klass]}>{@render children()}</div>
{#if actions}<div class="p-form-actions">{@render actions()}</div>{/if}

<style>
	@media (max-width: 639px) {
		.form-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
