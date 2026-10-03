<script lang="ts">
	import Spinner from "../Spinner.svelte";

	interface Props {
		title: string;
		/** When it was closed, in words: "2 days ago". The section it sits in already says "Closed". */
		closed?: string;
		/** The project's closed page is the current view. */
		active?: boolean;
		/** A request for this row is in flight (reopening can take a while: worktrees are checked out again). */
		busy?: boolean;
		onselect: () => void;
		/** Omit both for someone who may only look. */
		onreopen?: () => void;
		ondelete?: () => void;
	}

	let { title, closed, active = false, busy = false, onselect, onreopen, ondelete }: Props = $props();

	const ACTION = "rounded-[5px] border-none bg-transparent px-[5px] py-[2px] text-[11px] transition-colors duration-100 disabled:opacity-55";
</script>

<!-- A closed project: quieter than an open one, with the two things that can happen to it. -->
<div class={["flex flex-col gap-[3px] rounded-[8px] border px-[9px] py-[7px]", active ? "border-line-2 bg-white/4" : "border-transparent"]}>
	<div class="flex min-w-0 items-baseline gap-[8px]">
		<button type="button" aria-current={active ? "page" : undefined} class="flex min-w-0 flex-1 items-center gap-[6px] border-none bg-transparent p-0 text-left text-fg-3 transition-colors duration-100 hover:text-fg" onclick={onselect}>
			{#if busy}<Spinner size={9} />{/if}
			<span class="min-w-0 flex-1 truncate text-[12px]" {title}>{title}</span>
		</button>
		{#if closed}<span class="flex-none whitespace-nowrap font-mono text-[10px] text-fg-5" title={`Closed ${closed}`}>{closed}</span>{/if}
	</div>
	{#if onreopen || ondelete}
		<div class="-ml-[5px] flex items-center gap-[2px] font-mono text-[10px]">
			{#if onreopen}<button type="button" disabled={busy} class={[ACTION, "text-accent-text hover:bg-accent/13"]} onclick={() => onreopen()}>Reopen</button>{/if}
			{#if ondelete}<button type="button" disabled={busy} class={[ACTION, "text-fg-4 hover:bg-red-tint/10 hover:text-red-text"]} onclick={() => ondelete()}>Delete forever</button>{/if}
		</div>
	{/if}
</div>
