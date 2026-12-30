<script lang="ts">
	/*
	 * A project's spec.md as a collaborative document: the text, edited in place, with comments on its passages.
	 * It is what the opened spec shows (`SpecPanel`); while the runner still sets the project up it says what is
	 * being done instead. What moves the project on is not here: that is the footer of the page's Spec section
	 * (`SpecActions`).
	 */
	import { untrack } from "svelte";
	import { Banner, Button, CommentThread, Skeleton, SpecSkeleton } from "@yard/shared/ui";
	import { noteDnd, noteFiles } from "#lib/canvas/note-dnd.ts";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	import { activityLine } from "#lib/container/progress.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { SpecReferences } from "./spec-refs.svelte.ts";
	import type { ContainerView } from "./view.svelte.ts";
	import { canvasAttachmentHref, newThreadProps, threadProps } from "#lib/comments/thread-items.ts";

	let specRoot = $state<HTMLElement | null>(null); // ui-state: the spec's element

	interface Props {
		session: WorkspaceSession;
		/** Null until the project's document may be opened (the runner is still setting the project up). */
		view: ContainerView | null;
		container: ContainerDto;
		/** Something referenced in the spec is one of the project's blocks: the page shows its Context section. */
		oncanvas?: () => void;
		/** A referenced file opens in the Files view: of the project, or of the worktree `repo`. Without a path, the view itself. */
		onfile?: (path: string | null, repo?: string) => void;
		/** A prototype of the project's canvas was pressed in the spec: its Screens tab, at a screen when one was pressed. */
		onscreens?: (blockId: string, screenId?: string) => void;
		/** A prototype of the workspace, not on the project's canvas, was pressed: its own page. */
		onprototype?: (id: string) => void;
	}

	let { session, view, container, oncanvas, onfile, onscreens, onprototype }: Props = $props();

	const containers = $derived(session.containerState!);
	const canvas = $derived(view?.canvas ?? null);
	const canEdit = $derived(session.canEdit);

	// ── References ──────────────────────────────────────────────────────
	// The spec points at what is on the canvas beside it: one lookup per open project document.
	const references = $derived.by(() => {
		const current = view;
		return current
			? untrack(
					() =>
						new SpecReferences({
							canvas: current.canvas,
							container: () => container,
							link: async (blockIds) => {
								if (!(await containers.link(container.id, blockIds))) throw new Error(containers.error ?? "The block could not be linked to this project.");
							},
							showCanvas: () => oncanvas?.(),
							openFile: (path, repo) => onfile?.(path, repo),
							openScreens: onscreens ? (blockId, screenId) => onscreens(blockId, screenId) : undefined,
							openPrototype: onprototype ? (id) => onprototype(id) : undefined,
						}),
				)
			: null;
	});
	$effect(() => {
		const current = references;
		return () => current?.destroy();
	});


	/** Why the setup could not be retried. */
	let failure = $state<string | null>(null); // ui-state: why the last retry failed
	async function retry() {
		failure = null;
		if (!(await containers.retry(container.id))) failure = containers.error ?? "That did not work.";
	}
	/** What the agent is doing right now, when it says. */
	const live = $derived(activityLine(container));
	const openChat = () => session.layout.setRightOpen(true);
</script>

<div class="flex min-w-0 flex-col gap-4" data-spec-pane data-spec-state={container.status}>
	{#if container.status === "creating"}
		{#if container.agentState === "error"}
			<div class="mt-[10px] flex flex-col gap-[10px]" data-spec-error>
				<span class="text-h3 font-semibold text-fg">The project could not be set up</span>
				<p class="m-0 break-words text-(length:--text-md)/(--lh) text-danger-text">{container.error ?? "The computer reported a failure."}</p>
				{#if canEdit}
					{#if failure}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{failure}</p>{/if}
					<div><Button variant="secondary" size="sm" loading={containers.isBusy(container.id, "retry")} onclick={() => void retry()}>Retry</Button></div>
				{/if}
			</div>
		{:else if container.agentState === "awaiting_input"}
			<SpecSkeleton title="The agent has a question" />
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">It needs an answer before it can {container.flow === "direct" ? "go on" : "write spec.md"}. Reply in the chat and it carries on.</p>
			<div><Button variant="secondary" size="sm" onclick={openChat}>Answer the agent</Button></div>
		{:else if container.flow === "direct"}
			<SpecSkeleton title={container.setup ? `${container.setup}…` : "Setting up the worktrees…"} />
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">The agent starts working as soon as the project is ready. There is no spec; it works from the instructions.</p>
		{:else}
			<SpecSkeleton title={container.setup ? `${container.setup}…` : container.activity?.writingSpec ? "Writing spec.md…" : "Reading the repositories…"} line={live} steps={container.activity?.steps ?? []} />
		{/if}
	{:else}
		{#if container.status === "draft" && container.agentState === "error"}
			<Banner tone="red">The agent stopped before the spec was finished: {container.error ?? "unknown error"}. Write it by hand, or ask the agent again in the chat.</Banner>
		{:else if container.status === "draft" && container.agentState === "awaiting_input"}
			<Banner tone="amber">The agent has a question about the spec. Reply in the chat.</Banner>
		{/if}

		{#if container.flow === "direct" && container.criteria.total === 0}
			<!-- Started without a spec: what the agent works from is the instructions. -->
			<div class="flex flex-col gap-[4px]" data-spec-instructions>
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Instructions (no spec)</span>
				<p class="m-0 whitespace-pre-wrap text-(length:--text-md)/(--lh) text-fg">{container.instructions}</p>
			</div>
		{/if}

		{#if view && canvas?.sync === "synced"}
			<!-- Keyed: the document is opened again after the runner comes back, and the editor is bound to one document. -->
			{#key canvas.doc}
				<div class="max-w-[72ch] text-reading" data-spec-editor bind:this={specRoot}>
					{#if LoadedEditor}<LoadedEditor
						label="Spec"
						fragment={view.specFragment}
						provider={canvas.provider}
						user={canvas.user}
						editable={!canvas.readOnly}
						files={noteFiles(canvas)}
						{references}
						dnd={noteDnd(canvas)}
						criteria={container.criteria.open}
						placeholder={canvas.readOnly ? "spec.md is empty." : container.flow === "direct" ? "No spec: the agent works from the instructions. Write one here if you want to steer it." : "Write the spec…"}
					/>{/if}
				</div>
			{/key}
			{@const comments = canvas.comments}
			{#if comments.specThreads.length || !canvas.readOnly}
				<!-- Comments on passages of the spec: select text, then Comment. Each thread quotes what it is about. -->
				<section class="mt-[22px] flex flex-col gap-[14px] border-t border-line pt-[14px]" data-spec-comments>
					<div class="flex items-center justify-between gap-[10px]">
						<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Comments{comments.specThreads.length ? `, ${comments.specThreads.filter((t) => !t.resolved).length} open` : ""}</span>
						{#if !canvas.readOnly}
							<Button variant="ghost" size="sm" onclick={() => comments.quoteSelection(specRoot) || (comments.specQuote = "")}>Comment on the selected text</Button>
						{/if}
					</div>
					{#each comments.specThreads as thread (thread.id)}
						<CommentThread quote={thread.anchor.kind === "text" ? thread.anchor.quote : undefined} {...threadProps(comments, thread, { members: canvas.members ?? [], me: canvas.host.user.id, canWrite: !canvas.readOnly, href: canvasAttachmentHref(canvas.host) })} />
					{/each}
					{#if comments.specQuote !== null && !canvas.readOnly}
						<CommentThread {...newThreadProps(comments, "new:spec", () => ({ kind: "text", doc: "spec", quote: comments.specQuote ?? "" }), { members: canvas.members ?? [], me: canvas.host.user.id, href: canvasAttachmentHref(canvas.host), quote: comments.specQuote || undefined, onstarted: () => (comments.specQuote = null) })} />
					{/if}
					{#if comments.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{comments.error}</span>{/if}
				</section>
			{/if}
		{:else if canvas?.sync === "unavailable"}
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">spec.md cannot be opened right now{session.runnerOnline ? "." : ": the computer is offline."}</p>
		{:else}
			<div class="flex flex-col gap-[10px]" aria-busy="true">
				{#each [62, 90, 74, 48] as width (width)}<Skeleton tone="paper" width="{width}%" />{/each}
			</div>
		{/if}
	{/if}
</div>

<style>
	/* The spec reads at 18px with a measure of about 72ch. */
	:global([data-spec-editor] .paper-doc) {
		font-size: var(--text-reading);
		line-height: var(--text-reading--line-height);
	}
	/*
	 * Pictures placed one after the other, each on a line of its own (a before-shot, then a prototype's screens), read
	 * as a pair: side by side, two to a row. The page is a flex column; when it holds such a pair it wraps as rows
	 * instead, every other block still a whole row. One picture on its own keeps the whole width; on a phone they stack.
	 */
	@media (min-width: 641px) {
		:global([data-spec-editor] .paper-doc:has(> .note-reference:is([data-shown="image"], [data-shown="prototype"]) + .note-reference:is([data-shown="image"], [data-shown="prototype"]))) {
			flex-flow: row wrap;
			align-items: flex-start;
		}
		:global([data-spec-editor] .paper-doc:has(> .note-reference:is([data-shown="image"], [data-shown="prototype"]) + .note-reference:is([data-shown="image"], [data-shown="prototype"])) > *) {
			flex: 0 0 100%;
		}
		:global([data-spec-editor] .paper-doc > .note-reference:is([data-shown="image"], [data-shown="prototype"]):has(+ .note-reference:is([data-shown="image"], [data-shown="prototype"]))),
		:global([data-spec-editor] .paper-doc > .note-reference:is([data-shown="image"], [data-shown="prototype"]) + .note-reference:is([data-shown="image"], [data-shown="prototype"])) {
			/* Half a row each, less half of the page's 8px gap. */
			flex-basis: calc(50% - 4px);
		}
	}
	/* The design's spec leaves 5px more under a paragraph than under a heading or a criterion. */
	:global([data-spec-editor] .paper-doc > p) {
		margin-bottom: 5px;
	}
</style>
