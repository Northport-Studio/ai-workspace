<script lang="ts">
	import { Icon } from "@yard/shared/ui";
	import type { DocAnswer, DocAnswerStatus } from "./feedback.svelte.ts";

	interface Props {
		answer: DocAnswer | null;
		status: DocAnswerStatus;
		/** Where "Sign in" goes, back to this page after. */
		signInHref: string;
		/** "Edit this page", at the right of the row: the page's Markdown file on GitHub. */
		editHref?: string | null;
		onanswer: (answer: DocAnswer) => void;
	}

	let { answer, status, signInHref, editHref = null, onanswer }: Props = $props();

	const said = $derived(status === "sent" ? "Thanks, the team will read it." : status === "failed" ? "That did not send. Try again." : null);
</script>

<!-- Under the article: whether it helped, sent as feedback by someone signed in. -->
<div class="mt-12 flex max-w-[72ch] flex-wrap items-center gap-2 border-t border-line pt-6 text-body" data-docs-feedback>
	<span class="text-fg-muted max-sm:basis-full" id="docs-useful">Was this page useful?</span>
	<div role="group" aria-labelledby="docs-useful" class="flex gap-2">
		{#each [["yes", "Yes"], ["no", "No"]] as const as [value, label] (value)}
			<button
				type="button"
				aria-pressed={answer === value}
				disabled={status === "sending"}
				class={["flex h-9 items-center rounded-control border px-3 text-small font-medium max-sm:h-11", answer === value ? "border-line-strong bg-surface-active text-fg" : "border-line-strong bg-surface text-fg hover:bg-surface-hover"]}
				onclick={() => onanswer(value)}
			>
				{label}
			</button>
		{/each}
	</div>
	<span role="status" class="text-fg-muted">
		{#if status === "signin"}
			<a href={signInHref} class="text-accent-text underline underline-offset-4">Sign in</a> to send it to the team.
		{:else if said}
			{said}
		{/if}
	</span>
	{#if editHref}
		<a href={editHref} target="_blank" rel="noopener noreferrer" class="ml-auto inline-flex min-h-9 items-center gap-1.5 text-small text-fg-muted no-underline hover:text-fg hover:underline max-sm:min-h-11" data-docs-edit>Edit this page<Icon name="external-link" size={14} /></a>
	{/if}
</div>
