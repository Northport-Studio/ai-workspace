<script lang="ts">
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Status from "../Status.svelte";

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
	class={cx("flex items-center gap-2 rounded-panel border border-line bg-surface py-1.5 pl-3 pr-1.5", klass)}
>
	<Status variant="plain" tone="warn" label="{count} {count === 1 ? 'block' : 'blocks'} edited only in this project" />
	<Button variant="ghost" size="sm" disabled={busy} onclick={() => ondiscard()}>Discard</Button>
	<Button variant="secondary" size="sm" loading={busy} onclick={() => onsync()}>Sync to workspace</Button>
</div>
