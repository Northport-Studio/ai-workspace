<script lang="ts">
	/*
	 * Where "Add a stat" (and "Change the question") opens, on a board and on Insights alike: hanging from the button that
	 * asked for it, or a sheet over the page when there is none (a phone, the canvas menu, a stat that exists).
	 */
	import type { Snippet } from "svelte";
	import { Modal, Popover } from "@yard/shared/ui";

	interface Props {
		/** The button the form hangs from; null: a dialog. */
		anchor: HTMLElement | null;
		label: string;
		onclose: () => void;
		/** The `StatForm`. */
		children: Snippet;
	}

	let { anchor, label, onclose, children }: Props = $props();
</script>

{#if anchor}
	<Popover {anchor} placement="bottom-start" width={366} padding={12} gap={10} {label} {onclose}>
		<div class="p-1" data-add-stat>{@render children()}</div>
	</Popover>
{:else}
	<Modal width={420} {label} sheet {onclose} data-add-stat-dialog="">
		<div class="p-5" data-add-stat>{@render children()}</div>
	</Modal>
{/if}
