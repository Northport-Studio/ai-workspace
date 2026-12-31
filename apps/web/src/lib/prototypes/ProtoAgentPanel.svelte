<!--
	Refine and Implement (A47): what to add to the round's open comments, then Refine (an agent writes the next round
	into the bundle from them) or Implement (an agent builds this round in the project's code). Each makes an item the
	agent works on; what was made shows as a link to it, or why it waits (the computer offline, the agent busy).
	Stateless: `ProtoReview` asks.
-->
<script lang="ts">
	import { plural } from "@yard/shared";
	import type { PrototypeAgentResult } from "@yard/shared/contract";
	import { Button, Icon } from "@yard/shared/ui";

	interface Props {
		round: number | null;
		/** Open comments of the round: what Refine works from. */
		open: number;
		prompt: string;
		busy?: "refine" | "implement" | "items" | null;
		error?: string | null;
		enabled?: boolean;
		started?: { kind: "refine" | "implement"; result: PrototypeAgentResult } | null;
		/** Where an item's page is. */
		itemHref?: (key: string) => string;
		onprompt?: (text: string) => void;
		onrefine?: () => void;
		onimplement?: () => void;
	}

	let { round, open, prompt, busy = null, error = null, enabled = true, started = null, itemHref, onprompt, onrefine, onimplement }: Props = $props();
</script>

<section class="p-card agent" aria-label="Refine or implement" data-proto-agent>
	<div class="p-card-head head"><Icon name="bot" size="sm" /><b>Next step</b></div>
	<div class="body">
		{#if !enabled}
			<p class="p-c3 m0">A prototype kept as a canvas block cannot be refined here: move its project to bundles first.</p>
		{:else}
			<p class="p-c3 m0">
				{open ? `Refine works from the ${plural(open, "open comment")} on round ${round ?? 1}` : "No open comments: say what to change"}, and writes round {(round ?? 1) + 1}. Implement builds round {round ?? 1} in the code.
			</p>
			<textarea class="p-input area" rows="2" placeholder="Anything to add (optional)" aria-label="Anything to add" value={prompt} oninput={(e) => onprompt?.(e.currentTarget.value)}></textarea>
			<div class="acts">
				<Button size="sm" variant="primary" icon="refresh-cw" loading={busy === "refine"} disabled={!!busy || (!open && !prompt.trim())} onclick={() => onrefine?.()} data-proto-refine>Refine</Button>
				<Button size="sm" icon="hammer" loading={busy === "implement"} disabled={!!busy} onclick={() => onimplement?.()} data-proto-implement>Implement</Button>
			</div>
			{#if error}<div class="p-alert danger" role="alert">{error}</div>{/if}
			{#if started}
				{@const r = started.result}
				<div class="p-alert {r.item.notStarted ? 'warning' : 'success'}" role="status" data-proto-started>
					<div class="p-alert-title">
						{started.kind === "refine" ? `Round ${r.round + 1} is being made` : `Round ${r.round} is being built`}
						{#if itemHref}<a href={itemHref(r.item.key)}>{r.item.key}</a>{:else}{r.item.key}{/if}
					</div>
					<div>{r.item.notStarted ? `Not started yet: ${r.item.notStarted.message}` : `${r.item.title}${r.comments ? ` · ${plural(r.comments, "comment")}` : ""}`}</div>
				</div>
			{/if}
		{/if}
	</div>
</section>

<style>
	.head {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 12px 12px;
	}
	.m0 {
		margin: 0;
	}
	.area {
		height: auto;
		min-height: 52px;
		padding: 6px 8px;
		resize: vertical;
	}
	.acts {
		display: flex;
		gap: 6px;
	}
</style>
