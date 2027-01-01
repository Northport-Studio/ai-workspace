<script lang="ts">
	/*
	 * A doc's right column (plan A29, design §2.2): Comments, with the Open / Resolved filter, the passage each one is
	 * on, and an agent's answer as a proposal with Apply and See run; and Agent changes, every edit agents proposed or
	 * made, by run. On a phone it is the Comments sheet (`#sh-comments`). The page hands in the systems.
	 */
	import type { Snippet } from "svelte";
	import type { CommentThread } from "@yard/shared/contract";
	import { Button, Icon, TabBar } from "@yard/shared/ui";
	import { agentName } from "#lib/chat/agent-choice.svelte.ts";
	import ObjectCommentsView from "#lib/comments/ObjectCommentsView.svelte";
	import type { ObjectComments } from "#lib/comments/object-comments.svelte.ts";
	import type { CommentMember } from "#lib/comments/thread-items.ts";
	import AgentChanges from "./AgentChanges.svelte";
	import { firstLine, type AgentChangeRun, type DocEdit } from "./agent-changes.svelte.ts";

	export type DocAsideTab = "comments" | "changes" | "research";

	interface Props {
		/** A research doc's Research tab (wave 17): first of the tabs when given. */
		research?: Snippet;
		tab: DocAsideTab;
		ontab: (tab: DocAsideTab) => void;
		title: string;
		comments: ObjectComments;
		members?: readonly CommentMember[];
		me?: string;
		canWrite?: boolean;
		canEdit?: boolean;
		runs: readonly AgentChangeRun[];
		changesLoading?: boolean;
		busy?: string | null;
		/** What an agent proposed in answer to a thread. */
		proposalsFor: (thread: CommentThread) => DocEdit[];
		onapply: (thread: CommentThread) => void;
		onaccept: (id: string) => void;
		onreject: (id: string) => void;
		onundo: (id: string) => void;
		onacceptrun: (runId: string) => void;
		onseerun: (chatId: string) => void;
		onplace?: (thread: CommentThread) => void;
		onfromfiles?: (key: string) => void;
	}

	let { research, tab, ontab, title, comments, members = [], me, canWrite = false, canEdit = false, runs, changesLoading = false, busy = null, proposalsFor, onapply, onaccept, onreject, onundo, onacceptrun, onseerun, onplace, onfromfiles }: Props = $props();

	const waiting = $derived(runs.reduce((n, run) => n + run.proposed, 0));
</script>

<div class="aside" data-doc-aside={tab}>
	<TabBar
		label="Doc side panel"
		value={tab}
		onchange={(value) => ontab(value === "changes" ? "changes" : value === "research" && research ? "research" : "comments")}
		items={[
			...(research ? [{ value: "research", label: "Research" }] : []),
			{ value: "comments", label: "Comments", count: comments.open.length || undefined },
			{ value: "changes", label: research ? "Changes" : "Agent changes", count: waiting || undefined },
		]}
	/>
	{#if tab === "research" && research}
		{@render research()}
	{:else if tab === "comments" || tab === "research"}
		<ObjectCommentsView {comments} {title} {members} {me} {canWrite} {onplace} {onfromfiles} filter placeholder="Comment on {title}… (select text to comment on a passage, @ an agent to ask it)">
			{#snippet extra(thread)}
				{@const proposals = proposalsFor(thread)}
				{#if proposals.length}
					{@const first = proposals[0]!}
					<div class="proposal" data-thread-proposal={first.id}>
						<div class="who"><Icon name="bot" size={14} />{first.agent ? agentName(first.agent) : "An agent"} proposed {proposals.length === 1 ? "a change" : `${proposals.length} changes`}</div>
						<div class="change">
							{#if first.before.trim()}<del>{firstLine(first.before)}</del>{/if}
							{#if first.after.trim()}<ins>{firstLine(first.after)}</ins>{/if}
						</div>
						<div class="acts">
							<Button size="sm" variant="ghost" icon="external-link" onclick={() => onseerun(first.chatId)}>See run</Button>
							{#if canEdit}<Button size="sm" variant="primary" icon="check" loading={busy === first.id || busy === "all"} disabled={busy !== null} onclick={() => onapply(thread)}>Apply</Button>{/if}
						</div>
					</div>
				{/if}
			{/snippet}
		</ObjectCommentsView>
	{:else}
		<AgentChanges {runs} loading={changesLoading} {busy} {canEdit} {onaccept} {onreject} {onundo} {onacceptrun} onopenrun={onseerun} />
	{/if}
</div>

<style>
	.aside {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.proposal {
		margin-top: var(--s2);
		padding: var(--s2);
		border-radius: var(--r-2);
		background: var(--accent-soft);
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: var(--text-sm);
	}
	.who {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--accent-text);
		font-weight: 500;
	}
	.change {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.change del,
	.change ins {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.change del {
		color: var(--danger-text);
	}
	.change ins {
		text-decoration: none;
		color: var(--success-text);
	}
	.acts {
		display: flex;
		justify-content: flex-end;
		gap: 4px;
	}
</style>
