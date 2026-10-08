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
	class={cx("flex items-center gap-[8px] rounded-panel border border-warn bg-surface py-[6px] pl-[12px] pr-[6px]", klass)}
>
	<span class="text-small text-warn-text">{count} block(s) edited only in this project</span>
	<button
		type="button"
		disabled={busy}
		class="rounded-control border-none bg-transparent px-[10px] py-[6px] text-small text-fg-muted hover:text-fg disabled:opacity-55"
		onclick={() => ondiscard()}
	>
		Discard
	</button>
	<button
		type="button"
		disabled={busy}
		class="inline-flex items-center gap-[7px] whitespace-nowrap rounded-control border-none bg-warn px-[11px] py-[6px] text-small font-semibold text-bg hover:brightness-105 disabled:opacity-55"
		onclick={() => onsync()}
	>
		{#if busy}<Spinner size={10} tone="current" />{/if}Sync to workspace
	</button>
</div>
