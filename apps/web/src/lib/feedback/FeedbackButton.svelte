<script lang="ts">
	import { Button, FeedbackDialog, Icon, IconButton } from "@yard/shared/ui";
	import { feedback, type FeedbackWhere } from "./feedback.svelte.ts";

	interface Props {
		where: FeedbackWhere;
		/** `icon` in a header bar; `row` (icon and the word) in a sidebar. */
		variant?: "icon" | "row";
	}

	let { where, variant = "icon" }: Props = $props();
</script>

<!-- The header's Feedback button and its dialog. -->
<span class="flex flex-none" data-feedback-button>
	{#if variant === "row"}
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
