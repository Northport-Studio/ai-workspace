<script lang="ts">
	/*
	 * The item's next step bar and pull request flow (step W16): the box's next step (`NextStepBar`), the items that
	 * block its merge, the merge queue's options and the close confirm; a closed box reads as done, with its pull
	 * requests and Reopen. Stateless: the `ItemPr` system (or its data and handlers) comes from the route page.
	 */
	import { Alert, Button, ConfirmDialog, Icon, NextStepBar, QueueMergeDialog } from "@yard/shared/ui";
	import type { NextStepView } from "./pr.svelte.ts";

	interface Props {
		next: NextStepView;
		title: string;
		/** The closed box's pull requests, for the closed view. */
		prs?: { url: string; number: number; repo: string; state: string }[];
		closedAt?: string | null;
		waitForChecks?: boolean;
		onreopen?: () => void;
		reopening?: boolean;
		/** Opens the workspace settings where the queue's CI switch is. */
		onsettings?: () => void;
	}

	let { next, title, prs = [], closedAt = null, waitForChecks = false, onreopen, reopening = false, onsettings = () => {} }: Props = $props();

	let expanded = $state(false); // ui-state: a phone shows the bar's whole text, not its first two lines
	/** Long enough to fold on a phone: more than two lines of a 390px screen. */
	const long = $derived(`${next.bar?.head ?? ""}: ${next.bar?.text ?? ""}`.length > 90);
	const tone = $derived(next.bar?.kind === "conflict" || next.bar?.kind === "queue-failed" ? "danger" : next.bar?.kind === "merged" ? "ok" : next.blocked ? "warn" : "default");
</script>

{#if next.closed}
	<section class="p-card closed" data-item-closed>
		<Icon name="archive" class="p-i" />
		<div class="txt">
			<b>The work is closed</b>
			<div class="p-c3">{closedAt ? `Closed ${new Date(closedAt).toLocaleDateString()}. ` : ""}Its box is archived and kept to read; reopen it to work on it again.</div>
			{#if prs.length}
				<div class="prs">
					{#each prs as pr (pr.url)}<a class="p-link" href={pr.url} target="_blank" rel="noreferrer">{pr.repo} #{pr.number} · {pr.state}</a>{/each}
				</div>
			{/if}
		</div>
		{#if onreopen}<Button size="sm" icon="rotate-ccw" loading={reopening} onclick={onreopen} data-item-reopen-box>Reopen</Button>{/if}
	</section>
{:else if next.bar}
	<div class="next" class:folded={long && !expanded} data-item-next-step={next.bar.kind}>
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
		<NextStepBar head={next.bar.head} text={next.bar.text} {tone} actions={next.actions} busy={!!next.busy} blocked={next.blocked ?? undefined} onaction={(id) => void next.act(id)} inline />
		{#if long}
			<button type="button" class="p-link fold" aria-expanded={expanded} onclick={() => (expanded = !expanded)} data-item-next-fold>{expanded ? "Show less" : "Show all"}</button>
		{/if}
		{#if next.error}<p class="p-c2 err" role="alert"><Icon name="circle-alert" class="p-i" /> {next.error}</p>{/if}
	</div>
{/if}

{#if next.dialog === "queue"}
	<QueueMergeDialog titles={[title]} {waitForChecks} busy={next.busy === "queue"} onconfirm={(o) => void next.queue(o)} oncancel={() => next.cancel()} {onsettings} />
{:else if next.dialog === "close"}
	<ConfirmDialog title="Close this work?" body="Its box is archived: the worktrees stop and the pull requests stay as they are. It can be reopened later." confirmLabel="Close" tone="accent" busy={next.busy === "close"} onconfirm={() => void next.confirmClose()} oncancel={() => next.cancel()} />
{/if}

<style>
	.next {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2) var(--s3) 0;
	}
	.keys {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--s1);
		margin-left: var(--s1);
	}
	.closed {
		display: flex;
		align-items: flex-start;
		gap: var(--s2);
		margin: var(--s2) var(--s3) 0;
		padding: var(--s2) var(--s3);
	}
	.txt {
		flex: 1;
		min-width: 0;
	}
	.prs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		margin-top: var(--s1);
		font-size: var(--text-sm);
	}
	/* A phone: the banner stacks, its words over its buttons, instead of squeezing the words beside them. */
	@media (max-width: 640px) {
		.next {
			padding: var(--s2) var(--s2) 0;
		}
		.next :global([data-next-step]) {
			flex-wrap: wrap;
		}
		.next :global([data-next-step] > span:has([data-next-text])) {
			flex-basis: 100%;
		}
		.next :global([data-next-step] [data-next-text]) {
			display: block;
			-webkit-line-clamp: unset;
			line-clamp: unset;
		}
		/* Folded: the banner's words are two lines; Show all opens them. */
		.next.folded :global([data-next-step] [data-next-text]) {
			display: -webkit-box;
			overflow: hidden;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
		.fold {
			display: inline-flex;
			align-self: flex-start;
			align-items: center;
			min-height: 32px;
			font-size: var(--text-sm);
		}
		.next :global([data-next-step] [data-next-action]) {
			flex: 1;
		}
		.next :global([data-next-step] [data-next-action] .p-btn) {
			flex: 1;
		}
	}
	@media (min-width: 641px) {
		.fold {
			display: none;
		}
	}
	.err {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0;
		color: var(--danger-text);
	}
</style>
