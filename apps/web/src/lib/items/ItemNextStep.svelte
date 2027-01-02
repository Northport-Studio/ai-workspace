<script lang="ts">
	/*
	 * What the item asks for now (step W16), as the bar that floats over the end of its conversation: start the work,
	 * the box's next step (`NextStepBar`) with the items that block its merge, or that the work is closed, with its pull
	 * requests and Reopen. Its dialogs are `ItemNextDialogs`. Stateless: the `next` of `item-detail.svelte.ts` (or its
	 * data and handlers) comes from the page.
	 */
	import { Alert, Button, Icon, NextStepBar } from "@yard/shared/ui";
	import type { NextStepView } from "./pr.svelte.ts";

	interface Props {
		next: NextStepView;
		/** The closed box's pull requests, for the closed view. */
		prs?: { url: string; number: number; repo: string; state: string }[];
		closedAt?: string | null;
		onreopen?: () => void;
		reopening?: boolean;

	}

	let { next, prs = [], closedAt = null, onreopen, reopening = false }: Props = $props();

	const tone = $derived(next.bar?.kind === "conflict" || next.bar?.kind === "queue-failed" || next.bar?.kind === "error" ? "danger" : next.bar?.kind === "merged" ? "ok" : next.blocked || next.bar?.kind === "plan" ? "warn" : "default");

</script>

{#if next.closed}
	<section class="closed" data-item-closed>
		<Icon name="archive" class="p-i" />
		<div class="txt">
			<b>The work is closed</b>
			<span class="p-c3">{closedAt ? `Closed ${new Date(closedAt).toLocaleDateString()}. ` : ""}Reopen it to go on.</span>
			{#each prs as pr (pr.url)}<a class="p-link" href={pr.url} target="_blank" rel="noreferrer">{pr.repo} #{pr.number} · {pr.state}</a>{/each}
		</div>
		{#if onreopen}<Button size="md" icon="rotate-ccw" loading={reopening} onclick={onreopen} data-item-reopen-box>Reopen</Button>{/if}
	</section>
{:else if next.bar}
	<div class="next" data-item-next-step={next.bar.kind}>
		{#if next.blockers.length}
			<Alert tone="warning" title="Blocked by another item">
				{next.blocked}
				<span class="keys">
					{#each next.blockers as b (b.key)}
						{#if b.href}<a class="p-link p-mono" href={b.href} data-merge-blocker={b.key}>{b.key}</a>{:else}<span class="p-mono" data-merge-blocker={b.key}>{b.key}</span>{/if}
						<span class="p-c3">{b.title}</span>
					{/each}
				</span>
			</Alert>
		{/if}
		{#if next.error}<p class="err" role="alert"><Icon name="circle-alert" class="p-i" /> {next.error}</p>{/if}
		<NextStepBar head={next.bar.head} text={next.bar.text} {tone} actions={next.actions} busy={!!next.busy} blocked={next.blocked ?? undefined} onaction={(id) => void next.act(id)} inline />
	</div>
{/if}

<style>
	.next {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s1) 0 var(--s2);
	}
	.keys {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--s1);
		margin-left: var(--s1);
	}
	.closed {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin-bottom: var(--s2);
		padding: var(--s2) var(--s3);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line), var(--shadow-2);
		font-size: var(--text-sm);
	}
	.txt {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		gap: 0 var(--s2);
		min-width: 0;
	}
	/* A narrow column (a phone, the side view): the words over the buttons. */
	@container item (max-width: 560px) {
		.next :global([data-next-step]) {
			flex-wrap: wrap;
		}
		.next :global([data-next-step] > span:has([data-next-text])) {
			flex-basis: 100%;
		}
		.next :global([data-next-step] [data-next-action]),
		.next :global([data-next-step] [data-next-action] .p-btn) {
			flex: 1 1 auto;
		}
	}
	.err {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0;
		padding: var(--s1) var(--s2);
		border-radius: var(--r-2);
		background: var(--panel);
		color: var(--danger-text);
		font-size: var(--text-sm);
	}
</style>
