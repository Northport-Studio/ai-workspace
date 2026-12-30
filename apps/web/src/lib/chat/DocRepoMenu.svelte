<script lang="ts">
	/* "A repository" in a doc's attach menu: one of the workspace's, as context of the next reply. */
	import { Menu, MenuItem, type WorkRef } from "@yard/shared/ui";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";

	interface Props {
		workspaceId: string;
		/** A doc's chats: only they list the workspace's repositories. */
		doc: boolean;
		/** The menu is open, hanging from this element. */
		anchor: HTMLElement | null;
		onrefs: (refs: WorkRef[]) => unknown;
	}

	let { workspaceId, doc, anchor = $bindable(), onrefs }: Props = $props();

	const docRepoSources = $derived(sourcesOf(workspaceId));
	$effect(() => (doc ? docRepoSources.use() : undefined));
</script>

{#if anchor}
	<Menu {anchor} placement="top-start" width={320} label="Add a repository" onclose={() => (anchor = null)}>
		{#each docRepoSources.repos as mounted (mounted.repo.id)}
			<MenuItem onselect={() => ((anchor = null), void onrefs([{ kind: "repo", id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.slug }]))}><span class="font-mono" data-doc-chat-repo={mounted.repo.fullName}>{mounted.repo.fullName}</span></MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">No repository is in this workspace yet.</p>
		{/each}
	</Menu>
{/if}
