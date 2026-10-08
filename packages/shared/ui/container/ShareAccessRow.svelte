<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** Who the setting applies to, e.g. "Anyone in Northport". */
		label: string;
		/** The access control (a select or menu), rendered on the right. */
		children?: Snippet;
	}

	let { label, children }: Props = $props();
</script>

<div class="flex min-h-11 items-center gap-2.5 rounded-panel bg-bg-subtle px-3 py-2">
	<span class="min-w-0 flex-1 text-body text-fg">{label}</span>
	{#if children}{@render children()}{/if}
</div>
