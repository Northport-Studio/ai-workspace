<script lang="ts">
	/*
	 * An inline agent suggestion (plan A19, Pane `.p-diffbar`): the lines it takes out struck red, the lines it puts in
	 * green, and the bar "Claude suggests …" with Accept (⌥⏎), Reject (⌥⌫), Ask about this, and ‹ › to walk several
	 * (⌥[ / ⌥]). On a phone the buttons sit in a row under the lines. Stateless: the suggestion in, verdicts out.
	 */
	import type { CodeSuggestion } from "@yard/shared/contract";
	import { Button, Icon, IconButton } from "@yard/shared/ui";
	import { suggestionLines, suggestionTitle } from "./suggestions.svelte.ts";

	interface Props {
		suggestion: CodeSuggestion;
		/** Which of the file's open suggestions this is (0-based), and how many there are. */
		index: number;
		count: number;
		busy?: boolean;
		phone?: boolean;
		onaccept: () => void;
		onreject: () => void;
		onask?: () => void;
		onstep: (by: 1 | -1) => void;
		/** The line number was pressed: the editor goes there. */
		onreveal?: (line: number) => void;
	}

	let { suggestion, index, count, busy = false, phone = false, onaccept, onreject, onask, onstep, onreveal }: Props = $props();
	const lines = $derived(suggestionLines(suggestion));
	const title = $derived(suggestionTitle(suggestion));
</script>

<div class={["sbar", phone && "phone"]} role="region" aria-label="Suggestion" data-suggestion={suggestion.id}>
	<div class="p-editor lines">
		<div class="p-editor-lines">
			{#each lines as line, i (i)}
				<div class="p-cl sug-{line.kind}">
					<button type="button" class="ln" onclick={() => onreveal?.(line.line)} aria-label={`Go to line ${line.line}`}>{line.kind === "del" ? line.line : ""}</button>
					<span class="gm"></span>
					<span class="tx">{line.text || " "}</span>
				</div>
			{/each}
		</div>
	</div>
	<div class="p-diffbar bar">
		<Icon name="bot" size={14} class="p-i" />
		<span class="p-ell truncate" title={title}><b>{suggestion.author.name}</b> {title.slice(suggestion.author.name.length)}</span>
		{#if count > 1}
			<IconButton label="Previous suggestion (⌥[)" size={24} onclick={() => onstep(-1)}><Icon name="chevron-left" size={14} /></IconButton>
			<span class="p-num p-c3">{index + 1} of {count}</span>
			<IconButton label="Next suggestion (⌥])" size={24} onclick={() => onstep(1)}><Icon name="chevron-right" size={14} /></IconButton>
		{/if}
		{#if onask && !phone}<Button size="xs" variant="ghost" onclick={onask}>Ask about this</Button>{/if}
		<span data-tip="Reject (⌥⌫)"><Button size="xs" variant="secondary" disabled={busy} onclick={onreject}>Reject</Button></span>
		<span data-tip="Accept (⌥⏎)"><Button size="xs" variant="primary" loading={busy} onclick={onaccept}>Accept</Button></span>
	</div>
</div>

<style>
	.sbar {
		flex: none;
		display: flex;
		flex-direction: column;
		padding: 4px 0;
		border-bottom: 1px solid var(--line);
		background: var(--bg);
	}
	.lines {
		max-height: 160px;
		overflow: auto;
	}
	.lines .p-editor-lines {
		padding: 0;
	}
	.ln {
		all: unset;
		cursor: pointer;
	}
	.bar {
		margin-left: 60px;
	}
	.phone .bar {
		margin: 4px 8px 0;
		height: auto;
		flex-wrap: wrap;
		padding: 4px 8px;
		white-space: normal;
	}
</style>
