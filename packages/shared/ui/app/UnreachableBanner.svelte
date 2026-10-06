<script lang="ts">
	interface Props {
		/** The runner's own address, as browsers are meant to reach it. Null when it has none. */
		url: string | null;
		/** `unreachable`: the address did not answer from this browser. `unavailable`: there is no usable address now. */
		state: "unreachable" | "unavailable";
		/** Why, in words (the API's or the browser's). */
		detail?: string | null;
		onretry?: () => void;
	}

	let { url, state, detail, onretry }: Props = $props();
</script>

<!-- Private content mode: content goes only between this browser and the runner, so without it there is none. -->
<div role="status" data-direct-unreachable class="flex flex-none items-center gap-[8px] border-b border-amber-tint/20 bg-amber-tint/12 px-[14px] py-[7px] text-[12px] leading-[1.45] text-amber">
	<span class="h-[7px] w-[7px] flex-none rounded-full bg-amber"></span>
	<span class="min-w-0 flex-1">
		{#if state === "unreachable"}
			This runner can't be reached from this browser{#if url}&nbsp;at <span class="font-mono text-[11.5px]">{url}</span>{/if}. This workspace keeps its content on its runner, so files, documents, chats and terminals are not shown until it can be reached (a VPN or the company network may be needed).
		{:else}
			This workspace keeps its content on its runner, and the runner can't be reached right now.{#if detail}&nbsp;{detail}{/if}
		{/if}
	</span>
	{#if onretry}
		<button type="button" class="flex-none rounded-[6px] px-[8px] py-[2px] text-[12px] font-medium text-amber hover:bg-amber-tint/20" onclick={onretry}>Try again</button>
	{/if}
</div>
