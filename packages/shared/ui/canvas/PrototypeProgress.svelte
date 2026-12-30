<script lang="ts" module>
	/**
	 * Where the round being made stands, on a prototype's page: the agent at work (with what it does now), waiting for
	 * answers to its questions, or stopped with an error. `waiting` is the first round asked for before its agent says a word.
	 */
	export type PrototypeProgressState =
		| { kind: "waiting"; round: number }
		| { kind: "working"; round: number; caption: string | null }
		| { kind: "asking"; round: number; questions: string[] }
		| { kind: "stopped"; round: number; error: string };
</script>

<script lang="ts">
	/*
	 * One panel over the screens (or in their place before the first round): "Making round 2" with the agent's caption,
	 * "The agent needs your answers before round 1" with its questions and Answer, or "Round 1 was not made" with the
	 * error and Open its log. The questions are answered in the prototype's own chat, beside the page.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import { plural } from "../../src/format.ts";

	interface Props {
		progress: PrototypeProgressState;
		canEdit?: boolean;
		/** "Answer": shows the prototype's chat, where the question form is. */
		onanswer?: () => void;
		/** "Open its log": the same chat, to see what happened. */
		onlog?: () => void;
	}

	let { progress, canEdit = true, onanswer, onlog }: Props = $props();

	const first = $derived(progress.round <= 1);
	const link = "border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline hover:text-fg";
</script>

{#if progress.kind === "waiting" || progress.kind === "working"}
	<div class="flex min-w-0 items-start gap-3 rounded-lg border border-line bg-(--panel) px-3 py-2.5" role="status" data-prototype-progress={progress.kind}>
		<span class="mt-0.5 flex-none text-(--text-2)"><Spinner size={14} /></span>
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">{first ? "Making the first round" : `Making round ${progress.round}`}</span>
			<span class="min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-caption>
				{#if progress.kind === "working" && progress.caption}{progress.caption}{:else if first}The agent captures the page, rebuilds it and applies the change. Its screens show here as they come in.{:else}The agent reworks the screens with a comment. This round stays until the new one is in.{/if}
			</span>
		</span>
		{#if onlog && progress.kind === "working"}<button type="button" class={["flex-none", link]} data-prototype-log onclick={() => onlog()}>Open its log</button>{/if}
	</div>
{:else if progress.kind === "asking"}
	<div class="flex min-w-0 flex-wrap items-start gap-3 rounded-lg border border-line bg-warn-bg px-3 py-2.5" role="status" data-prototype-progress="asking">
		<span class="mt-0.5 flex-none text-warn-text"><Icon name="circle-alert" size={16} /></span>
		<span class="flex min-w-0 flex-1 basis-[260px] flex-col gap-1">
			<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">{first ? "The agent needs your answers before the first round" : `The agent has a question before round ${progress.round}`}</span>
			{#if progress.questions.length}
				<ul class="m-0 flex list-disc flex-col gap-0.5 pl-5 text-(length:--text-sm)/(--lh) text-fg">
					{#each progress.questions.slice(0, 4) as question, index (index)}<li class="break-words" data-prototype-question>{question}</li>{/each}
				</ul>
				{#if progress.questions.length > 4}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">and {plural(progress.questions.length - 4, "more question", "more questions")}</span>{/if}
			{/if}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing is made until you answer. The answers go in the prototype's chat{progress.questions.length ? "" : ", where it waits"}.</span>
		</span>
		{#if canEdit && onanswer}<span class="flex-none"><Button variant="primary" size="sm" onclick={() => onanswer()}><Icon name="message-square" size={16} />Answer</Button></span>{/if}
	</div>
{:else}
	<div class="flex min-w-0 flex-wrap items-start gap-3 rounded-lg border border-line bg-danger-bg px-3 py-2.5" role="alert" data-prototype-progress="stopped">
		<span class="mt-0.5 flex-none text-danger-text"><Icon name="circle-x" size={16} /></span>
		<span class="flex min-w-0 flex-1 basis-[260px] flex-col gap-0.5">
			<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">{first ? "The first round was not made" : `Round ${progress.round} was not made`}</span>
			<span class="min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)">{progress.error}</span>
		</span>
		{#if onlog}<span class="flex-none"><Button size="sm" onclick={() => onlog()}>Open its log</Button></span>{/if}
	</div>
{/if}
