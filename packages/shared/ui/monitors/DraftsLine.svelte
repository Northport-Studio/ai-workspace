<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** Draft monitors on this tab. Nothing is drawn for none. */
		count: number;
		/** How many of them need nothing more. */
		ready: number;
		canEdit?: boolean;
		busy?: boolean;
		/** "Turn on N ready". */
		onturnon?: () => void;
		/** How the button is drawn: `primary` while it is the board's one action, `secondary` while something else is (blocks are selected, and the selection bar has the primary). */
		variant?: "primary" | "secondary";
	}

	let { count, ready, canEdit = false, busy = false, onturnon, variant = "primary" }: Props = $props();
</script>

<!-- One line above a tab that has draft monitors: how many, and the one button that turns the ready ones on. -->
{#if count > 0}
	<div class="flex min-h-12 flex-none flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-(--panel) px-5 py-2 max-sm:px-4" role="status" data-drafts-line data-drafts={count} data-drafts-ready={ready}>
		<p class="m-0 min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-fg">
			<b class="font-semibold">{count} draft {count === 1 ? "monitor" : "monitors"} on this tab.</b>
			{ready === 0 ? "None is ready yet: open one to give it what it needs." : ready === count ? (count === 1 ? "It is ready." : "All are ready.") : `${ready} ${ready === 1 ? "is" : "are"} ready.`}
			<span class="text-(--text-2) max-md:hidden">A draft does not run or alert until you turn it on.</span>
		</p>
		{#if canEdit && ready > 0}
			<Button {variant} size="sm" loading={busy} disabled={busy} onclick={() => onturnon?.()}>Turn on {ready} ready</Button>
		{/if}
	</div>
{/if}
