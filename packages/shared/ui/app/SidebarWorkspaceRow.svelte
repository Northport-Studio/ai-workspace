<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		name: string;
		blockCount: number;
		/** The workspace canvas (not a container) is the current view. */
		active: boolean;
		onselect: () => void;
	}

	let { name, blockCount, active, onselect }: Props = $props();
</script>

<button
	type="button"
	onclick={onselect}
	aria-current={active ? "page" : undefined}
	class={cx(
		"flex w-full items-center gap-[9px] rounded-[9px] border-none p-[8px] text-left text-fg transition-colors duration-100",
		active ? "bg-accent/13" : "bg-transparent hover:bg-white/4",
	)}
>
	<Avatar {name} square accent letters={1} size={22} class="!text-[11px]" />
	<span class="flex min-w-0 flex-1 flex-col">
		<span class="truncate text-[13px] font-semibold">{name}</span>
		<span class="truncate text-[11px] text-fg-4">Workspace canvas · {blockCount} {blockCount === 1 ? "block" : "blocks"}</span>
	</span>
</button>
