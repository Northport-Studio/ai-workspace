<script lang="ts">
	/*
	 * One project: at the left its header (what it is, where it stands, Open app and the next step), the context row and
	 * its work (`ProjectWork`); at the right, apart from them, its chat as a full-height column, resized by its left edge
	 * and folded to a slim rail. Below 900px the chat opens over the work from
	 * the header's Chat, and a question the agent waits on shows as a banner. The logic is `ProjectPage`; a finished
	 * project shows read-only as `ClosedProject`.
	 */
	import { plural } from "@yard/shared";
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, IconButton, Icon, ImageLightbox, Menu, MenuItem, Modal, ProjectContextBar, ProjectHeader, ResizeHandle, Select, Spinner } from "@yard/shared/ui";
	import ExpandOverlay from "#lib/canvas/ExpandOverlay.svelte";
	import ChatPanel from "#lib/chat/ChatPanel.svelte";
	import { ClosedArchive } from "#lib/container/archive.svelte.ts";
	import ClosedProject from "#lib/container/ClosedProject.svelte";
	import ScreenshotPopover from "#lib/container/ScreenshotPopover.svelte";
	import { ScreenshotState } from "#lib/container/screenshot.svelte.ts";
	import { takeDialogBody } from "#lib/files/take-blocks.ts";
	import { CHAT_RAIL } from "#lib/project/chat-dock.ts";
	import { CHAT_COLUMN, ProjectPage } from "#lib/project/project.svelte.ts";
	import ProjectMenu from "#lib/project/ProjectMenu.svelte";
	import ProjectNextStep from "#lib/project/ProjectNextStep.svelte";
	import ProjectWork from "#lib/project/ProjectWork.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { hotkeys } from "#lib/hotkeys.svelte.ts";
	import { inspect } from "#lib/inspect/inspect.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { chatPlaceLabel } from "#lib/workspace/chat-place.ts";
	import ContextDialog from "#lib/workspace/ContextDialog.svelte";
	import { blockRefs } from "#lib/workspace/context-ref.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import PaneHost from "#lib/workspace/PaneHost.svelte";
	import { useShell } from "#lib/workspace/shell.ts";

	const session = useSession();
	const project = new ProjectPage(session, useShell());
	project.start();
	const container = $derived(project.container);
	const closed = $derived(project.closed);
	// A closed project's archive: one per project, read by ClosedProject.
	const closedId = $derived(closed?.id);
	const archived = $derived(closedId ? new ClosedArchive(closedId) : null);
	// The screenshot form of the project shown, made again when another project opens (its fields are saved per project).
	const shotWorkspace = $derived(container?.workspaceId ?? null);
	const shotSlug = $derived(container?.slug ?? null);
	const shots = $derived(shotWorkspace && shotSlug ? new ScreenshotState(shotWorkspace, shotSlug) : null);
	let titleInput = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (project.renaming) titleInput?.select();
	});
	const placeholder = $derived(project.specPage ? "Say what to change in the spec" : project.offline ? "Reply. It is sent when the computer is back." : project.question ? "Answer in your own words, or type @ to add context" : container?.status === "done" ? "Ask for a change, or about the work" : "Steer the agent");
	const place = $derived(chatPlaceLabel({ place: "project", project: true, focus: session.chatFocus }));

	// The chat, a column at the right of the page beside the header and the work, dragged by its left edge.
	let rowWidth = $state(0);
	let origin = 0;
	const chatWidth = $derived(project.columnWidth(rowWidth));
	// Dropped on the context row: files from the device are attached.
	let dropping = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	const takesFiles = (event: DragEvent) => !!project.canEdit && !!event.dataTransfer?.types.includes("Files");
</script>

<svelte:head><title>{container ? `${container.title}, ` : closed ? `${closed.title}, ` : ""}{session.workspace?.name ?? "Workspace"}, Yard</title></svelte:head>

{#snippet nameField()}
	<input bind:this={titleInput} class="h-9 min-w-0 flex-[0_1_420px] rounded-(--r-2) border border-accent bg-(--panel) px-2 text-h3 font-bold text-fg outline-none!" aria-label="Project name" value={container?.title} onkeydown={(event) => {
		if (event.key === "Enter") ((project.renaming = false), void project.rename(event.currentTarget.value.trim() || container!.title));
		if (event.key === "Escape") project.renaming = false;
	}} onblur={() => (project.renaming = false)} />
{/snippet}

{#snippet menu()}
	<span class="flex flex-none" data-project-more><IconButton label="More project actions" variant="outline" size={36} haspopup="menu" expanded={!!project.menuAnchor} onclick={(event) => (project.menuAnchor = project.menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="ellipsis" size={20} /></IconButton></span>
{/snippet}

{#snippet actions()}
	{@const app = project.openApp}
	<!-- A stopped app's disabled Open app stays off a phone's header: its reason is on the App tab. A narrow or short pane's one-line head leaves it to the App tab. -->
	<span class={["flex flex-none pane-compact:hidden", !app.href && "max-sm:hidden"]} data-project-open-app={app.href ? "" : "off"} data-tip={app.reason ?? undefined}>
		<Button variant="secondary" href={app.href ?? undefined} external disabled={!app.href} label={app.reason ? `Open app: ${app.reason}` : undefined}><Icon name="play" size={16} />Open app</Button>
	</span>
	{#if !(project.tab === "screens" && project.canImplement)}<ProjectNextStep {project} />{/if}
{/snippet}

{#snippet chatHead()}
	{#if project.narrow}
		<div class="flex min-h-12 items-center gap-2 border-b border-line px-4 font-bold" data-project-chat-head>
			<span class="flex-1">Chat</span>
			<IconButton label="Close the chat" size={36} onclick={() => (project.pane = "work")}><Icon name="x" size={20} /></IconButton>
		</div>
	{/if}
{/snippet}

{#snippet chat()}
	<PaneHost pane={project.chatPane}><ChatPanel {session} {place} pin={session.chatPin} fixed onminimise={() => {}} /></PaneHost>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={project.width} data-view="container" data-container={project.slug} data-container-status={container?.status} data-container-agent={container?.agentState} data-project-view={project.tab} data-project-form={container ? (project.specPage ? "spec" : "project") : undefined}>
	{#if container}
		<PageWithChat {session} project inline pane={project.chatPane} head={chatHead} big={project.big} status={project.headStatus.label ? { label: project.headStatus.label, tone: project.headStatus.tone } : undefined} {placeholder} oneditcontext={project.specPage ? undefined : () => (project.picking = true)}>
			{@const column = !project.narrow && !project.big}
			{@const folded = project.chatDock.folded}
			<!-- From 900px the chat is a column of its own at the right, beside the header, the context row and the work, not under them. -->
			<div class={column ? "flex min-h-0 min-w-0 flex-1" : "contents"} bind:clientWidth={rowWidth} data-project-row>
			<div class={column ? "flex min-h-0 min-w-0 flex-1 flex-col" : "contents"} data-project-main>
			<ProjectHeader parents={project.parents} title={container.title} status={project.headStatus} people={project.faces} agents={project.agents} chat={project.narrow ? { open: project.pane === "chat", waiting: !!project.question, ontoggle: () => (project.pane = project.pane === "chat" ? "work" : "chat") } : undefined} titleSlot={project.renaming ? nameField : undefined} onrename={project.canEdit ? () => (project.renaming = true) : undefined} {actions} {menu} />
			<ProjectContextBar
				chips={project.contextChips}
				onremove={project.canEdit ? project.removeContext : undefined}
				onopen={() => project.go("context")}
				onall={() => project.go("context")}
				count={project.attachedCount}
				onadd={project.canEdit ? (anchor) => (project.addAnchor = project.addAnchor ? null : anchor) : undefined}
				adding={!!project.addAnchor}
				{dropping}
				open={project.contextOpen}
				ontoggle={project.phone ? () => (project.contextOpen = !project.contextOpen) : undefined}
				ondragover={(event) => {
					if (!takesFiles(event)) return;
					event.preventDefault();
					dropping = true;
				}}
				ondragleave={() => (dropping = false)}
				ondrop={(event) => {
					dropping = false;
					if (!takesFiles(event)) return;
					event.preventDefault();
					project.attachFiles([...(event.dataTransfer?.files ?? [])]);
				}}
			/>
			{#if project.narrow && project.pane !== "chat" && project.question}
				<div class="mx-6 my-2 flex flex-none items-center gap-2 rounded-(--r-3) border border-warn bg-warn-bg py-2 pl-3 pr-2 text-(length:--text-sm)/(--lh) max-sm:mx-4" role="status" data-project-question>
					<Icon name="message-circle-question" size={16} class="flex-none" />
					<span class="min-w-0 flex-1"><b>{project.agentLabel} asks:</b> {project.question} Merge waits for your answer.</span>
					<Button variant="secondary" onclick={() => (project.pane = "chat")}>Answer</Button>
				</div>
			{/if}
			<div class="relative flex min-h-0 min-w-0 flex-1" data-project-body>
				{#if !project.narrow && project.big}
					<section aria-label="Chat" class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" data-chat-window="open" data-chat-docked data-chat-pinned data-chat-side="right" data-chat-big>
						{@render chat()}
					</section>
				{:else if !project.narrow}
					<ProjectWork {project} registry={viewRegistry} register={(rows) => hotkeys.register(rows)} {inspect} />
				{:else}
					<ProjectWork {project} registry={viewRegistry} register={(rows) => hotkeys.register(rows)} {inspect} />
					{#if project.pane === "chat"}
						<button type="button" class="absolute inset-0 z-20 cursor-default border-none bg-scrim max-sm:hidden" aria-label="Close the chat" tabindex="-1" onclick={() => (project.pane = "work")}></button>
						<section aria-label="Chat" class="absolute inset-y-0 right-0 z-30 flex w-[min(420px,100%)] min-h-0 flex-col border-l border-line bg-bg shadow-overlay max-sm:w-full max-sm:border-l-0 max-sm:shadow-none" data-chat-window="open" data-chat-pinned data-chat-side="left" data-chat-over>
							{@render chat()}
						</section>
					{:else}
						<ChatPanel {session} headless onminimise={() => {}} />
					{/if}
				{/if}
			</div>
			</div>
			{#if column}
				<section aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-bg" style={`width:${folded ? CHAT_RAIL : chatWidth}px`} data-chat-window={folded ? "folded" : "open"} data-chat-docked data-chat-pinned data-chat-side="right">
					{#if folded}
						<!-- Folded to a rail: the chat stays mounted (its draft is kept), and the rail opens it again. -->
						<button type="button" class="flex min-h-0 flex-1 flex-col items-center gap-3 border-none bg-transparent pt-3 text-(--text-2) hover:bg-(--panel) hover:text-fg" aria-expanded="false" aria-label="Open the chat" data-tip="Open the chat" onclick={() => project.toggleChatFold(false)} data-project-chat-fold>
							<Icon name="chevron-left" size={14} />
							<Icon name="message-square" size={16} />
							{#if project.question}<span class="size-2 rounded-full bg-warn" aria-label={`${project.agentLabel} asks a question`}></span>{/if}
						</button>
					{:else}
						<ResizeHandle direction="horizontal" overlay class="absolute inset-y-0 -left-[3px] z-10 w-[5px]" label="Resize chat and work" value={chatWidth} min={CHAT_COLUMN.min} max={Math.round(rowWidth * CHAT_COLUMN.max)} title="Drag to resize, double-click to reset" data={{ "data-chat-resize": "left" }} ondragstart={() => (origin = chatWidth)} ondrag={(dx) => project.setChatWidth(origin - dx)} onreset={() => project.setChatWidth(null)} />
						<div class="flex h-10 flex-none items-center gap-2 border-b border-line px-3 text-(length:--text-sm)/(--lh)" data-project-chat-bar>
							<Icon name="message-square" size={14} class="flex-none text-(--text-2)" />
							<span class="font-semibold">Chat</span>
							<span class="min-w-0 flex-1 truncate text-(--text-2)">{project.agentLabel}{project.question ? " asks a question" : ""}</span>
							<IconButton label="Fold the chat to the side" size={28} variant="bare" expanded={true} onclick={() => project.toggleChatFold(true)} data-project-chat-fold><Icon name="chevron-right" size={14} /></IconButton>
						</div>
					{/if}
					<div class={["min-h-0 flex-1 flex-col", folded ? "hidden" : "flex"]}>{@render chat()}</div>
				</section>
			{/if}
			</div>
		</PageWithChat>
	{:else if closed}
		<!-- Finished is a state, not an error: the same sections, read-only, from the archive, and one button brings it back. -->
		{#key closed.id}<ClosedProject {session} phone={project.phone} container={closed} base={project.base} archived={archived!} />{/key}
	{:else if project.missing}
		<div class="grid h-full place-items-center p-6">
			<div class="flex max-w-[380px] flex-col items-center gap-3 text-center" data-container-state="missing">
				<h1 class="m-0 text-h3 font-semibold">Project not found</h1>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This project does not exist (it may have been deleted).</p>
				<Button variant="secondary" size="sm" href={project.base}>Back to the workspace</Button>
			</div>
		</div>
	{:else if project.lookupError}
		<div class="grid h-full place-items-center p-6">
			<div class="flex max-w-[380px] flex-col items-center gap-3 text-center">
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{project.lookupError}</p>
				<Button variant="secondary" size="sm" href={project.base}>Back to the workspace</Button>
			</div>
		</div>
	{:else}
		<div class="grid h-full place-items-center"><Spinner size={18} /></div>
	{/if}
</div>

<input bind:this={fileInput} type="file" multiple class="hidden" aria-hidden="true" tabindex="-1" onchange={(event) => {
	project.attachFiles([...(event.currentTarget.files ?? [])]);
	event.currentTarget.value = "";
}} />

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

{#if project.addAnchor && container}
	{@const anchor = project.addAnchor}
	<Menu {anchor} placement="bottom-start" width={260} label="Add to the context" onclose={() => (project.addAnchor = null)}>
		<MenuItem onselect={() => ((project.addAnchor = null), (project.picking = true))}><span data-context-row-add="blocks">Blocks from a board…</span></MenuItem>
		<MenuItem onselect={() => ((project.addAnchor = null), (project.repoAnchor = anchor))}><span data-context-row-add="repo">A repository…</span></MenuItem>
		<MenuItem onselect={() => ((project.addAnchor = null), fileInput?.click())}><span data-context-row-add="files">Files from this device…</span></MenuItem>
	</Menu>
{/if}

{#if project.repoAnchor && container}
	<Menu anchor={project.repoAnchor} placement="bottom-end" width={340} label="Add a repository" onclose={() => (project.repoAnchor = null)}>
		{#each project.addable as repo (repo.repoId)}
			<MenuItem onselect={() => void project.attachRepo(repo.repoId, "worktree")}><span data-add-repo-option={repo.fullName}><span class="font-mono">{repo.fullName}</span>, as a worktree</span></MenuItem>
			<MenuItem onselect={() => void project.attachRepo(repo.repoId, "readonly")}><span><span class="font-mono">{repo.fullName}</span>, read-only</span></MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Every repository of the workspace is in this project. Connect more from a doc or a sheet.</p>
		{/each}
	</Menu>
{/if}

{#if project.menuAnchor && container}<ProjectMenu {project} anchor={project.menuAnchor} />{/if}

{#if container && shots && project.canEdit}
	{#key container.slug}
		<ScreenshotPopover {shots} anchor={project.shotAnchor} onclose={() => (project.shotAnchor = null)} ontoast={(text) => toasts.show(text)} />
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
