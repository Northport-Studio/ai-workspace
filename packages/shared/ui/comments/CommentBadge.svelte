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
	class="flex items-center gap-[4px] rounded-full border border-line-3 bg-surface-4 px-[7px] py-[2px] font-mono text-[10.5px] text-fg shadow-bar hover:bg-hover-3"
	onclick={(event) => onclick(event.currentTarget)}
>
	<Icon name="feedback" size={11} />{count}
</button>
