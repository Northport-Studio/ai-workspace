<script lang="ts">
	/* "Was this helpful?" at the foot of "On this page" (or under the article on a narrow window): Yes or No, sent as
	   feedback by someone signed in. */
	import { Icon } from "@yard/shared/ui";
	import type { DocAnswer, DocAnswerStatus } from "./feedback.svelte.ts";

	interface Props {
		answer: DocAnswer | null;
		status: DocAnswerStatus;
		/** Where "Sign in" goes, back to this page after. */
		signInHref: string;
		onanswer: (answer: DocAnswer) => void;
	}

	let { answer, status, signInHref, onanswer }: Props = $props();
	const uid = $props.id();

	const said = $derived(status === "sent" ? "Thanks, the team reads every one." : status === "failed" ? "That did not send. Try again." : null);
</script>

<div class="docs-feedback" data-docs-feedback>
	<span class="p-c2" id="{uid}-q">Was this helpful?</span>
	<div role="group" aria-labelledby="{uid}-q" class="docs-feedback-row">
		{#each [["yes", "Yes", "thumbs-up"], ["no", "No", "thumbs-down"]] as const as [value, label, icon] (value)}
			<button type="button" class="p-btn sm" aria-pressed={answer === value} disabled={status === "sending"} onclick={() => onanswer(value)}>
				<Icon name={icon} size={14} class="p-i" />{label}
			</button>
		{/each}
	</div>
	<span role="status" class="p-c3">
		{#if status === "signin"}
			<a href={signInHref}>Sign in</a> to send it to the team.
		{:else if said}
			{said}
		{/if}
	</span>
</div>

<style>
	.docs-feedback {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--s2);
	}
	.docs-feedback-row {
		display: flex;
		gap: var(--s1);
	}
	.docs-feedback-row :global(.p-btn[aria-pressed="true"]) {
		background: var(--press);
	}
</style>
