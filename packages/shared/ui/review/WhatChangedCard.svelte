<script lang="ts">
	import type { ReviewExplanations } from "../../src/contract/review.ts";
	import Card from "../resource/Card.svelte";

	interface Props {
		explanations: ReviewExplanations;
		/** A bullet's change was picked: the page opens it. */
		onchange?: (changeId: string) => void;
	}

	let { explanations, onchange }: Props = $props();
</script>

<Card page title="What changed" data={{ "data-review-card": "what-changed" }}>
	{#snippet actions()}<span>Explained by the agent from the diff</span>{/snippet}
	<ul class="m-0 flex flex-col gap-2 pl-5 text-body text-fg">
		{#each explanations.whatChanged as bullet, i (i)}
			<li data-what-changed={bullet.changeIds.join(" ")}>
				{bullet.text}
				{#if onchange && bullet.changeIds.length}
					<button type="button" class="ml-1 min-h-6 border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg" onclick={() => onchange(bullet.changeIds[0]!)}>Show the code</button>
				{/if}
			</li>
		{/each}
	</ul>
	<p class="m-0 text-small text-fg-muted">Each line points at the code it comes from. The agent explains and answers questions; what you read, skip or approve stays yours.</p>
</Card>
