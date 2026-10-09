<script lang="ts" module>
	export interface Question {
		id: string;
		question: string;
		/** `choice` picks one option, `multi` any number, `text` is free text. */
		type: "choice" | "multi" | "text";
		options?: string[];
	}

	export type QuestionAnswer = string | string[];
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		questions: Question[];
		answers: Record<string, QuestionAnswer>;
		/** Free text sent after the answers: whatever the questions did not cover. */
		note?: string;
		/** Already submitted: render a compact read-only summary. */
		answered: boolean;
		busy?: boolean;
		onanswer: (id: string, value: QuestionAnswer) => void;
		onnote?: (value: string) => void;
		onsubmit: () => void;
	}

	let { questions, answers, note = "", answered, busy = false, onanswer, onnote, onsubmit }: Props = $props();
	const uid = $props.id();

	function picked(id: string): string[] {
		const value = answers[id];
		return Array.isArray(value) ? value : [];
	}

	function text(id: string): string {
		const value = answers[id];
		return Array.isArray(value) ? value.join(", ") : (value ?? "");
	}

	function toggle(id: string, option: string) {
		const current = picked(id);
		onanswer(id, current.includes(option) ? current.filter((o) => o !== option) : [...current, option]);
	}

	/** Arrow keys move the choice, as in a native radio group. */
	function choiceKeydown(event: KeyboardEvent & { currentTarget: HTMLElement }, q: Question) {
		const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
		const options = q.options ?? [];
		if (step === 0 || options.length === 0) return;
		event.preventDefault();
		const next = (Math.max(0, options.indexOf(text(q.id))) + step + options.length) % options.length;
		onanswer(q.id, options[next]!);
		event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
	}

	const anyAnswered = $derived(questions.some((q) => text(q.id).trim().length > 0) || note.trim().length > 0);

	/** ⌘/Ctrl+Enter sends; a plain Enter is a new line. */
	function noteKeydown(event: KeyboardEvent) {
		if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
		event.preventDefault();
		if (anyAnswered && !busy) onsubmit();
	}
</script>

{#if answered}
	<div class="flex flex-col gap-[8px] rounded-panel border border-line bg-surface p-[12px]">
		<span class="flex items-center gap-2 text-body font-semibold text-fg"><Icon name="check-circle" size={16} class="flex-none text-ok-text" />Input sent to the agent</span>
		{#each questions as q (q.id)}
			<div class="flex flex-col gap-[1px]">
				<span class="text-small text-fg-muted">{q.question}</span>
				<span class="break-words text-body text-fg">{text(q.id) || "None"}</span>
			</div>
		{/each}
		{#if note.trim()}
			<div class="flex flex-col gap-[1px]" data-questions-note>
				<span class="text-small text-fg-muted">Anything else</span>
				<span class="whitespace-pre-wrap break-words text-body text-fg">{note.trim()}</span>
			</div>
		{/if}
	</div>
{:else}
	<div class="flex flex-col gap-3 rounded-panel border border-line-strong bg-surface p-3">
		<span class="flex items-center gap-2 text-body font-semibold text-fg">
			<Icon name="alert" size={16} class="flex-none text-warn-text" />The agent needs input
		</span>
		{#each questions as q (q.id)}
			<div class="flex flex-col gap-[6px]">
				<span id="{uid}-{q.id}" class="text-body text-fg">{q.question}</span>
				{#if q.type === "choice"}
					<div role="radiogroup" tabindex="-1" aria-labelledby="{uid}-{q.id}" class="flex flex-col gap-[2px]" onkeydown={(e) => choiceKeydown(e, q)}>
						{#each q.options ?? [] as option, i (option)}
							{@const on = answers[q.id] === option}
							<button
								type="button"
								role="radio"
								aria-checked={on}
								tabindex={on || (!text(q.id) && i === 0) ? 0 : -1}
								disabled={busy}
								onclick={() => onanswer(q.id, option)}
								class="flex min-h-8 items-center gap-2 rounded-control border-none bg-transparent px-1.5 py-1 text-left text-body text-fg transition-colors duration-150 hover:bg-surface-hover"
							>
								<span class={cx("grid h-[14px] w-[14px] flex-none place-items-center rounded-full border-[1.5px]", on ? "border-accent" : "border-line-strong")}>
									{#if on}<span class="h-[6px] w-[6px] rounded-full bg-accent"></span>{/if}
								</span>
								<span class="min-w-0 flex-1">{option}</span>
							</button>
						{/each}
					</div>
				{:else if q.type === "multi"}
					<div role="group" aria-labelledby="{uid}-{q.id}" class="flex flex-col gap-[2px]">
						{#each q.options ?? [] as option (option)}
							<label class="flex min-h-8 cursor-pointer items-center gap-2 rounded-control px-1.5 py-1 text-body text-fg transition-colors duration-150 hover:bg-surface-hover">
								<Checkbox checked={picked(q.id).includes(option)} size={14} label={option} disabled={busy} onchange={() => toggle(q.id, option)} />
								<span class="min-w-0 flex-1">{option}</span>
							</label>
						{/each}
					</div>
				{:else}
					<TextField size="sm" value={text(q.id)} placeholder="Type your answer" disabled={busy} oninput={(v) => onanswer(q.id, v)} onenter={() => anyAnswered && onsubmit()} />
				{/if}
			</div>
		{/each}
		<div data-questions-note>
			<TextArea value={note} rows={2} placeholder="Anything else the agent should know? (optional)" disabled={busy} oninput={(v) => onnote?.(v)} onkeydown={noteKeydown} />
		</div>
		<div class="flex justify-end">
			<!-- In the chat, which floats over pages with their own orange button: bordered, 44px. -->
			<Button variant="secondary" size="lg" loading={busy} disabled={!anyAnswered} onclick={onsubmit}>Submit</Button>
		</div>
	</div>
{/if}
