<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		title: string;
		/** Which step it is ("repo", "pin"), for whoever looks the row up. */
		step?: string;
		/** One sentence: what the step is, or what the workspace holds once it is done. */
		children: Snippet;
		/** The workspace holds what the step describes. Never set from a press of the button. */
		done?: boolean;
		/** The one button: where the step is done. A done step has none. */
		action?: string;
		/** The next open step: its button is the page's primary one. */
		primary?: boolean;
		busy?: boolean;
		disabled?: boolean;
		onaction?: () => void;
	}

	let { title, step, children, done = false, action, primary = false, busy = false, disabled = false, onaction }: Props = $props();
</script>

<!-- One step of the guide: a mark, what it is, and the one place it is done. -->
<li class="flex min-w-0 items-start gap-3 border-b border-line py-4 last:border-b-0 max-sm:flex-wrap" data-quick-start-row={step ?? ""} data-done={done ? "" : undefined}>
	{#if done}
		<span class="mt-0.5 grid size-[22px] flex-none place-items-center rounded-full bg-ok-bg text-ok-text" role="img" aria-label="Done"><Icon name="check" size={14} /></span>
	{:else}
		<span class="mt-0.5 size-[22px] flex-none rounded-full border border-line-strong bg-surface" role="img" aria-label="Not done yet"></span>
	{/if}
	<div class="flex min-w-0 flex-1 flex-col gap-0.5 max-sm:basis-[calc(100%-34px)]">
		<h2 class={["m-0 text-body font-semibold", done ? "text-fg-muted" : "text-fg"]}>{title}</h2>
		<p class="m-0 max-w-[60ch] text-body text-fg-muted">{@render children()}</p>
	</div>
	{#if action && onaction && !done}
		<div class="flex-none max-sm:w-full max-sm:pl-[34px]">
			<Button variant={primary ? "primary" : "secondary"} class="max-sm:w-full" loading={busy} {disabled} onclick={() => onaction()}>{action}</Button>
		</div>
	{/if}
</li>
