<script lang="ts">
	import type { Snippet } from "svelte";
	import Badge from "../Badge.svelte";

	interface Props {
		/** Caps kind label: NOTE, IMAGE, FILE, REPO. */
		kind: string;
		title: string;
		oncollapse: () => void;
		/** Header extras between the title and Collapse: zoom buttons, a hint. */
		tools?: Snippet;
		children: Snippet;
	}

	let { kind, title, oncollapse, tools, children }: Props = $props();
</script>

<div
	role="dialog"
	aria-label="{kind} · {title}"
	data-nodrag="1"
	class="absolute inset-[20px] z-30 flex flex-col overflow-hidden rounded-[14px] border border-line-3 bg-surface-2 leading-[normal] shadow-dialog"
>
	<div class="flex items-center gap-[10px] border-b border-line px-[16px] py-[12px]">
		<Badge>{kind}</Badge>
		<span class="min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</span>
		{#if tools}{@render tools()}{/if}
		<button type="button" class="flex-none rounded-[7px] border-none bg-hover-3 px-[11px] py-[6px] text-[12px] text-fg hover:brightness-115" onclick={() => oncollapse()}>
			Collapse
		</button>
	</div>
	<div class="flex min-h-0 flex-1 flex-col">{@render children()}</div>
</div>
