<script lang="ts">
	/*
	 * A goal's Doc: goal.md in the doc editor, as on its doc page, under a readiness bar with its confidence word. Edits an
	 * agent proposes to it wait here with Keep and Undo, and as cards on the board; the sections the goal's agent added from
	 * a message are marked, each with an Undo.
	 */
	import { untrack } from "svelte";
	import { pageFragment } from "@yard/shared/canvas";
	import { Button, Spinner } from "@yard/shared/ui";
	import { CanvasState, detachedCanvas } from "#lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "#lib/library/canvas-hold.ts";
	import { openLibraryScreen, type LibraryParts } from "#lib/library/screen.svelte.ts";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import type { SectionMark } from "#lib/editor/section-marks.ts";
	import { errorText, type WorkspaceSession } from "#lib/chat/panel-env.ts";
	import type { GoalDto } from "./goal-page.ts";
	import type { GoalBoardSystem } from "./board.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		canEdit: boolean;
		board: GoalBoardSystem;
	}

	let { session, goal, canEdit, board }: Props = $props();

	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	/** goal.md is a doc of the workspace's own document (null); undefined until the workspace's sheets are in. */
	const sheet = $derived(session.sheets?.loaded ? null : undefined);
	const viewer = $derived(!canEdit || session.sheetReadOnly);

	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		const sheetId = sheet;
		void viewer;
		if (sheetId === undefined) return;
		const held = untrack(() => {
			if (session.sheetId !== sheetId) session.sheetId = sheetId;
			return holdCanvas(session.canvasHost, viewer, () => detachedCanvas(session.canvasHost));
		});
		canvas = held.state;
		return () => {
			held.release();
			canvas = null;
		};
	});

	let parts = $state.raw<LibraryParts | null>(null);
	$effect(() => {
		const state = canvas;
		const docId = goal.docId;
		if (!state || !docId) return;
		const opened = untrack(() => openLibraryScreen(session, state, { base, away: true }));
		opened.parts.library.docId = docId;
		parts = opened.parts;
		return () => {
			opened.dispose();
			parts = null;
		};
	});

	const d = $derived(goal.decisions);
	const readiness = $derived(Math.round((d?.readiness ?? 0) * 100));
	/** The sections the agent added from a message that are not undone: marked in the doc. */
	const sections = $derived<SectionMark[]>(
		goal.changes
			.filter((c) => c.kind === "section" && !c.undoneAt && c.heading)
			.map((c) => ({
				heading: c.heading!,
				onundo: () => {
					void session.goals!.undo(goal.id, c.id).catch((err) => session.toast(errorText(err), "error"));
				},
			})),
	);
	const synced = $derived(!!canvas && canvas.sync === "synced");
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto" data-scroll>
<div class="mx-auto flex w-full min-w-0 max-w-[760px] flex-col gap-4 px-6 py-5 max-sm:px-4" data-goal-decisions>
	{#if d}
		<div class="flex flex-col gap-2 rounded-panel border border-line bg-surface px-4 py-3" data-goal-readiness={d.confidence}>
			<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<span class="text-body font-semibold">Ready to plan: <span class={d.confidence === "Low" ? "text-warn-text" : d.confidence === "High" ? "text-ok-text" : "text-fg"}>{d.confidence}</span></span>
				<span class="text-small text-fg-muted">{d.decided} of {d.total - d.limits} decided{d.open ? ` · ${d.open} open` : ""}{d.limits ? ` · ${d.limits} limits it never crosses` : ""}</span>
			</div>
			<div class="h-2 overflow-hidden rounded-control bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={readiness} aria-label="Readiness">
				<div class="h-full bg-ok" style="width:{readiness}%"></div>
			</div>
			<div class="flex flex-wrap gap-x-4 gap-y-1 text-small text-fg-muted">
				<span><span class="font-medium text-fg">You</span> decided it</span>
				<span><span class="font-medium text-ok-text">Recommended</span> you took its advice</span>
				<span><span class="font-medium text-info-text">Assumed</span> it decided, you can change it</span>
				<span><span class="font-medium text-warn-text">Open</span> still to decide</span>
				<span><span class="font-medium text-fg">Limit</span> it never crosses</span>
			</div>
		</div>
	{/if}

	{#each board.docEdits as edit (edit.id)}
		<div class="flex min-w-0 flex-col gap-2" data-goal-doc-edit={edit.id}>
			<p class="m-0 whitespace-pre-wrap text-body [overflow-wrap:anywhere]">{#if edit.before}<del class="text-fg-muted">{edit.before}</del>{" "}{/if}<ins class="bg-ok-bg text-fg no-underline">{edit.after}</ins></p>
			{#if canEdit}
				<div class="flex flex-wrap items-center gap-2">
					<span data-goal-doc-keep><Button variant="secondary" size="sm" loading={board.busyOf(edit.id) === "keep"} disabled={!!board.busy} onclick={() => void board.action(edit.id, "keep")}>Keep this edit</Button></span>
					<span data-goal-doc-undo><Button variant="secondary" size="sm" loading={board.busyOf(edit.id) === "undo"} disabled={!!board.busy} onclick={() => void board.action(edit.id, "undo")}>Undo</Button></span>
					<span class="text-small text-fg-muted">Also a card on the board</span>
				</div>
			{/if}
		</div>
	{/each}

	<div class="paper-doc relative min-w-0 py-2 pl-10 max-sm:pl-8" data-goal-doc={goal.docId ?? ""}>
		{#if !goal.docId}
			<p class="m-0 text-body text-fg-muted">This goal has no goal.md.</p>
		{:else if parts && canvas && synced}
			{#key goal.docId}
				<RichEditor
					fragment={pageFragment(canvas.doc, goal.docId)}
					provider={canvas.provider}
					user={canvas.user}
					editable={!parts.library.readOnly}
					label="goal.md"
					placeholder="Write, or type / for a block"
					page={parts.page.page}
					references={parts.page.references}
					files={parts.page.files}
					{sections}
				/>
			{/key}
		{:else}
			<div class="flex items-center gap-2 text-small text-fg-muted"><Spinner size={14} />Opening goal.md…</div>
		{/if}
	</div>
</div>
</div>
