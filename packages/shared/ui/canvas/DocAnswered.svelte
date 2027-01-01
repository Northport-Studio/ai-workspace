<script lang="ts">
	/* Under a pick written into a doc in place of the agent's question: where it came from, when, and "Change" to ask again. Mounted by the doc's editor. */
	import Icon from "../Icon.svelte";

	interface Props {
		/** "just now", "2 h ago"; empty when it is not known. */
		age?: string;
		/** Puts the question back in its place. Without it (read-only) there is no "Change". */
		onchange?: () => void;
	}

	let { age = "", onchange }: Props = $props();
</script>

<span class="mt-1 flex select-none items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" contenteditable="false" data-doc-answered>
	<Icon name="circle-check" size={14} class="flex-none text-ok-text" />
	<span>Your pick, from the agent’s question{age ? ` · ${age}` : ""}{onchange ? " · " : ""}</span>
	{#if onchange}<button type="button" class="m-0 cursor-pointer border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg" data-answer-change onclick={onchange}>Change</button>{/if}
</span>
