<script lang="ts">
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";

	interface Props {
		/** Descriptions of the unsaved changes, joined with ` · `. */
		changes: string[];
		/** Commit message typed so far. */
		message: string;
		busy?: boolean;
		/** Why it cannot be saved right now (the runner is offline): Save is disabled and this is said instead. */
		blocked?: string;
		oninput: (value: string) => void;
		onsave: () => void;
	}

	let { changes, message, busy = false, blocked, oninput, onsave }: Props = $props();
</script>

<div class="flex flex-col gap-[8px] whitespace-normal">
	<span class="font-mono text-[10px] font-medium text-fg-4">SAVE TO HISTORY · {changes.length} CHANGE(S)</span>
	<span class="break-words font-mono text-[11.5px] leading-[1.45] text-fg-3">{changes.join(" · ")}</span>
	<input
		value={message}
		placeholder="Describe this change (optional)"
		aria-label="Change description"
		disabled={busy}
		oninput={(e) => oninput(e.currentTarget.value)}
		onkeydown={(e) => {
			if (e.key === "Enter" && !e.isComposing && !blocked) onsave();
		}}
		class="rounded-[7px] border border-line-2 bg-input px-[10px] py-[8px] font-sans text-[12.5px] text-fg outline-none transition-colors duration-100 placeholder:text-fg-4 focus:border-accent/70"
	/>
	<div class="flex items-center justify-between gap-[10px]">
		{#if blocked}
			<span class="min-w-0 text-[11.5px] leading-[1.4] text-amber" data-save-blocked>{blocked}</span>
		{:else}
			<span class="font-mono text-[11px] text-fg-5">Autosaves 20s after you stop editing</span>
		{/if}
		<button
			type="button"
			disabled={busy || !!blocked}
			title={blocked}
			onclick={onsave}
			class={cx(
				"flex flex-none items-center gap-[6px] rounded-[7px] border-none bg-accent px-[12px] py-[6px] font-sans text-[12px] font-semibold text-white transition-[filter] duration-100 hover:brightness-110",
				(busy || blocked) && "opacity-55",
				blocked && "cursor-not-allowed hover:brightness-100",
			)}
		>
			{#if busy}<Spinner size={9} tone="current" />{/if}Save
		</button>
	</div>
</div>
