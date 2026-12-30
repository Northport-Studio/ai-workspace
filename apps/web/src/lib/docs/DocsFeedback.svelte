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
<div class="mt-12 flex max-w-[72ch] flex-wrap items-center gap-2 border-t border-line pt-6 text-(length:--text-md)/(--lh)" data-docs-feedback>
	<span class="text-(--text-2) max-sm:basis-full" id="docs-useful">Was this page useful?</span>
	<div role="group" aria-labelledby="docs-useful" class="flex gap-2">
		{#each [["yes", "Yes"], ["no", "No"]] as const as [value, label] (value)}
			<button
				type="button"
				aria-pressed={answer === value}
				disabled={status === "sending"}
				class={["flex h-9 items-center rounded-(--r-2) border px-3 text-(length:--text-sm)/(--lh) font-medium max-sm:h-11", answer === value ? "border-line-strong bg-(--press) text-fg" : "border-line-strong bg-(--panel) text-fg hover:bg-(--hover)"]}
				onclick={() => onanswer(value)}
			>
				{label}
			</button>
		{/each}
	</div>
	<span role="status" class="text-(--text-2)">
		{#if status === "signin"}
			<a href={signInHref} class="text-accent-text underline underline-offset-4">Sign in</a> to send it to the team.
		{:else if said}
			{said}
		{/if}
	</span>
	{#if editHref}
		<a href={editHref} target="_blank" rel="noopener noreferrer" class="ml-auto inline-flex min-h-9 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) no-underline hover:text-fg hover:underline max-sm:min-h-11" data-docs-edit>Edit this page<Icon name="external-link" size={14} /></a>
	{/if}
</div>
