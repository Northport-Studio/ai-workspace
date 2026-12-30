<script lang="ts" module>
	/** A question the agent asked in a doc, as the doc shows it. Plain data: the editor reads it off the question node. */
	export interface DocQuestionData {
		question: string;
		/** "2 of 2", or empty. */
		of: string;
		options: { label: string; hint: string }[];
	}
</script>

<script lang="ts">
	/* The agent's question in the section it is about: its options, and "Something else…" for an answer of one's own. Mounted by the doc's editor. */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import TextField from "../TextField.svelte";
	import QuestionOption from "../app/QuestionOption.svelte";

	interface Props {
		data: DocQuestionData;
		/** The chat that asks, by its name. */
		from: string;
		/** Read-only: the options are shown, not offered. */
		disabled?: boolean;
		/** An option was picked, or something else written and sent. */
		onpick: (answer: string) => void;
	}

	let { data, from, disabled = false, onpick }: Props = $props();

	/** "Something else…" is open, with what is written in it so far. */
	let other = $state<string | null>(null);

	function send() {
		const answer = other?.replace(/\s+/g, " ").trim();
		if (!answer) return;
		other = null;
		onpick(answer);
	}
</script>

<section role="group" aria-label="Question from the agent" class="flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-accent-text bg-(--panel) p-3 shadow-overlay" data-doc-question>
	<span class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<Icon name="message-circle-question" size={14} class="flex-none" />
		<span class="min-w-0 flex-1 truncate">The agent asks · from chat “{from}”</span>
		{#if data.of}<span class="flex-none">{data.of}</span>{/if}
	</span>
	<span class="text-(length:--text-md)/(--lh) font-semibold text-fg [overflow-wrap:anywhere]">{data.question}</span>
	<div role="radiogroup" aria-label={data.question} class="flex flex-col gap-1.5">
		{#each data.options as option, i (i)}
			<QuestionOption framed label={option.label} hint={option.hint} {disabled} onclick={() => onpick(option.label)} />
		{/each}
		{#if other === null}
			<button
				type="button"
				class="flex min-h-9 items-center rounded-(--r-2) border border-dashed border-line-strong bg-transparent px-3 py-1.5 text-left text-(length:--text-md)/(--lh) text-(--text-2) transition-colors duration-150 hover:text-fg disabled:cursor-default"
				{disabled}
				data-question-other
				onclick={() => (other = "")}>Something else…</button
			>
		{:else}
			<div class="flex items-center gap-2" data-question-other>
				<TextField class="flex-1" size="sm" value={other} placeholder="Your answer" autofocus oninput={(value) => (other = value)} onenter={send} onkeydown={(event) => event.key === "Escape" && (other = null)} />
				<Button variant="secondary" size="sm" disabled={!other.trim()} onclick={send}>Answer</Button>
			</div>
		{/if}
	</div>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Your pick is written into this section; “Send answers” under the doc tells the chat.</span>
</section>
