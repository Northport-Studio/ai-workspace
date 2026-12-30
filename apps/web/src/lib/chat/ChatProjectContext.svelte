<script lang="ts">
	/* A project chat adds context: blocks from a board ("Blocks into this project"), a repository ("Repository…"). */
	import { Menu, MenuItem, type WorkRef } from "@yard/shared/ui";
	import ContextDialog from "#lib/workspace/ContextDialog.svelte";
	import { blockRefs } from "#lib/workspace/context-ref.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { ChatController } from "./chat.svelte.ts";
	import type { ScopeContainer } from "./chat-panel.ts";
	import type { WorkspaceSession } from "./panel-env.ts";

	interface Props {
		session: WorkspaceSession;
		chat: ChatController | null;
		scopeContainer: ScopeContainer | null;
		/** "Repository…": the paperclip its menu hangs from. */
		repoMenuAnchor: HTMLElement | null;
		/** "Blocks into this project": the picker is open. */
		pickingBlocks: boolean;
	}

	let { session, chat, scopeContainer, repoMenuAnchor = $bindable(), pickingBlocks = $bindable() }: Props = $props();

	const projectSources = $derived(scopeContainer ? sourcesOf(scopeContainer.workspaceId) : null);
	$effect(() => projectSources?.use());
	/** The workspace's repositories the project does not have yet. */
	const addableRepos = $derived(
		scopeContainer && projectSources ? projectSources.repos.filter((mounted) => mounted.status !== "error" && !scopeContainer.repos.some((repo) => repo.repoId === mounted.repo.id)).map((mounted) => ({ repoId: mounted.repo.id, fullName: mounted.repo.fullName })) : [],
	);
	const linkingBlocks = $derived(!!scopeContainer && !!session.containerState?.isBusy(scopeContainer.id, "link"));

	/** Links the picked blocks to the project, tab by tab, as the project page does; each is a chip until the next message. */
	async function linkBlocks(refs: WorkRef[]) {
		const containers = session.containerState;
		const current = chat;
		if (!scopeContainer || !containers || !current || refs.length === 0) return;
		const bySheet = new Map<string | null, WorkRef[]>();
		for (const ref of refs) bySheet.set(ref.sheetId ?? null, [...(bySheet.get(ref.sheetId ?? null) ?? []), ref]);
		const linked: WorkRef[] = [];
		for (const [sheetId, group] of bySheet) {
			if (await containers.link(scopeContainer.id, group.map((ref) => ref.id), sheetId)) linked.push(...group);
			else session.toast(containers.error ?? "The blocks could not be added.", "error");
		}
		if (!linked.length) return;
		pickingBlocks = false;
		current.addLinked(linked.map((ref) => ({ kind: "block", id: ref.id, label: ref.label.slice(0, 22) || "Untitled" })));
		session.toast(linked.length === 1 ? "Added 1 block to the project" : `Added ${linked.length} blocks to the project`);
	}

	async function attachRepo(repoId: string, fullName: string, mode: "worktree" | "readonly") {
		const containers = session.containerState;
		const current = chat;
		repoMenuAnchor = null;
		if (!scopeContainer || !containers || !current) return;
		if (!(await containers.attachRepos(scopeContainer.id, [{ repoId, mode }]))) return session.toast(containers.error ?? "The repository could not be added.", "error");
		current.addLinked([{ kind: "repository", id: repoId, label: fullName.split("/").pop() ?? fullName, name: fullName }]);
		session.toast(mode === "worktree" ? "Worktree ready" : "Repository added, read-only");
	}
</script>

{#if repoMenuAnchor && scopeContainer}
	<Menu anchor={repoMenuAnchor} placement="top-start" width={340} label="Add a repository" onclose={() => (repoMenuAnchor = null)}>
		{#each addableRepos as repo (repo.repoId)}
			<MenuItem onselect={() => void attachRepo(repo.repoId, repo.fullName, "worktree")}><span data-chat-add-repo={repo.fullName}><span class="font-mono">{repo.fullName}</span>, as a worktree</span></MenuItem>
			<MenuItem onselect={() => void attachRepo(repo.repoId, repo.fullName, "readonly")}><span><span class="font-mono">{repo.fullName}</span>, read-only</span></MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Every repository of the workspace is in this project. Connect more from Pinned, a doc or a canvas.</p>
		{/each}
	</Menu>
{/if}

{#if pickingBlocks && scopeContainer}
	<ContextDialog {session} only="blocks" title="Add blocks" description="Pick the blocks this project should work from. Your next message tells the agent they were added." initial={[]} taken={scopeContainer.links} confirm={(count) => (count === 1 ? "Add 1 block" : `Add ${count} blocks`)} busy={linkingBlocks} onconfirm={(refs) => void linkBlocks(blockRefs(refs))} onclose={() => (pickingBlocks = false)} />
{/if}
