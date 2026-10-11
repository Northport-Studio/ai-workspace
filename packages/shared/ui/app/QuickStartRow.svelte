<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		title: string;
		/** Which step it is ("repo", "invite"), for whoever looks the row up. */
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

<!--
	One step of the guide, as a row of a bordered list (`GettingStartedGuide` draws the list): a mark, what it is, and
	the one place it is done. A done row says "Done" where its button was.
-->
<li class="flex min-h-[52px] min-w-0 items-center gap-3 px-4 py-1.5 max-sm:flex-wrap max-sm:gap-y-2 max-sm:py-3" data-quick-start-row={step ?? ""} data-done={done ? "" : undefined} data-primary={primary && !done ? "" : undefined}>
	<span class={["flex-none", done ? "text-ok" : "text-fg-muted"]} role="img" aria-label={done ? "Done" : "Not done yet"}><Icon name={done ? "check-circle" : "circle"} size={20} /></span>
	<div class="flex min-w-0 flex-1 flex-col max-sm:basis-[calc(100%-32px)]">
		<h3 class={["m-0 text-body font-medium", done ? "text-fg-muted" : "text-fg"]}>{title}</h3>
		<p class="m-0 text-small text-fg-muted">{@render children()}</p>
	</div>
	{#if done}
		<div class="flex flex-none items-center max-sm:hidden" aria-hidden="true"><Status label="Done" tone="ok" variant="plain" /></div>
	{:else if action && onaction}
		<div class="flex flex-none items-center max-sm:w-full max-sm:pl-8">
			<Button variant={primary ? "primary" : "secondary"} size={primary ? "lg" : "sm"} class="max-sm:h-11 max-sm:w-full max-sm:text-body" loading={busy} {disabled} onclick={() => onaction()}>{action}</Button>
		</div>
	{/if}
</li>
