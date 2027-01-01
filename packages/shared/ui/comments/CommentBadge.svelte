<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		/** Open threads. */
		count: number;
		onclick: (anchor: HTMLElement) => void;
	}

	let { count, onclick }: Props = $props();
</script>

<!-- How many comment threads are open on a block; pressing it shows them. -->
<button
	type="button"
	data-nodrag="1"
	data-comment-badge={count}
	aria-label="{count} open {count === 1 ? 'comment thread' : 'comment threads'}"
	class="flex h-6 min-w-6 items-center gap-1 rounded-(--r-2) border border-line-strong bg-(--panel) px-1.5 text-(length:--text-sm)/(--lh) font-medium tabular-nums text-fg hover:bg-(--hover)"
	onclick={(event) => onclick(event.currentTarget)}
>
	<Icon name="message-circle" size={14} />{count}
</button>
