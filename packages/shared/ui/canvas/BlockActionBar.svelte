<script lang="ts" module>
	export interface BlockAction {
		id: string;
		label: string;
		/** `danger` is the red destructive entry (Delete). */
		tone?: "default" | "danger";
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		actions: BlockAction[];
		onaction: (id: string) => void;
	}

	let { actions, onaction }: Props = $props();
</script>

<div
	role="toolbar"
	aria-label="Block actions"
	data-nodrag="1"
	class="flex gap-[2px] whitespace-nowrap rounded-[9px] border border-line-3 bg-surface-4 p-[3px] leading-[normal] shadow-bar"
>
	{#each actions as action (action.id)}
		<button
			type="button"
			class={cx(
				"rounded-[6px] border-none bg-transparent px-[9px] py-[5px] text-[11.5px] hover:bg-hover-3",
				action.tone === "danger" ? "text-red-text" : "text-fg",
			)}
			onclick={() => onaction(action.id)}
		>
			{action.label}
		</button>
	{/each}
</div>
