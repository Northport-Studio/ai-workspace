<script lang="ts">
	/*
	 * A project's Context tab: everything its agent works from, as a page. The repositories first, one box each with
	 * their mode, branch, pull request and changes; then the blocks the project took from the board. "Arrange on a
	 * board" shows the same blocks on the project's own board, where they can be moved and edited.
	 */
	import type { Block } from "@yard/shared/canvas";
	import { Button, Icon, Status, Tag } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { ContainerView } from "./view.svelte.ts";

	interface Props {
		container: ContainerDto;
		view: ContainerView | null;
		canEdit: boolean;
		/** Workspace repositories the project does not have yet. */
		addable: { repoId: string; fullName: string }[];
		attaching: string | null;
		/** A picture of a block's file, for previews. */
		fileUrl: (path: string) => string | null;
		onattach: (repoId: string, mode: "worktree" | "readonly") => void;
		onfiles: (repo: string) => void;
		ongit: (repo?: string) => void;
		/** The project's board, for arranging and editing these blocks. */
		onboard: () => void;
		/** The workspace board, to select more blocks. */
		onworkspace: () => void;
		/** Local edits not yet sent back to the workspace board, and the way to send them. */
		localEdits: number;
		syncing: boolean;
		onsync: () => void;
	}

	let { container, view, canEdit, addable, attaching, fileUrl, onattach, onfiles, ongit, onboard, onworkspace, localEdits, syncing, onsync }: Props = $props();

	const repos = $derived(container.repos.filter((repo) => !repo.worktreeRemoved));
	const KIND: Record<string, string> = { note: "Note", image: "Image", file: "File", link: "Link", repo: "Repository", code: "Code", context: "Group", mirror: "Block", chatlog: "Chat log", container: "Project", tree: "Tree" };
	const blocks = $derived((view?.canvas.topLevel ?? []).filter((block) => block.type !== "setup" && block.type !== "container" && block.type !== "repo"));
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

	function detail(block: Block): string | null {
		if (block.type === "link") return block.url;
		if (block.type === "code") return `${block.path}${block.from ? `, lines ${block.from}–${block.to ?? block.from}` : ""}`;
		if (block.type === "file" || block.type === "image") return block.file;
		return null;
	}
</script>

<div class="flex min-h-0 flex-1 flex-col overflow-y-auto" data-project-context>
	<div class="mx-auto flex w-full max-w-[1000px] flex-col gap-8 px-4 py-6 md:px-8">
		<div class="flex flex-wrap items-center gap-2">
			<p class="m-0 min-w-0 flex-1 basis-[300px] text-body text-fg-muted">What the project agent works from: its repositories and the blocks it took from the board.</p>
			<Button variant="secondary" onclick={onworkspace}><Icon name="board" size={16} />Add from workspace</Button>
			<Button variant="secondary" onclick={onboard}><Icon name="note" size={16} />Arrange on a board</Button>
		</div>

		<section class="flex flex-col gap-3" aria-labelledby="context-repos">
			<h2 id="context-repos" class="m-0 text-h3 font-bold">Repositories</h2>
			<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
				{#each repos as repo (repo.slug)}
					{@const diff = repo.additions || repo.deletions ? `+${repo.additions} −${repo.deletions}` : "No changes yet"}
					<article class="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4" data-context-repo={repo.slug}>
						<div class="flex flex-wrap items-center gap-2">
							<Icon name="repo" size={20} class="flex-none text-fg-muted" />
							<h3 class="m-0 min-w-0 flex-1 truncate font-mono text-body font-bold">{repo.fullName}</h3>
							<Tag>{repo.mode === "worktree" ? "Worktree" : "Read-only"}</Tag>
						</div>
						{#if repo.mode === "worktree"}
							<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
								<dt class="text-fg-muted">Branch</dt>
								<dd class="m-0 truncate font-mono">{repo.branch}</dd>
								<dt class="text-fg-muted">Ahead of {repo.base}</dt>
								<dd class="m-0">{plural(repo.aheadBase, "commit")}{repo.behindBase ? `, ${repo.behindBase} behind` : ""}</dd>
								<dt class="text-fg-muted">Changes</dt>
								<dd class="m-0">{diff}{repo.dirty ? `, ${plural(repo.dirty, "file")} not committed` : ""}</dd>
								<dt class="text-fg-muted">Pull request</dt>
								<dd class="m-0">
									{#if repo.pr}
										<a href={repo.pr.url} target="_blank" rel="noopener noreferrer" class="text-accent-text underline">#{repo.pr.number}</a>
										<Status variant="plain" label={repo.pr.state === "merged" ? "Merged" : repo.pr.state === "closed" ? "Closed" : repo.pr.draft ? "Draft" : "Open"} tone={repo.pr.state === "merged" ? "ok" : repo.pr.state === "closed" ? "neutral" : "info"} class="ml-2" />
									{:else}None{/if}
								</dd>
							</dl>
							{#if repo.conflicted.length}<Status label="{plural(repo.conflicted.length, 'file')} in conflict" tone="danger" />{/if}
						{:else}
							<p class="m-0 text-small text-fg-muted">The agent may read and search it on <span class="font-mono">{repo.branch}</span>, never change it.</p>
						{/if}
						<div class="mt-auto flex flex-wrap gap-2">
							<Button variant="secondary" size="sm" onclick={() => onfiles(repo.slug)}>Files</Button>
							<Button variant="secondary" size="sm" onclick={() => ongit(repo.slug)}>Git</Button>
							{#if repo.mode === "readonly" && canEdit}<Button variant="ghost" size="sm" onclick={() => ongit(repo.slug)}>Make worktree</Button>{/if}
						</div>
					</article>
				{/each}
				{#if canEdit}
					<div class="flex flex-col gap-3 rounded-panel border border-dashed border-line-strong p-4" data-context-add-repo>
						<h3 class="m-0 text-body font-bold">Add a repository</h3>
						<p class="m-0 text-small text-fg-muted"><b class="text-fg">Worktree</b>: the project gets its own branch and pull request. <b class="text-fg">Read-only</b>: the agent may read and search it, never change it.</p>
						{#each addable as repo (repo.repoId)}
							<div class="flex flex-wrap items-center gap-2">
								<span class="min-w-0 flex-1 truncate font-mono text-small">{repo.fullName}</span>
								<Button variant="secondary" size="sm" loading={attaching === repo.repoId} disabled={!!attaching} onclick={() => onattach(repo.repoId, "worktree")}>Add as worktree</Button>
								<Button variant="ghost" size="sm" disabled={!!attaching} onclick={() => onattach(repo.repoId, "readonly")}>Add read-only</Button>
							</div>
						{:else}
							<p class="m-0 text-small text-fg-muted">Every repository of the workspace is in this project. Connect more on the board (More, then Repository).</p>
						{/each}
					</div>
				{/if}
			</div>
		</section>

		<section class="flex flex-col gap-3" aria-labelledby="context-blocks">
			<div class="flex flex-wrap items-center gap-2">
				<h2 id="context-blocks" class="m-0 flex-1 text-h3 font-bold">From the workspace</h2>
				{#if localEdits > 0 && canEdit}
					<span class="text-small text-fg-muted">{plural(localEdits, "block")} edited here</span>
					<Button variant="secondary" size="sm" loading={syncing} onclick={onsync}>Send update</Button>
				{/if}
			</div>
			{#if !view}
				<p class="m-0 text-body text-fg-muted">Setting up the project: its directory, linked blocks and worktrees.</p>
			{:else if blocks.length === 0}
				<p class="m-0 rounded-panel border border-dashed border-line-strong p-4 text-body text-fg-muted">No blocks yet. Select notes, files or links on the board and add them to this project, or write a note here.</p>
			{:else}
				<ul class="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2 xl:grid-cols-3">
					{#each blocks as block (block.id)}
						{@const info = detail(block)}
						{@const picture = block.type === "image" ? fileUrl(block.file) : null}
						<li class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface" data-context-block={block.id}>
							{#if picture}<img src={picture} alt={view.canvas.titleOf(block) || "Image"} class="h-40 w-full border-b border-line bg-bg-subtle object-cover" loading="lazy" />{/if}
							<div class="flex flex-col gap-2 p-4">
								<div class="flex items-center gap-2"><Tag>{KIND[block.type] ?? "Block"}</Tag></div>
								<h3 class="m-0 text-body font-bold">{view.canvas.titleOf(block) || "Untitled"}</h3>
								{#if info}<p class="m-0 truncate font-mono text-small text-fg-muted">{info}</p>{/if}
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
</div>
