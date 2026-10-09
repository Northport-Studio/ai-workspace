<script lang="ts">
	import { Button, FeedbackDialog, FooterButton, Icon, IconButton } from "@yard/shared/ui";
	import { feedback, type FeedbackWhere } from "./feedback.svelte.ts";

	interface Props {
		where: FeedbackWhere;
		/** `icon` in a header bar; `row` (icon and the word) in a sidebar; `footer` (icon and the word) in a bottom bar. */
		variant?: "icon" | "row" | "footer";
	}

	let { where, variant = "icon" }: Props = $props();
</script>

<!-- The Send feedback button and its dialog. -->
<!-- In the footer it gives way on a phone, where the bar has no room: the top bar's Menu offers it there. -->
<span class={variant === "footer" ? "contents max-sm:hidden" : "flex flex-none"} data-feedback-button>
	{#if variant === "row"}
		<Button variant="ghost" size="sm" class="w-full justify-start gap-[8px] text-fg-muted" onclick={() => feedback.show(where)}><Icon name="megaphone" size={16} />Send feedback</Button>
	{:else if variant === "footer"}
		<FooterButton label="Send feedback" icon="megaphone" active={feedback.open} onclick={() => feedback.show(where)} />
	{:else}
		<IconButton label="Send feedback" active={feedback.open} onclick={() => feedback.show(where)}>
			<Icon name="megaphone" size={20} />
		</IconButton>
	{/if}
</span>
{#if feedback.open}
	<FeedbackDialog kind={feedback.kind} title={feedback.title} body={feedback.body} page={feedback.page} sending={feedback.sending} error={feedback.error} onchange={(v) => feedback.change(v)} onsubmit={() => void feedback.send()} onclose={() => (feedback.open = false)} />
{/if}
