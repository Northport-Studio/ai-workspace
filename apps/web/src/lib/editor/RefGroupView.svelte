<script lang="ts">
	/*
	 * The head of a group of references in a doc (the context box dropped as one): its title and count, Expand into N
	 * (the group becomes N reference cards) and Open all. The rows are the editor's own reference nodes, under it.
	 */
	import { Icon } from "@yard/shared/ui";

	interface Props {
		title: string;
		count: number;
		onexpand?: () => void;
		onopenall?: () => void;
	}

	let { title, count, onexpand, onopenall }: Props = $props();
</script>

<span class="flex select-none items-center gap-2 border-b border-line px-3 py-2 text-(length:--text-sm)/(--lh)" data-refgroup-head>
	<Icon name="paperclip" size={14} class="flex-none text-(--text-2)" />
	<span class="min-w-0 flex-1 truncate font-semibold text-fg">{title} · {count} {count === 1 ? "reference" : "references"}</span>
	{#if onexpand && count}<button type="button" class="flex-none border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text hover:underline" data-refgroup-expand onclick={onexpand}>Expand into {count}</button>{/if}
	{#if onopenall && count}<button type="button" class="flex-none border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text hover:underline" data-refgroup-open-all onclick={onopenall}>Open all</button>{/if}
</span>
