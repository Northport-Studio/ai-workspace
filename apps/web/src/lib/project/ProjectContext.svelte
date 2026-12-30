<script lang="ts">
	/* Context: what the project was given and linked, its repositories, and what it made. */
	import { goto } from "$app/navigation";
	import { plural } from "@yard/shared";
	import { AttachmentTable, Button, ConfirmDialog, Icon, IconButton, Card, ResourceRow, Spinner, Status, Tag, type AttachmentTableRow, ViewState } from "@yard/shared/ui";
		import { worktreeLine, worktreesCount } from "#lib/container/project-page.ts";
	import ProjectOutputs from "#lib/monitors/ProjectOutputs.svelte";
	import type { ProjectPage } from "./project.svelte.ts";
	import type { LinkedRow } from "@yard/shared/ui";
	import EntityLinkedPanel from "#lib/links/EntityLinkedPanel.svelte";

	interface Props {
		project: ProjectPage;
	}

	let { project }: Props = $props();
	const container = $derived(project.container!);
	const view = $derived(project.view);
	const canEdit = $derived(project.canEdit);
	const narrow = $derived(project.phone);
	const unmanaged = $derived(container.unmanagedWorktrees ?? []);
	const HEAD = "inline-flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover) disabled:opacity-60 max-sm:h-11";
	const LINK = "min-h-6 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
	let fileInput = $state<HTMLInputElement | null>(null); // ui-state: the hidden file input's element

	// The project's links: the doc it was started from (with the passage), what it mentions, what mentions it.
	const linked = $derived(project.linked);
	$effect(() => project.followLinked());
	function openLinked(row: LinkedRow) {
		const [kind, ...rest] = row.key.split(":");
		const id = rest.join(":");
		const href = kind === "doc" || kind === "project" ? project.linkedHref({ kind, id }) : null;
		if (href && !project.workPane.openHref(href, row.title)) void goto(href);
	}
	// Since then is read each time the tab shows.
	$effect(() => void project.readSince());
	const live = $derived(!project.offline && !container.convertedAt);
	const offKept = (row: AttachmentTableRow) => row.key.startsWith("attachment:") ? row.key.slice("attachment:".length) : null;
	const blockOf = (row: AttachmentTableRow) => (row.key.startsWith("block:") ? project.linkedBlocks.find((block) => row.key === `block:${block.id}`) ?? null : null);
	function openRow(row: AttachmentTableRow) {
		const block = blockOf(row);
		if (block) return void view?.canvas.expand(block.id);
		const id = offKept(row);
		const file = id ? project.attachedFiles.find((one) => one.id === id) : null;
		if (file) return project.peekFile(file.path);
		if (row.key.startsWith("link:")) {
			// A doc opens as the Docs tab opened it; the project's own source doc is not among its links.
			const item = project.linkedItems.find((one) => row.key === `link:${one.kind}:${one.id}`) ?? (row.ref.kind === "doc" ? { kind: "doc" as const, id: row.ref.id } : undefined);
			const href = item && project.linkedHref(item);
			if (href && !project.workPane.openHref(href, row.label)) void goto(href);
			return;
		}
		// What it was given (a doc, a project, a file): as what it is.
		const given = row.ref;
		if (given?.kind === "file") return project.peekFile(given.id);
		if (given && (given.kind === "doc" || given.kind === "prototype" || given.kind === "project" || given.kind === "research")) {
			const href = project.linkedHref({ kind: given.kind, id: given.id });
			if (href && !project.workPane.openHref(href, row.label)) void goto(href);
		}
	}
	/** Update on a copy that was edited here: that discards the edits, so it asks. */
	let overwriting = $state<AttachmentTableRow | null>(null); // ui-state: the overwrite confirmation is open for this row
	function update(row: AttachmentTableRow) {
		const id = offKept(row);
		if (!id) return;
		if (project.since?.since.find((one) => one.id === id)?.localEdits) overwriting = row;
		else void project.updateAttachment(id);
	}
	const KEPT = $derived([
		{ icon: "folder", name: "Its own directory", value: `${container.slug}/`, mono: true, key: "directory" },
		{ icon: "message-square", name: "Every chat, agent message and attachment", value: "Saved as it happens", key: "chats" },
		{ icon: "refresh-cw", name: "After a restart or a lost connection", value: "Agents pick up where they were", key: "restart" },
		{ icon: "archive", name: "After closing it", value: "Reopen it with its chats; uncommitted work goes with the worktree", key: "close" },
	] as const);
</script>

<input bind:this={fileInput} type="file" multiple class="hidden" aria-label="Attach files to the project" data-context-attach-input onchange={(event) => {
	const files = [...(event.currentTarget.files ?? [])];
	event.currentTarget.value = "";
	project.attachFiles(files);
}} />

<div class="flex min-w-0 flex-col gap-4 p-5 max-sm:p-4" data-project-context-tab>
	{#if project.startedText || project.source}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-project-started>
			{project.startedText}
			{#if project.source}{" "}<button type="button" class={LINK} data-spec-source onclick={project.openSource}>Open it</button>{/if}
		</p>
	{/if}
	<div class="flex min-w-0 flex-col gap-4" data-project-section="context" data-project-card="context" data-project-context id="context">
	<div class="flex flex-wrap items-center justify-end gap-1">
		{#if project.screenshots.length}<button type="button" class={HEAD} data-attached-screenshots onclick={() => project.showScreenshots()}><Icon name="image" size={16} class="text-(--text-2)" />Screenshots ({project.screenshots.length})</button>{/if}
		{#if canEdit}
			{#if view}<button type="button" class={HEAD} data-context-add onclick={() => (project.picking = true)}><Icon name="plus" size={16} class="text-(--text-2)" />Add blocks</button>{/if}
			{#if container.status !== "creating"}
				<button type="button" class={HEAD} disabled={project.attachments.uploading > 0 || project.offline} title={project.offline ? "The computer is offline: files can be attached when it is back." : undefined} data-context-attach onclick={() => fileInput?.click()}>
					{#if project.attachments.uploading > 0}<Spinner size={14} />{:else}<Icon name="paperclip" size={16} class="text-(--text-2)" />{/if}Attach
				</button>
			{/if}
			{#if container.status !== "creating"}
				<button type="button" class={HEAD} data-attached-screenshot onclick={(event) => (project.shotAnchor = event.currentTarget)}><Icon name="monitor" size={16} class="text-(--text-2)" />Take a screenshot</button>
			{/if}
			<span data-attached-to-context><Button variant="secondary" size="sm" disabled={!project.session.work} onclick={() => project.addAllToContext()}><Icon name="paperclip" size={14} />Add all to context</Button></span>
		{/if}
	</div>
	{#if project.localEdits.length > 0 && canEdit}
		<div class="flex flex-wrap items-center gap-2 rounded-(--r-3) bg-warn-bg px-4 py-2 text-(length:--text-sm)/(--lh) text-fg" data-local-edits={project.localEdits.length}>
			<span class="min-w-0 flex-1 basis-[200px]">{plural(project.localEdits.length, "block")} edited here. The workspace still has the text from before.</span>
			<Button variant="secondary" size="sm" disabled={project.syncing} onclick={() => void project.discardEdits()}>Discard</Button>
			<Button variant="secondary" size="sm" loading={project.syncing} onclick={() => void project.syncEdits()}>Send back</Button>
		</div>
	{/if}
	{#if !view || (view.canvas.sync !== "synced" && project.contextBlocks.length === 0)}
		<ViewState viewState={view?.canvas.sync === "unavailable" ? "error" : "loading"} size="sm">
			{#snippet loading()}<p class="m-0 flex items-center gap-2 px-1 text-(length:--text-md)/(--lh) text-(--text-2)" role="status" data-context-state="loading"><Spinner size={14} />{view ? "Reading what the project links." : "Setting up the project: its directory and the blocks it links."}</p>{/snippet}
			{#snippet error()}<p class="m-0 px-1 text-(length:--text-md)/(--lh) text-(--text-2)" data-context-state="error">The project's context cannot be read right now{project.offline ? ": the computer is offline." : "."}</p>{/snippet}
			{#snippet children()}{/snippet}
		</ViewState>
	{/if}
	<AttachmentTable rows={project.attachmentRows} disabled={!canEdit || !live} onopen={openRow} onupdate={update} onkept={(row, value) => { const id = offKept(row); if (id) void project.setKept(id, value as "live" | "copy" | "link"); }}>
		{#snippet actions(row)}
			{@const block = blockOf(row)}
			{#if block && canEdit && view?.canvas.canTake(block)}<span data-context-take><Button variant="ghost" size="sm" onclick={() => view?.canvas.askTake([block.id])}>Take into workspace</Button></span>{/if}
			{#if block && canEdit && project.linkedIds.has(block.id)}<span data-context-unlink><IconButton label="Remove {row.label} from the context" size={narrow ? 44 : 28} variant="bare" onclick={() => void project.unlinkBlock(block.id)}><Icon name="x" size={14} /></IconButton></span>{/if}
			{#if canEdit && offKept(row)}
				<span data-context-detach><IconButton label="Remove {row.label} from the context" size={narrow ? 44 : 28} variant="bare" disabled={project.attachments.removing !== null} onclick={() => void project.attachments.remove(container.id, offKept(row)!)}><Icon name="x" size={14} /></IconButton></span>
			{/if}
		{/snippet}
		{#snippet empty()}
			<p class="m-0 px-4 py-3 text-(length:--text-md)/(--lh) text-(--text-2)" data-context-state="empty">Nothing is linked. {canEdit ? "Add blocks, or attach a file." : "The agent works from the spec alone."}</p>
		{/snippet}
	</AttachmentTable>
	{#if project.attachments.uploading > 0}
		<p class="m-0 flex items-center gap-2 px-1 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status" data-context-state="attaching"><Spinner size={14} />Attaching {plural(project.attachments.uploading, "file")}.</p>
	{/if}
	<p class="m-0 px-1 text-(length:--text-sm)/(--lh) text-(--text-2)">The agent reads what you add at its next step.</p>
	</div>

	<section class="flex flex-col gap-2" aria-label="Kept with the project" data-kept-with-project>
		<h2 class="m-0 text-(length:--text-md)/(--lh) font-bold">Kept with the project</h2>
		<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-(--r-3) border border-line p-0">
			{#each KEPT as row (row.key)}
				<li class="flex min-h-[41px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-(length:--text-sm)/(--lh)" data-kept={row.key}>
					<Icon name={row.icon} size={16} class="flex-none text-(--text-2)" />
					<span class="min-w-0 flex-1 basis-[180px] font-medium">{row.name}</span>
					<span class={["min-w-0 text-(--text-2)", "mono" in row && row.mono && "font-mono"]}>{row.value}</span>
				</li>
			{/each}
		</ul>
	</section>

	{#if project.outputCount > 0}
		<section class="flex flex-col gap-2" id="made" aria-label="Made by this project" data-project-section="made" data-made={project.madeCount}>
			<h2 class="m-0 text-(length:--text-md)/(--lh) font-bold">Made by this project</h2>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{project.madeWords}</p>
			<ProjectOutputs session={project.session} outputs={project.outputs} />
		</section>
	{/if}

	{#if project.repos.length > 0 || unmanaged.length > 0 || canEdit}
		<Card page title="Repositories" id="worktrees" padded={false} data={{ "data-project-section": "worktrees", "data-project-card": "repositories", "data-worktrees": worktreesCount(project.repos) }}>
			{#snippet actions()}
				{#if canEdit && container.status !== "creating"}
					<button type="button" class={HEAD} aria-haspopup="menu" aria-expanded={!!project.repoAnchor} disabled={!!project.attaching} data-add-repo onclick={(event) => (project.repoAnchor = project.repoAnchor ? null : (event.currentTarget as HTMLElement))}>
						{#if project.attaching && !project.repos.some((repo) => repo.repoId === project.attaching)}<Spinner size={14} />{/if}Add a repository
					</button>
				{/if}
			{/snippet}
			{#each project.repos as repo (repo.linkId)}
				{@const line = worktreeLine(repo)}
				{@const meta = [line.changes, repo.mode === "worktree" && !line.pr ? "No pull request" : ""].filter(Boolean)}
				<ResourceRow variant="section" icon={repo.mode === "readonly" ? "lock" : "branch"} label={repo.fullName} mono meta={narrow ? [line.sub, ...meta].join(", ") : line.sub} metaMono={line.subMono && !narrow} aside={narrow ? [] : meta} data={{ "data-worktree-row": repo.slug, "data-worktree-mode": repo.mode }}>{#snippet trailing()}
					{#if line.state}<Status label={line.state.label} tone={line.state.tone} />{/if}
					{#if line.pr}<a href={line.pr.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-accent-text underline underline-offset-2 max-sm:min-h-11" data-worktree-pr={repo.pr?.state}>#{line.pr.number}, {line.pr.label.toLowerCase()}</a>{/if}
					{#if repo.mode === "readonly"}
						{#if canEdit}<Button variant="secondary" size="sm" loading={project.attaching === repo.repoId} disabled={!!project.attaching || project.offline} onclick={() => void project.attachRepo(repo.repoId, "worktree")}>Make writable</Button>{:else}<Tag>Read-only</Tag>{/if}
					{:else}
						<button type="button" class={LINK} data-worktree-git onclick={() => void project.showGit(repo.slug)}>Git</button>
					{/if}
				{/snippet}</ResourceRow>
			{:else}
				{#if container.status === "creating" && !project.openable}
					<p class="m-0 flex items-center gap-2 px-4 py-3 text-(length:--text-md)/(--lh) text-(--text-2)" role="status" data-worktrees-state="loading"><Spinner size={14} />Setting up the worktrees.</p>
				{:else}
					<p class="m-0 px-4 py-3 text-(length:--text-md)/(--lh) text-(--text-2)" data-worktrees-state="empty">No repository is attached: the agent works in this project's own files.{canEdit ? " Add one to give it code to read or change." : ""}</p>
				{/if}
			{/each}
			{#if unmanaged.length}
				<!-- Checkouts an agent made with `git worktree add`: Yard does not push them or show their changes. -->
				<p class="m-0 border-t border-border px-4 pt-3 pb-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-unmanaged-note>
					Not managed by Yard: {plural(unmanaged.length, "checkout")} made with <code>git worktree add</code> in this project's folder. Nothing in {unmanaged.length === 1 ? "it" : "them"} is pushed or shown under Changes until the work is moved to the project's branch.
				</p>
				{#each unmanaged as tree (tree.path)}
					<ResourceRow variant="section" icon="triangle-alert" label={tree.path} mono meta={`${tree.repo}, ${tree.branch ? `on ${tree.branch}` : "detached"}`} data={{ "data-unmanaged-worktree": tree.path }}>{#snippet trailing()}
						<Status label="Not managed" tone="warn" />
						{#if canEdit}<span data-unmanaged-remove><Button variant="ghost" size="sm" loading={project.treeBusy === tree.path && !project.removingTree} disabled={!!project.treeBusy || project.offline} onclick={() => void project.checkUnmanaged(tree.path)}>Remove</Button></span>{/if}
					{/snippet}</ResourceRow>
				{/each}
			{/if}
		</Card>
	{/if}
	{#if linked}
		<Card title="Linked">
			<EntityLinkedPanel state={linked} title={container.title} {canEdit} me={project.session.user.id} onopen={openLinked} />
		</Card>
	{/if}
</div>

{#if project.removingTree}
	{@const tree = project.removingTree}
	<ConfirmDialog title="Remove {tree.path}?" body="This runs git worktree remove on the checkout in this project's folder. {tree.branch ? `Its branch ${tree.branch} stays in the repository.` : 'It is detached, so it has no branch to keep.'}" confirmLabel="Remove checkout" tone="danger" busy={project.treeBusy === tree.path} oncancel={() => (project.removingTree = null)} onconfirm={() => void project.removeUnmanaged()}>
		{#if tree.ahead}<p class="m-0 text-(length:--text-md)/(--lh) text-warn-text" data-unmanaged-ahead>{plural(tree.ahead, "commit")} on {tree.branch} {tree.ahead === 1 ? "is" : "are"} not on the project's branch{tree.base ? ` ${tree.base}` : ""}. Move {tree.ahead === 1 ? "it" : "them"} there first if {tree.ahead === 1 ? "it is" : "they are"} wanted.</p>{/if}
		{#if tree.ahead === null && tree.branch}<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-unmanaged-ahead>Yard could not tell whether {tree.branch} has commits the project's branch lacks.</p>{/if}
		{#if tree.dirty}<p class="m-0 text-(length:--text-md)/(--lh) text-warn-text" data-unmanaged-dirty>It has uncommitted changes. They are lost when it is removed.</p>{/if}
	</ConfirmDialog>
{/if}
{#if overwriting}
	<ConfirmDialog title="Discard the edits made here?" body="{overwriting.label} was edited in this project. Updating replaces it with what its origin is now." confirmLabel="Update and discard" tone="danger" oncancel={() => (overwriting = null)} onconfirm={() => { const id = offKept(overwriting!); overwriting = null; if (id) void project.updateAttachment(id, true); }} />
{/if}
