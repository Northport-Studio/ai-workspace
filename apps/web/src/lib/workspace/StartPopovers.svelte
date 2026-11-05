<script lang="ts">
	/* What hangs from the `start` Composer: the agent picker, the repositories, the context picker and a chip's branch. */
	import { Icon, Menu, MenuItem } from "@yard/shared/ui";
	import BranchChoicePopover from "#lib/container/BranchChoicePopover.svelte";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import { repoChoice } from "#lib/code/repo-choice.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import ContextDialog from "./ContextDialog.svelte";
	import type { WorkDraft } from "./work-draft.svelte.ts";

	interface Props {
		draft: WorkDraft;
	}

	let { draft }: Props = $props();
	const session = $derived(draft.session);
	const agent = $derived(draft.agent);
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
</script>

{#if agent.anchor}
	<AgentPickerPopover {agent} anchor={agent.anchor} onclose={() => (agent.anchor = null)} />
{/if}

{#if draft.repoMenu}
	<Menu anchor={draft.repoMenu} placement="top-start" width={280} label="A repository" onclose={() => (draft.repoMenu = null)}>
		{#each sources.repos as mounted (mounted.repo.id)}
			{@const choice = repoChoice(mounted)}
			<MenuItem disabled={choice.disabled} onselect={() => ((draft.repoMenu = null), draft.add({ kind: "repo", id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName }))}>
				{#snippet leading()}<Icon name="branch" size={16} class="flex-none text-fg-muted" />{/snippet}
				<span class="flex min-w-0 flex-1 items-center gap-2" title={choice.reason ?? undefined}>
					<span class="truncate" data-work-repo={mounted.repo.id}>{mounted.repo.fullName}</span>
					{#if choice.note}<span class="ml-auto flex-none text-small {choice.tone === 'danger' ? 'text-danger-text' : 'text-fg-muted'}" data-work-repo-state={mounted.repo.id}>{choice.note}</span>{/if}
				</span>
			</MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-small text-fg-muted">No repositories on this workspace yet.</p>
		{/each}
	</Menu>
{/if}

{#if draft.picking}
	<ContextDialog {session} initial={draft.refs} onconfirm={(refs) => ((draft.picking = false), draft.setRefs(refs))} onclose={() => (draft.picking = false)} />
{/if}

<BranchChoicePopover choices={draft.branchChoices} {sources} />
