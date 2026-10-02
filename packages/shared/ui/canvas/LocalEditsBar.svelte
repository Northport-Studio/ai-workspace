<script lang="ts">
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Number of cards edited only in this container. */
		count: number;
		/** A sync or discard is in flight. */
		busy?: boolean;
		ondiscard: () => void;
		onsync: () => void;
		/** Positioning classes from the container canvas (the design puts it bottom-right). */
		class?: string;
	}

	let { count, busy = false, ondiscard, onsync, class: klass = "" }: Props = $props();
</script>

<div
	data-nodrag="1"
	class={cx("flex items-center gap-[8px] rounded-[10px] border border-amber-tint/35 bg-surface-3 py-[6px] pl-[12px] pr-[6px] leading-[normal] shadow-card", klass)}
>
	<span class="text-[12px] text-amber">{count} block(s) edited only in this container</span>
	<button
		type="button"
		disabled={busy}
		class="rounded-[7px] border-none bg-transparent px-[10px] py-[6px] text-[12px] text-fg-3 hover:text-fg disabled:opacity-55"
		onclick={() => ondiscard()}
	>
		Discard
	</button>
	<button
		type="button"
		disabled={busy}
		class="inline-flex items-center gap-[7px] whitespace-nowrap rounded-[7px] border-none bg-amber-solid px-[11px] py-[6px] text-[12px] font-semibold text-on-light hover:brightness-105 disabled:opacity-55"
		onclick={() => onsync()}
	>
		{#if busy}<Spinner size={10} tone="current" />{/if}Sync to workspace
	</button>
</div>
