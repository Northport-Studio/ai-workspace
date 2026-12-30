<script lang="ts">
	import { Button, Icon, IconButton } from "@yard/shared/ui";

	interface Props {
		/** The Send feedback dialog is open. */
		open: boolean;
		/** Opens the dialog (`feedback.show`, from the layout). */
		onshow: () => void;
		/** `icon` in a header bar; `row` (icon and the word) in a sidebar. */
		variant?: "icon" | "row";
	}

	let { open, onshow, variant = "icon" }: Props = $props();
</script>

<!-- The Send feedback button. Its dialog is FeedbackHost's, in the app layout. -->
<span class="flex flex-none" data-feedback-button>
	{#if variant === "row"}
		<Button variant="ghost" size="sm" class="w-full justify-start gap-[8px] text-(--text-2)" onclick={onshow}><Icon name="megaphone" size={16} />Send feedback</Button>
	{:else}
		<IconButton label="Send feedback" active={open} onclick={onshow}>
			<Icon name="megaphone" size={20} />
		</IconButton>
	{/if}
</span>
