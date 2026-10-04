<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		name: string;
		blockCount: number;
		/** The workspace canvas (not a container) is the current view. */
		active: boolean;
		onselect: () => void;
	}

	let { name, blockCount, active, onselect }: Props = $props();
</script>

<!-- Bordered like the project rows under it, so it reads as one more place to go; away from the canvas a chevron says it leads there. -->
<button
	type="button"
	onclick={onselect}
	aria-current={active ? "page" : undefined}
	title={active ? undefined : "Open the workspace canvas"}
	class={cx(
		"group flex w-full flex-none items-center gap-[9px] rounded-[9px] border p-[8px] text-left text-fg transition-colors duration-100",
		active ? "border-accent/40 bg-accent/13" : "border-line-dim bg-transparent hover:border-line-2 hover:bg-white/4",
	)}
>
	<Avatar {name} square accent letters={1} size={22} class="!text-[11px]" />
	<span class="flex min-w-0 flex-1 flex-col">
		<span class="truncate text-[13px] font-semibold">{name}</span>
		<span class="truncate text-[11px] text-fg-4">Workspace canvas · {blockCount} {blockCount === 1 ? "block" : "blocks"}</span>
	</span>
	{#if !active}
		<Icon name="chevron-right" size={14} class="flex-none text-fg-4 transition-[color,translate] duration-100 group-hover:translate-x-[2px] group-hover:text-fg" />
	{/if}
</button>
