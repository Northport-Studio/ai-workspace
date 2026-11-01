<script lang="ts">
	/* Attached: what the project was given and linked, its repositories, and what it made. */
	import { goto } from "$app/navigation";
	import { Button, Icon, IconButton, PageCard, ProjectRow, Spinner, Status, Tag } from "@yard/shared/ui";
	import ProjectOutputs from "#lib/monitors/ProjectOutputs.svelte";
	import ProjectPrototypes from "#lib/canvas/ProjectPrototypes.svelte";
	import { blockIcon } from "#lib/canvas/list-rows.ts";
	import { worktreeLine, worktreesCount } from "#lib/container/project-page.ts";
	import { LINKED_ICON, LINKED_KIND, type ProjectPage } from "./project.svelte.ts";

	interface Props {
		project: ProjectPage;
	}

	let { project }: Props = $props();
	const container = $derived(project.container!);
	const view = $derived(project.view);
	const canEdit = $derived(project.canEdit);
	const narrow = $derived(project.phone);
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	const HEAD = "inline-flex h-8 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:h-11";
	const LINK = "min-h-6 border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
	let fileInput = $state<HTMLInputElement | null>(null);
</script>

<input bind:this={fileInput} type="file" multiple class="hidden" aria-label="Attach files to the project" data-context-attach-input onchange={(event) => {
	const files = [...(event.currentTarget.files ?? [])];
	event.currentTarget.value = "";
	project.attachFiles(files);
}} />

<div class="flex min-w-0 flex-col gap-4 p-5 max-sm:p-4" data-project-context-tab>
	{#if project.startedText || project.source}
		<p class="m-0 text-small text-fg-muted" data-project-started>
			{project.startedText}
			{#if project.source}{" "}<button type="button" class={LINK} data-spec-source onclick={project.openSource}>Open it</button>{/if}
		</p>
	{/if}
	<PageCard title="Attached" id="context" flush data={{ "data-project-section": "context", "data-project-card": "context", "data-project-context": "" }}>
		{#snippet aside()}
			{#if canEdit}
				{#if view}<button type="button" class={HEAD} data-context-add onclick={() => (project.picking = true)}><Icon name="plus" size={16} class="text-fg-muted" />Add blocks</button>{/if}
				{#if container.status !== "creating"}
					<button type="button" class={HEAD} disabled={project.attachments.uploading > 0 || project.offline} title={project.offline ? "The runner is offline: files can be attached when it is back." : undefined} data-context-attach onclick={() => fileInput?.click()}>
						{#if project.attachments.uploading > 0}<Spinner size={14} />{:else}<Icon name="paperclip" size={16} class="text-fg-muted" />{/if}Attach
					</button>
				{/if}
			{/if}
		{/snippet}
		{#if !view}
			<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-context-state="loading"><Spinner size={14} />Setting up the project: its directory and the blocks it links.</p>
		{:else if view.canvas.sync === "unavailable" && project.contextBlocks.length === 0}
			<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="error">The project's context cannot be read right now{project.offline ? ": the runner is offline." : "."}</p>
		{:else if view.canvas.sync !== "synced" && project.contextBlocks.length === 0}
			<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-context-state="loading"><Spinner size={14} />Reading what the project links.</p>
		{:else}
			{#if project.localEdits.length > 0 && canEdit}
				<div class="flex flex-wrap items-center gap-2 bg-warn-bg px-4 py-2 text-small text-fg" data-local-edits={project.localEdits.length}>
					<span class="min-w-0 flex-1 basis-[200px]">{plural(project.localEdits.length, "block")} edited here. The workspace still has the text from before.</span>
					<Button variant="secondary" size="sm" disabled={project.syncing} onclick={() => void project.discardEdits()}>Discard</Button>
					<Button variant="secondary" size="sm" loading={project.syncing} onclick={() => void project.syncEdits()}>Send back</Button>
				</div>
			{/if}
			{#each project.linkedBlocks as block (block.id)}
				<ProjectRow icon={blockIcon(block.type)} kind={project.blockKind(block)} title={project.titleOf(block)} mono={block.type === "code" || block.type === "file"} sub={project.rowSub(block)} onopen={() => view?.canvas.expand(block.id)} data={{ "data-context-block": block.id, "data-context-kind": block.type }}>
					{#if block.localEdit}<span class="text-fg-muted">Edited here</span>{/if}
					{#if canEdit && view.canvas.canTake(block)}<span data-context-take><Button variant="ghost" size="sm" onclick={() => view?.canvas.askTake([block.id])}>Take into workspace</Button></span>{/if}
					{#if canEdit && project.linkedIds.has(block.id)}<span data-context-unlink><IconButton label="Remove {project.titleOf(block)} from the context" size={narrow ? 44 : 32} variant="bare" onclick={() => void project.unlinkBlock(block.id)}><Icon name="close" size={16} /></IconButton></span>{/if}
				</ProjectRow>
			{/each}
		{/if}
		{#each project.given as row (row.key)}
			<ProjectRow icon={row.icon} kind={row.kind} title={row.title} mono={row.kind === "File"} sub={[row.files.join(", "), row.from ? `from ${row.from}` : ""].filter(Boolean).join(" · ")} data={{ "data-context-given": row.key }} />
		{/each}
		{#each project.attachedFiles as file (file.id)}
			<ProjectRow icon="file" title={file.name} sub={`Attached${file.attachedBy ? ` by ${file.attachedBy.name}` : ""}`} onopen={() => void goto(`${project.hrefFor("files")}&path=${encodeURIComponent(file.path)}`)} data={{ "data-context-attachment": file.id }}>
				{#if canEdit}<span data-context-detach><IconButton label="Remove {file.name} from the context" size={narrow ? 44 : 32} variant="bare" disabled={project.attachments.removing !== null} onclick={() => void project.attachments.remove(container.id, file.id)}><Icon name="close" size={16} /></IconButton></span>{/if}
			</ProjectRow>
		{/each}
		{#if project.attachments.uploading > 0}
			<p class="m-0 flex items-center gap-2 px-4 py-2 text-small text-fg-muted" role="status" data-context-state="attaching"><Spinner size={14} />Attaching {plural(project.attachments.uploading, "file")}.</p>
		{/if}
		{#if view && (view.canvas.sync === "synced" || project.contextBlocks.length > 0) && project.linkedBlocks.length === 0 && project.attachedFiles.length === 0}
			<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="empty">Nothing is linked. {canEdit ? "Add blocks, or attach a file." : "The agent works from the spec alone."}</p>
		{/if}
		<p class="m-0 px-4 pb-2 pt-1 text-small text-fg-muted">The agent reads what you add at its next step.</p>
	</PageCard>

	{#if project.linkedItems.length}
		<PageCard title="Linked" id="linked" flush data={{ "data-project-section": "linked", "data-linked": String(project.linkedItems.length) }}>
			{#snippet aside()}{project.linkedWords}{/snippet}
			{#each project.linkedItems as item (`${item.kind}:${item.id}`)}
				{@const href = project.linkedHref(item)}
				<div class="flex min-h-9 items-center gap-2 px-4 text-small max-sm:min-h-11" data-linked-item={`${item.kind}:${item.id}`}>
					<Icon name={LINKED_ICON[item.kind]} size={14} class="flex-none text-fg-muted" />
					{#if href}<a class="min-w-0 flex-1 truncate text-fg no-underline hover:underline" {href}>{project.linkedTitle(item)}</a>{:else}<span class="min-w-0 flex-1 truncate">{project.linkedTitle(item)}</span>{/if}
					<span class="flex-none text-fg-muted">{LINKED_KIND[item.kind]}</span>
				</div>
			{/each}
		</PageCard>
	{/if}

	{#if project.repos.length > 0 || canEdit}
		<PageCard title="Repositories" id="worktrees" flush data={{ "data-project-section": "worktrees", "data-project-card": "repositories", "data-worktrees": worktreesCount(project.repos) }}>
			{#snippet aside()}
				{#if canEdit && container.status !== "creating"}
					<button type="button" class={HEAD} aria-haspopup="menu" aria-expanded={!!project.repoAnchor} disabled={!!project.attaching} data-add-repo onclick={(event) => (project.repoAnchor = project.repoAnchor ? null : (event.currentTarget as HTMLElement))}>
						{#if project.attaching && !project.repos.some((repo) => repo.repoId === project.attaching)}<Spinner size={14} />{/if}Add a repository
					</button>
				{/if}
			{/snippet}
			{#each project.repos as repo (repo.linkId)}
				{@const line = worktreeLine(repo)}
				{@const meta = [line.changes, repo.mode === "worktree" && !line.pr ? "No pull request" : ""].filter(Boolean)}
				<ProjectRow icon={repo.mode === "readonly" ? "lock" : "branch"} title={repo.fullName} mono sub={narrow ? [line.sub, ...meta].join(", ") : line.sub} subMono={line.subMono && !narrow} meta={narrow ? [] : meta} data={{ "data-worktree-row": repo.slug, "data-worktree-mode": repo.mode }}>
					{#if line.state}<Status label={line.state.label} tone={line.state.tone} />{/if}
					{#if line.pr}<a href={line.pr.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-accent-text underline underline-offset-2 max-sm:min-h-11" data-worktree-pr={repo.pr?.state}>#{line.pr.number}, {line.pr.label.toLowerCase()}</a>{/if}
					{#if repo.mode === "readonly"}
						{#if canEdit}<Button variant="secondary" size="sm" loading={project.attaching === repo.repoId} disabled={!!project.attaching || project.offline} onclick={() => void project.attachRepo(repo.repoId, "worktree")}>Make writable</Button>{:else}<Tag>Read-only</Tag>{/if}
					{:else}
						<button type="button" class={LINK} data-worktree-git onclick={() => void project.showGit(repo.slug)}>Git</button>
					{/if}
				</ProjectRow>
			{:else}
				{#if container.status === "creating" && !project.openable}
					<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-worktrees-state="loading"><Spinner size={14} />Setting up the worktrees.</p>
				{:else}
					<p class="m-0 px-4 py-3 text-body text-fg-muted" data-worktrees-state="empty">No repository is attached: the agent works in this project's own files.{canEdit ? " Add one to give it code to read or change." : ""}</p>
				{/if}
			{/each}
		</PageCard>
	{/if}
</div>
