<script lang="ts">
	/*
	 * The bar over the Code app's editor (round 3): where the file is (its folders, its name, the function the caret is
	 * in), the open comments on it, Run tests (the repository's test command, typed into the terminal) and Ask about
	 * selection (⌘J). Stateless: what to show in, the clicks out.
	 */
	import { Button, Icon } from "@yard/shared/ui";

	interface Props {
		/** The root's name first (`shed-tool`), then the file's folders and name. */
		parts: string[];
		/** The function, method or class the caret is in (`onHotReload()`). */
		symbol?: string | null;
		/** Open comment threads on this file; nothing is shown at 0. */
		comments?: number;
		/** The test command Run tests types (`bun test`); without one the button says why it cannot. */
		tests?: string | null;
		onruntests?: () => void;
		/** Without it (no Ask panel here) the button is left out. */
		onask?: () => void;
	}

	let { parts, symbol = null, comments = 0, tests = null, onruntests, onask }: Props = $props();
</script>

<div class="p-codebar" data-code-bar>
	<nav class="p-crumbs" aria-label="File">
		{#each parts as part, i (i)}
			{#if i}<Icon name="chevron-right" class="p-i" />{/if}<span>{part}</span>
		{/each}
		{#if symbol}<Icon name="chevron-right" class="p-i" /><span class="p-mono" data-code-symbol>{symbol}</span>{/if}
	</nav>
	<span class="p-right">
		{#if comments}<span class="p-c3" data-code-comments>{comments} {comments === 1 ? "comment" : "comments"}</span>{/if}
		{#if onruntests}
			<Button variant="ghost" size="sm" icon="play" disabled={!tests} title={tests ? `Type ${tests} into the terminal` : "This repository has no test command set up"} onclick={onruntests} data-code-run-tests>Run tests</Button>
		{/if}
		{#if onask}
			<Button variant="ghost" size="sm" icon="bot" title="Ask about the selected lines (⌘J)" onclick={onask} data-code-ask-selection>Ask about selection</Button>
		{/if}
	</span>
</div>

<style>
	.p-codebar {
		border-bottom: 1px solid var(--line);
	}
</style>
