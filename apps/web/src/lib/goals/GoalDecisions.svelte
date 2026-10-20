<script lang="ts">
	/*
	 * A goal's Decisions: goal.md in the doc editor, as on its board's doc page (headings, paragraphs, the block handles
	 * in the gutter, "/" for blocks, the Decisions blocks), under a readiness bar with its confidence word. The board's
	 * document is opened as the prototype page opens it; the sections the goal agent added from a message are marked,
	 * each with an Undo.
	 */
	import { untrack } from "svelte";
	import { pageFragment } from "@yard/shared/canvas";
	import { Spinner } from "@yard/shared/ui";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "#lib/board/canvas-hold.ts";
	import { openBoardScreen, type BoardParts } from "#lib/board/screen.svelte.ts";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import type { SectionMark } from "#lib/editor/section-marks.ts";
	import type { GoalDto } from "#lib/state/goals.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		canEdit: boolean;
	}

	let { session, goal, canEdit }: Props = $props();

	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	const board = $derived(goal.boardId ? (session.sheets?.boards.find((b) => b.id === goal.boardId) ?? null) : (session.sheets?.firstBoard ?? null));
	/** The tab whose document keeps the board's docs; undefined until the list of boards says which. */
	const sheet = $derived.by((): string | null | undefined => {
		const list = session.sheets;
		if (!list?.loaded || !board) return undefined;
		return list.tabsOf(board.id)[0]?.id ?? null;
	});
	const viewer = $derived(!canEdit || session.sheetReadOnly);

	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		const sheetId = sheet;
		void viewer;
		if (sheetId === undefined) return;
		const held = untrack(() => {
			if (session.sheetId !== sheetId) session.sheetId = sheetId;
			return holdCanvas(session.canvasHost, viewer, () => new CanvasState(session.canvasHost));
		});
		canvas = held.state;
		return () => {
			held.release();
			canvas = null;
		};
	});

	let parts = $state.raw<BoardParts | null>(null);
	$effect(() => {
		const state = canvas;
		const docId = goal.docId;
		if (!state || !docId) return;
		const opened = untrack(() => openBoardScreen(session, state, { base, away: true }));
		opened.parts.board.docId = docId;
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

<div class="flex min-w-0 flex-col gap-4" data-goal-decisions>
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

	<div class="paper-doc relative min-w-0 rounded-panel border border-line bg-surface py-6 pl-14 pr-8 max-sm:pl-10 max-sm:pr-4" data-goal-doc={goal.docId ?? ""}>
		{#if !goal.docId}
			<p class="m-0 text-body text-fg-muted">This goal has no goal.md.</p>
		{:else if parts && canvas && synced}
			{#key goal.docId}
				<RichEditor
					fragment={pageFragment(canvas.doc, goal.docId)}
					provider={canvas.provider}
					user={canvas.user}
					editable={!parts.board.readOnly}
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
