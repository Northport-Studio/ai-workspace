<script lang="ts">
	/*
	 * A doc's Agent changes (plan A29, design §2.2): what agents proposed and made, grouped by the run that did it,
	 * newest first. A proposal has Accept and Reject; an edit in the doc has Undo; a run with several proposals has
	 * Accept all, and See run opens the chat it came from. Drawn in the doc's right column (beside Comments), opened
	 * from the save-state chip ("Claude changed 3 sections"), and in a dialog on the old doc shell.
	 */
	import { Button, Icon, Spinner } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { firstLine, type AgentChangeRun } from "./agent-changes.svelte.ts";

	interface Props {
		runs: readonly AgentChangeRun[];
		loading?: boolean;
		/** The edit being decided, or "all" for a run. */
		busy?: string | null;
		canEdit?: boolean;
		onaccept: (id: string) => void;
		onreject: (id: string) => void;
		onundo: (id: string) => void;
		onacceptrun: (runId: string) => void;
		/** See run: the chat the run came from. */
		onopenrun: (chatId: string) => void;
	}

	let { runs, loading = false, busy = null, canEdit = false, onaccept, onreject, onundo, onacceptrun, onopenrun }: Props = $props();

	const WORD = { applied: "Applied", accepted: "Accepted", undone: "Undone", proposed: "Proposed" } as const;
	const TONE = { applied: "success", accepted: "success", undone: "outline", proposed: "accent" } as const;
</script>

<div class="changes" data-agent-changes>
	{#if loading && !runs.length}
		<div class="wait"><Spinner size={14} /></div>
	{:else if !runs.length}
		<p class="p-c3 empty" data-agent-changes-empty>No agent has changed this doc yet. Ask one with ⌘J, or @ an agent in a comment.</p>
	{/if}
	{#each runs as run (run.id)}
		<section class="run" data-agent-run={run.id}>
			<header class="head">
				<Icon name="bot" size={14} />
				<span class="who">{run.agent}{run.userName ? ` for ${run.userName}` : ""}</span>
				<span class="p-c3">{relativeTime(run.createdAt)}</span>
				<span class="grow"></span>
				<Button size="sm" variant="ghost" icon="external-link" onclick={() => onopenrun(run.chatId)}>See run</Button>
			</header>
			<ul class="edits">
				{#each run.edits as edit (edit.id)}
					<li class="edit" data-agent-change={edit.state}>
						<div class="text">
							{#if edit.before.trim()}<del class="before">{firstLine(edit.before)}</del>{/if}
							{#if edit.after.trim()}<ins class="after" class:gone={edit.state === "undone"}>{firstLine(edit.after)}</ins>{/if}
						</div>
						<div class="row">
							<span class="p-badge {TONE[edit.state]}">{WORD[edit.state]}</span>
							<span class="grow"></span>
							{#if canEdit && edit.state === "proposed"}
								<Button size="sm" variant="ghost" icon="x" disabled={busy !== null} onclick={() => onreject(edit.id)}>Reject</Button>
								<Button size="sm" variant="secondary" icon="check" loading={busy === edit.id} disabled={busy !== null && busy !== edit.id} onclick={() => onaccept(edit.id)}>Accept</Button>
							{:else if canEdit && (edit.state === "applied" || edit.state === "accepted")}
								<span data-agent-change-undo><Button size="sm" variant="ghost" icon="undo-2" loading={busy === edit.id} disabled={busy !== null && busy !== edit.id} onclick={() => onundo(edit.id)}>Undo</Button></span>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
			{#if canEdit && run.proposed > 1}
				<div class="all"><Button size="sm" variant="primary" icon="check" loading={busy === "all"} disabled={busy !== null && busy !== "all"} onclick={() => onacceptrun(run.id)}>Accept all {run.proposed}</Button></div>
			{/if}
		</section>
	{/each}
</div>

<style>
	.changes {
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow: auto;
	}
	.wait {
		display: grid;
		place-items: center;
		padding: var(--s5);
	}
	.empty {
		margin: 0;
		padding: var(--s4) var(--s3);
		font-size: var(--text-sm);
	}
	.run {
		border-bottom: 1px solid var(--line);
		padding: var(--s3);
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.head {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.who {
		font-weight: 500;
		color: var(--text);
	}
	.grow {
		flex: 1;
	}
	.edits {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.edit {
		border-radius: var(--r-2);
		background: var(--sunken);
		padding: var(--s2);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: var(--text-sm);
		min-width: 0;
	}
	.before,
	.after {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-decoration: none;
	}
	.before {
		color: var(--danger-text);
		text-decoration: line-through;
	}
	.after {
		color: var(--success-text);
	}
	.after.gone {
		color: var(--text-3);
		text-decoration: line-through;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.all {
		display: flex;
		justify-content: flex-end;
	}
</style>
