<script lang="ts">
	/*
	 * One project: its chat on the left, with the head that says what it is and where it stands, and its work on the right
	 * (`ProjectWork`), which Show the work toggles. The logic is `ProjectPage`; a finished project shows read-only as
	 * `ClosedProject`.
	 */
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, IconButton, Icon, ImageLightbox, Menu, MenuItem, Modal, ProjectHeader, Segmented, Select, Spinner } from "@yard/shared/ui";
	import ExpandOverlay from "#lib/canvas/ExpandOverlay.svelte";
	import ClosedProject from "#lib/container/ClosedProject.svelte";
	import ScreenshotPopover from "#lib/container/ScreenshotPopover.svelte";
	import { takeDialogBody } from "#lib/files/take-blocks.ts";
	import { ProjectPage } from "#lib/project/project.svelte.ts";
	import ProjectMenu from "#lib/project/ProjectMenu.svelte";
	import ProjectWork from "#lib/project/ProjectWork.svelte";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import ContextDialog from "#lib/workspace/ContextDialog.svelte";
	import { blockRefs } from "#lib/workspace/context-ref.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import { useShell } from "#lib/workspace/shell.ts";

	const session = useSession();
	const project = new ProjectPage(session, useShell());
	project.start();
	const container = $derived(project.container);
	const closed = $derived(project.closed);
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	let titleInput = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (project.renaming) titleInput?.select();
	});
	const placeholder = $derived(project.askedChips.length ? "Ask about this change" : project.specPage ? "Say what to change in the spec" : container?.status === "done" ? "Ask for a change, or about the work" : "Steer the agent");
</script>

<svelte:head><title>{container ? `${container.title}, ` : closed ? `${closed.title}, ` : ""}{session.workspace?.name ?? "Workspace"}, Yard</title></svelte:head>

{#snippet nameField()}
	<input bind:this={titleInput} class="h-7 min-w-0 rounded-control border border-focus bg-surface px-2 text-body font-bold text-fg outline-none!" aria-label="Project name" value={container?.title} onkeydown={(event) => {
		if (event.key === "Enter") ((project.renaming = false), void project.rename(event.currentTarget.value.trim() || container!.title));
		if (event.key === "Escape") project.renaming = false;
	}} onblur={() => (project.renaming = false)} />
{/snippet}

{#snippet menu()}
	<span class="flex flex-none" data-project-more><IconButton label="More" variant="outline" size={project.phone ? 44 : 32} onclick={(event) => (project.menuAnchor = project.menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>
{/snippet}

{#snippet head()}
	{#if container}
		<ProjectHeader title={container.title} status={project.headStatus} attached={project.attachedCount} agents={project.agents} people={project.faces} big={project.big} phone={project.narrow} ontoggle={project.toggleBig} onattached={() => project.go("attached")} titleSlot={project.renaming ? nameField : undefined} onrename={project.canEdit ? () => (project.renaming = true) : undefined} menu={project.canEdit ? menu : undefined} />
		{#if project.narrow}
			<div class="flex flex-none items-center border-b border-line bg-bg px-4 py-2" data-project-pane-switch={project.pane}>
				<Segmented label="Chat or work" items={[{ value: "chat", label: "Chat" }, { value: "work", label: "Work" }]} value={project.pane} onchange={(value) => (project.pane = value as "chat" | "work")} />
			</div>
		{/if}
	{/if}
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="container" data-container={project.slug} data-container-status={container?.status} data-container-agent={container?.agentState} data-project-view={project.tab} data-project-form={container ? (project.specPage ? "spec" : "project") : undefined}>
	{#if container}
		<PageWithChat {session} side="left" pane={{ stack: project.chatPane, base: project.base }} {head} fill={project.chatFills} big={project.big} status={project.headStatus.label ? { label: project.headStatus.label, tone: project.headStatus.tone } : undefined} chips={project.askedChips} onremovechip={project.removeChip} {placeholder} oneditcontext={project.specPage ? undefined : () => (project.picking = true)}>
			{#if project.narrow && project.pane === "work"}{@render head()}{/if}
			<ProjectWork {project} />
		</PageWithChat>
	{:else if closed}
		<!-- Finished is a state, not an error: the same sections, read-only, from the archive, and one button brings it back. -->
		{#key closed.id}<ClosedProject {session} container={closed} base={project.base} />{/key}
	{:else if project.missing}
		<div class="grid h-full place-items-center p-6">
			<div class="flex max-w-[380px] flex-col items-center gap-3 text-center" data-container-state="missing">
				<h1 class="m-0 text-h3 font-semibold">Project not found</h1>
				<p class="m-0 text-small text-fg-muted">This project does not exist (it may have been deleted).</p>
				<Button variant="secondary" size="sm" href={project.base}>Back to the workspace</Button>
			</div>
		</div>
	{:else if project.lookupError}
		<div class="grid h-full place-items-center p-6">
			<div class="flex max-w-[380px] flex-col items-center gap-3 text-center">
				<p class="m-0 text-small text-fg-muted">{project.lookupError}</p>
				<Button variant="secondary" size="sm" href={project.base}>Back to the workspace</Button>
			</div>
		</div>
	{:else}
		<div class="grid h-full place-items-center"><Spinner size={18} /></div>
	{/if}
</div>

{#if project.view?.canvas.expanded}
	<ExpandOverlay canvas={project.view.canvas} />
{/if}

{#if project.view?.canvas.pendingTake}
	{@const take = project.view.canvas.pendingTake}
	{@const inside = take.memberIds.length - take.ids.length}
	<ConfirmDialog title={`Take "${take.title}" into the workspace?`} body={takeDialogBody(inside > 0 ? `The group and the ${plural(inside, "block")} inside it are` : "It is", take.files, take.linked)} confirmLabel="Take into workspace" busy={project.view.canvas.takeBusy} onconfirm={() => void project.view?.canvas.confirmTake()} oncancel={() => project.view?.canvas.cancelTake()} />
{/if}

{#if project.picking && container}
	<ContextDialog {session} only="blocks" title="Add blocks" description="Pick the blocks this project should work from. The agent reads what you add at its next step." initial={[]} taken={container.links} confirm={(count) => (count === 1 ? "Add 1 block" : `Add ${count} blocks`)} busy={project.linking} onconfirm={(refs) => void project.linkPicked(blockRefs(refs))} onclose={() => (project.picking = false)} />
{/if}

{#if project.repoAnchor && container}
	<Menu anchor={project.repoAnchor} placement="bottom-end" width={340} label="Add a repository" onclose={() => (project.repoAnchor = null)}>
		{#each project.addable as repo (repo.repoId)}
			<MenuItem onselect={() => void project.attachRepo(repo.repoId, "worktree")}><span data-add-repo-option={repo.fullName}><span class="font-mono">{repo.fullName}</span>, as a worktree</span></MenuItem>
			<MenuItem onselect={() => void project.attachRepo(repo.repoId, "readonly")}><span><span class="font-mono">{repo.fullName}</span>, read-only</span></MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-small text-fg-muted">Every repository of the workspace is in this project. Connect more from a doc or a sheet.</p>
		{/each}
	</Menu>
{/if}

{#if project.menuAnchor && container}<ProjectMenu {project} anchor={project.menuAnchor} />{/if}

{#if container && project.canEdit}
	{#key container.slug}
		<ScreenshotPopover workspaceId={container.workspaceId} container={container.slug} anchor={project.shotAnchor} onclose={() => (project.shotAnchor = null)} ontoast={(text) => toasts.show(text)} />
	{/key}
{/if}

{#if project.depthDraft !== null && container}
	{@const target = container}
	<Modal width={460} label="Verification depth" onclose={() => (project.depthDraft = null)}>
		<DialogHeader title="Verification depth" description="How far this project's agent goes to verify its work. Slow runs are always scoped to what changed, and never hold up finishing." />
		<DialogBody>
			<div data-project-verification-depth>
				<Select label="Verification depth" full value={project.depthDraft} options={[{ value: "", label: `The workspace's (${session.workspace?.verificationDepth ?? "standard"})` }, { value: "quick", label: "Quick: fast checks and the tests next to the change" }, { value: "standard", label: "Standard: also the wider checks the repository asks for, once" }, { value: "thorough", label: "Thorough: also the slow suites that cover the change" }]} onchange={(value) => (project.depthDraft = value)} />
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" size="md" onclick={() => (project.depthDraft = null)}>Cancel</Button>
			<Button variant="primary" size="md" onclick={() => void project.saveDepth(target.id, project.depthDraft ?? "")}>Save</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if project.pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={project.leave} oncancel={() => (project.pending = null)} />
{/if}

{#if project.lightbox.open}
	<ImageLightbox images={project.lightbox.images} index={project.lightbox.index} comment="" onindex={(i) => project.lightbox.go(i)} onclose={() => project.lightbox.close()} />
{/if}
