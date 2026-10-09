<script lang="ts">
	/*
	 * A project's Context tab: everything its agent works from, as a page. The repositories first, one box each with
	 * their mode, branch, pull request and changes, linked to GitHub and the Git tab; then the blocks the project took
	 * from the board, as cards that open (a note in its editor); then the files uploaded to it. "Arrange on a board"
	 * shows the same blocks on the project's own board, where they can be moved and edited.
	 */
	import type { Block } from "@yard/shared/canvas";
	import { githubRepoUrl } from "@yard/shared";
	import { Button, Icon, IconButton, Spinner, Status, Tag } from "@yard/shared/ui";
	import ExpandOverlay from "#lib/canvas/ExpandOverlay.svelte";
	import { displayUrl } from "#lib/canvas/canvas.svelte.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { uploadName, type ProjectUploads } from "./project-uploads.svelte.ts";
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
		/** "Add from workspace": the dialog that picks more blocks from the board. */
		onworkspace: () => void;
		/** Takes a linked block out of the project. */
		onunlink: (blockId: string) => void;
		/** The files uploaded to the project, and where the Files tab shows one. */
		uploads: ProjectUploads | null;
		fileHref: (path: string) => string;
		/** Local edits not yet sent back to the workspace board, and the way to send them. */
		localEdits: number;
		syncing: boolean;
		onsync: () => void;
	}

	let { container, view, canEdit, addable, attaching, fileUrl, onattach, onfiles, ongit, onboard, onworkspace, onunlink, uploads, fileHref, localEdits, syncing, onsync }: Props = $props();

	const repos = $derived(container.repos.filter((repo) => !repo.worktreeRemoved));
	const KIND: Record<string, string> = { note: "Note", image: "Image", file: "File", link: "Link", repo: "Repository", code: "Code", context: "Group", mirror: "Block", chatlog: "Chat log", container: "Project", tree: "Tree" };
	const blocks = $derived((view?.canvas.topLevel ?? []).filter((block) => block.type !== "setup" && block.type !== "container" && block.type !== "repo"));
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

	const linked = $derived(new Set(container.links));
	/** A card was opened: the block's own window (a note's editor) over the page, as on the board. */
	let opened = $state(false);

	function open(block: Block) {
		if (!view) return;
		view.canvas.expand(block.id);
		opened = true;
	}

	/** A note's first lines under its title. */
	function noteLines(block: Block): string[] {
		if (!view || block.type !== "note") return [];
		return view.canvas.notePreview(block.id).lines.slice(1, 4);
	}

	let picker = $state<HTMLInputElement>();
	let dragging = $state(0);
	function dropped(event: DragEvent) {
		event.preventDefault();
		dragging = 0;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length && uploads) void uploads.upload(files);
	}

	function detail(block: Block): string | null {
		if (block.type === "link") return displayUrl(block.url);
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
							<h3 class="m-0 min-w-0 flex-1 truncate font-mono text-body font-bold">
								<a href={githubRepoUrl(repo.fullName)} target="_blank" rel="noopener noreferrer" class="text-fg underline-offset-2 hover:underline" title="Open {repo.fullName} on GitHub" data-context-repo-link>{repo.fullName}</a>
							</h3>
							<Tag>{repo.mode === "worktree" ? "Worktree" : "Read-only"}</Tag>
						</div>
						{#if repo.mode === "worktree"}
							<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
								<dt class="text-fg-muted">Branch</dt>
								<dd class="m-0 flex min-w-0 items-center gap-2">
									{#if repo.pushed}
										<a href="{githubRepoUrl(repo.fullName)}/tree/{repo.branch.split('/').map(encodeURIComponent).join('/')}" target="_blank" rel="noopener noreferrer" class="min-w-0 truncate font-mono text-accent-text underline" title="The branch on GitHub" data-context-branch-link>{repo.branch}</a>
									{:else}
										<span class="min-w-0 truncate font-mono">{repo.branch}</span><span class="flex-none text-fg-muted" data-context-branch-unpushed>not pushed</span>
									{/if}
								</dd>
								<dt class="text-fg-muted">Ahead of {repo.base}</dt>
								<dd class="m-0">{plural(repo.aheadBase, "commit")}{repo.behindBase ? `, ${repo.behindBase} behind` : ""}</dd>
								<dt class="text-fg-muted">Changes</dt>
								<dd class="m-0">
									<button type="button" class="cursor-pointer border-none bg-transparent p-0 text-left text-small text-accent-text underline" title="Open {repo.slug} in the Git tab" data-context-changes-link onclick={() => ongit(repo.slug)}>{diff}{repo.dirty ? `, ${plural(repo.dirty, "file")} not committed` : ""}</button>
								</dd>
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
						{@const picture = block.type === "image" ? fileUrl(block.file) : block.type === "link" && block.image ? block.image : null}
						{@const lines = noteLines(block)}
						<li class="group relative flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface transition-colors duration-150 hover:border-line-strong" data-context-block={block.id}>
							<button type="button" class="flex min-w-0 flex-1 cursor-pointer flex-col border-none bg-transparent p-0 text-left text-fg" aria-label="Open {view.canvas.titleOf(block) || 'Untitled'}" onclick={() => open(block)}>
								{#if picture}<img src={picture} alt="" class="h-40 w-full border-b border-line bg-bg-subtle object-cover" loading="lazy" />{/if}
								<span class="flex min-w-0 flex-col gap-2 p-4">
									<span class="flex items-center gap-2"><Tag>{KIND[block.type] ?? "Block"}</Tag>{#if block.localEdit}<span class="text-small text-fg-muted">Edited here</span>{/if}</span>
									<span class="text-body font-bold">{view.canvas.titleOf(block) || "Untitled"}</span>
									{#if lines.length}
										<span class="line-clamp-3 whitespace-pre-line text-small text-fg-muted" data-context-note-preview>{lines.join("\n")}</span>
									{:else if block.type === "note"}
										<span class="text-small text-fg-muted">Empty note</span>
									{/if}
									{#if block.type === "link" && block.description}<span class="line-clamp-2 text-small text-fg-muted">{block.description}</span>{/if}
									{#if info}<span class="truncate font-mono text-small text-fg-muted">{info}</span>{/if}
								</span>
							</button>
							{#if canEdit && linked.has(block.id)}
								<span class="absolute right-2 top-2 rounded-control bg-surface opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover:opacity-100" data-context-unlink>
									<IconButton label="Remove from this project" onclick={() => onunlink(block.id)}><Icon name="close" size={16} /></IconButton>
								</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		{#if uploads}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<section
				class={["flex flex-col gap-3 rounded-panel", dragging > 0 && "outline-2 outline-offset-4 outline-dashed outline-focus"]}
				aria-labelledby="context-files"
				data-context-files={uploads.files.length}
				ondragenter={(event) => canEdit && event.dataTransfer?.types.includes("Files") && (event.preventDefault(), (dragging += 1))}
				ondragover={(event) => canEdit && event.dataTransfer?.types.includes("Files") && event.preventDefault()}
				ondragleave={() => (dragging = Math.max(0, dragging - 1))}
				ondrop={(event) => canEdit && dropped(event)}
			>
				<div class="flex flex-wrap items-center gap-2">
					<!-- The button sits by the heading: the right end of the page is where the chat's bar floats. -->
					<h2 id="context-files" class="m-0 text-h3 font-bold">Files</h2>
					{#if canEdit}
						<Button variant="secondary" onclick={() => picker?.click()}><Icon name="upload" size={16} />Upload files</Button>
						<input
							bind:this={picker}
							type="file"
							multiple
							hidden
							aria-label="Upload files to this project"
							onchange={(event) => {
								const files = [...(event.currentTarget.files ?? [])];
								event.currentTarget.value = "";
								if (files.length) void uploads.upload(files);
							}}
						/>
					{/if}
				</div>
				{#if uploads.files.length === 0 && uploads.uploading.length === 0}
					<p class="m-0 rounded-panel border border-dashed border-line-strong p-4 text-body text-fg-muted">
						{!uploads.loaded ? "Reading the project's files…" : canEdit ? "No files yet. Upload files, or drop them here: they go into the project's uploads folder, where the agent can read them." : "No files uploaded to this project."}
					</p>
				{:else}
					<ul class="m-0 flex list-none flex-col rounded-panel border border-line bg-surface p-0">
						{#each uploads.uploading as item (item.id)}
							<li class="flex min-h-11 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0" data-context-uploading>
								<Spinner size={14} />
								<span class="min-w-0 flex-1 truncate text-body">{item.name}</span>
								<span class="flex-none tabular-nums text-small text-fg-muted" role="progressbar" aria-label="Uploading {item.name}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.progress * 100)}>{Math.round(item.progress * 100)}%</span>
							</li>
						{/each}
						{#each uploads.files as path (path)}
							<li class="flex min-h-11 items-center gap-3 border-b border-line px-4 py-1 last:border-b-0" data-context-file={path}>
								<Icon name="file" size={16} class="flex-none text-fg-muted" />
								<a href={fileHref(path)} class="min-w-0 flex-1 truncate text-body text-fg underline-offset-2 hover:underline" title={path}>{uploadName(path)}</a>
								{#if canEdit}<IconButton label="Remove {uploadName(path)}" disabled={uploads.removing === path} onclick={() => void uploads.remove(path)}><Icon name="trash" size={16} /></IconButton>{/if}
							</li>
						{/each}
					</ul>
				{/if}
				{#if uploads.error}<p class="m-0 text-small text-danger-text" role="alert">{uploads.error}</p>{/if}
			</section>
		{/if}
	</div>
</div>

{#if opened && view?.canvas.expanded}
	<ExpandOverlay canvas={view.canvas} />
{/if}
