<script lang="ts">
	/* What hangs from the `start` Composer: the agent picker, the repositories, the context picker and a chip's branch. */
	import { goto } from "$app/navigation";
	import { AgentMenu, Icon, Menu, MenuItem } from "@yard/shared/ui";
	import BranchChoicePopover from "#lib/container/BranchChoicePopover.svelte";
	import { repoChoice } from "#lib/code/repo-choice.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import ContextDialog from "./ContextDialog.svelte";
	import MachineMenu from "./MachineMenu.svelte";
	import type { WorkDraft } from "./work-draft.svelte.ts";

	interface Props {
		draft: WorkDraft;
	}

	let { draft }: Props = $props();
	const session = $derived(draft.session);
	const agent = $derived(draft.agent);
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	const inContext = $derived(new Set(draft.contextRepoIds));
</script>

{#if agent.anchor}
	<AgentMenu
		anchor={agent.anchor}
		agents={agent.agents}
		selected={agent.provider ? [agent.provider] : []}
		model={agent.model}
		efforts={agent.efforts}
		effort={agent.effort}
		onpick={(id, model) => agent.select(id, model ?? (id === agent.provider ? agent.model : (agent.agents.find((one) => one.id === id)?.models[0]?.id ?? "")))}
		oneffort={(effort) => agent.setEffort(effort)}
		onconnect={() => void goto("/account#agents")}
		onclose={() => (agent.anchor = null)}
	/>
{/if}

{#if draft.machine.anchor}
	<MachineMenu choice={draft.machine} />
{/if}

{#if draft.repoMenu}
	<Menu anchor={draft.repoMenu} placement="bottom-start" width={300} label="Repository" onclose={() => (draft.repoMenu = null)}>
		{#each sources.repos as mounted (mounted.repo.id)}
			{@const choice = repoChoice(mounted)}
			<MenuItem disabled={choice.disabled} checked={inContext.has(mounted.repo.id)} onselect={() => ((draft.repoMenu = null), !inContext.has(mounted.repo.id) && draft.add({ kind: "repo", id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName }))}>
				{#snippet leading()}<Icon name="book-marked" size={16} class="flex-none" />{/snippet}
				<span class="flex min-w-0 flex-1 items-center gap-2" title={choice.reason ?? undefined}>
					<span class="truncate" data-work-repo={mounted.repo.id}>{mounted.repo.fullName}</span>
					{#if choice.note}<span class="ml-auto flex-none text-(length:--text-sm)/(--lh) {choice.tone === 'danger' ? 'text-danger-text' : 'text-(--text-2)'}" data-work-repo-state={mounted.repo.id}>{choice.note}</span>{/if}
				</span>
			</MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">No repositories on this workspace yet.</p>
		{/each}
	</Menu>
{/if}

{#if draft.picking}
	<ContextDialog {session} initial={draft.refs} onconfirm={(refs) => ((draft.picking = false), draft.setRefs(refs))} onclose={() => (draft.picking = false)} />
{/if}

<BranchChoicePopover choices={draft.branchChoices} {sources} />
