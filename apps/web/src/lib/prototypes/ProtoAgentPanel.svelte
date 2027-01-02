<!--
	Refine and Implement (A47): what to add to the round's open comments, then Refine (an agent makes the next round
	from them) or Implement (an agent builds this round in the project's code). Each makes an item the
	agent works on; what was made shows as a link to it, or why it waits (the computer offline, the agent busy).
	Stateless: `ProtoReview` asks.
-->
<script lang="ts">
	import { plural } from "@yard/shared";
	import type { PrototypeAgentResult } from "@yard/shared/contract";
	import { Button } from "@yard/shared/ui";

	interface Props {
		round: number | null;
		/** Open comments of the round: what Refine works from. */
		open: number;
		prompt: string;
		/** `refine` or `implement` while it is asked; anything else only holds the buttons. */
		busy?: string | null;
		error?: string | null;
		started?: { kind: "refine" | "implement"; result: PrototypeAgentResult } | null;
		/** Where an item's page is. */
		itemHref?: (key: string) => string;
		onprompt?: (text: string) => void;
		onrefine?: () => void;
		onimplement?: () => void;
	}

	let { round, open, prompt, busy = null, error = null, started = null, itemHref, onprompt, onrefine, onimplement }: Props = $props();
</script>

<section class="agent" aria-label="Next step" data-proto-agent>
	<textarea class="p-input area" rows="1" placeholder={open ? `Anything to add to the ${plural(open, "comment")}?` : "What should change in the next round?"} aria-label="What to tell the agent" value={prompt} oninput={(e) => onprompt?.(e.currentTarget.value)}></textarea>
	<div class="acts">
		<Button size="sm" icon="refresh-cw" loading={busy === "refine"} disabled={!!busy || (!open && !prompt.trim())} title="An agent makes the next round from the open comments" onclick={() => onrefine?.()} data-proto-refine>Refine</Button>
		<Button size="sm" icon="hammer" loading={busy === "implement"} disabled={!!busy} title="An agent builds round {round ?? 1} in the code" onclick={() => onimplement?.()} data-proto-implement>Implement</Button>
	</div>
	{#if error}<div class="p-alert danger" role="alert">{error}</div>{/if}
	{#if started}
		{@const r = started.result}
		<div class="p-alert {r.item.notStarted ? 'warning' : 'success'}" role="status" data-proto-started>
			<div class="p-alert-title">
				{started.kind === "refine" ? `The next round is being made, from round ${r.round}` : `Round ${r.round} is being built`}
				{#if itemHref}<a href={itemHref(r.item.key)}>{r.item.key}</a>{:else}{r.item.key}{/if}
			</div>
			<div>{r.item.notStarted ? `Not started yet: ${r.item.notStarted.message}` : `${r.item.title}${r.comments ? ` · ${plural(r.comments, "comment")}` : ""}`}</div>
		</div>
	{/if}
</section>

<style>
	.agent {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 14px 12px;
		border-top: 1px solid var(--line);
		background: var(--panel);
	}
	.area {
		height: auto;
		min-height: 32px;
		padding: 6px 8px;
		resize: vertical;
	}
	.acts {
		display: flex;
		gap: 6px;
	}
</style>
