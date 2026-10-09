<script lang="ts">
	import { Button, FeedbackDialog, Icon, IconButton } from "@yard/shared/ui";
	import { feedback, type FeedbackWhere } from "./feedback.svelte.ts";

	interface Props {
		where: FeedbackWhere;
		/** `icon` in a header bar; `row` (icon and the word) in a sidebar; `menu`, a row of the phone's Menu panel. */
		variant?: "icon" | "row" | "menu";
		/** Called as the dialog opens (the Menu panel closes then). */
		onopen?: () => void;
	}

	let { where, variant = "icon", onopen }: Props = $props();
</script>

<!-- The header's Feedback button and its dialog. -->
<span class="flex flex-none" data-feedback-button={variant}>
	{#if variant === "menu"}
		<button type="button" class="flex min-h-11 w-full items-center gap-2 rounded-control border-none bg-transparent px-3 text-left text-body text-fg hover:bg-surface-hover" onclick={() => (onopen?.(), feedback.show(where))}>
			<Icon name="feedback" size={16} class="text-fg-muted" />Send feedback
		</button>
	{:else if variant === "row"}
		<Button variant="ghost" size="sm" class="w-full justify-start gap-[8px] text-fg-muted" onclick={() => feedback.show(where)}><Icon name="feedback" size={16} />Send feedback</Button>
	{:else}
		<IconButton label="Send feedback" active={feedback.open} onclick={() => feedback.show(where)}>
			<Icon name="feedback" size={20} />
		</IconButton>
	{/if}
</span>
{#if feedback.open}
	<FeedbackDialog kind={feedback.kind} title={feedback.title} body={feedback.body} page={feedback.page} sending={feedback.sending} error={feedback.error} onchange={(v) => feedback.change(v)} onsubmit={() => void feedback.send()} onclose={() => (feedback.open = false)} />
{/if}
