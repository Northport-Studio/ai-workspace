<script lang="ts">
	/*
	 * The prototypes list. Every "Build prototype" made away from a doc lands here (from the feedback inbox, Home, a canvas,
	 * a monitor): the request is made in the workspace's prototype library (the first board's first tab, never a canvas),
	 * held open without showing it, and the page lists the new prototype.
	 */
	import { untrack } from "svelte";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "#lib/board/canvas-hold.ts";
	import { recordFeedbackLinks } from "#lib/feedback/made.ts";
	import SectionOverviewPage from "#lib/workspace/SectionOverviewPage.svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const wanted = $derived(session.prototypeRequest);
	const sheet = $derived.by((): string | null | undefined => {
		const list = session.sheets;
		const board = list?.firstBoard;
		if (!list?.loaded || !board) return undefined;
		return list.tabsOf(board.id)[0]?.id ?? null;
	});
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		const sheetId = sheet;
		void viewer;
		if (!wanted || sheetId === undefined) return;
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

	$effect(() => {
		const state = canvas;
		const request = session.prototypeRequest;
		if (!request || !state || state.sync !== "synced") return;
		if (request.links.length > 0 && state.blocks.length === 0) return;
		untrack(() => {
			session.prototypeRequest = null;
			const sheetId = session.sheetId;
			void state.prototypes.request(request.what, request.links).then(async (made) => {
				if (made) void listed(made.id);
				const entryIds = request.feedbackEntryIds ?? [];
				if (made && entryIds.length && !(await recordFeedbackLinks(entryIds, { kind: "prototype", id: made.id, sheetId, title: made.title }))) session.toast(`The prototype was made, but the feedback ${entryIds.length > 1 ? "entries" : "entry"} could not be told about it.`, "error");
			});
		});
	});

	/** The list is read from the server: read it again until the new prototype is in it (its document reaches the server a moment later). */
	async function listed(id: string) {
		for (let tries = 0; tries < 10; tries++) {
			await session.sheets?.loadItems();
			if (session.sheets?.boardItems.some((held) => held.prototypes.some((proto) => proto.id === id))) return;
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
	}
</script>

<SectionOverviewPage kind="prototypes" />
