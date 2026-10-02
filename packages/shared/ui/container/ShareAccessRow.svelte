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

<div class="flex items-center gap-[10px] rounded-[9px] bg-input px-[12px] py-[10px]">
	<span class="min-w-0 flex-1 text-[12.5px] text-fg">{label}</span>
	{#if children}{@render children()}{/if}
</div>
