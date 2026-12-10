<script lang="ts">
	/*
	 * The prototypes list. Every "Build prototype" made away from a doc lands here (from the feedback inbox, Home, a canvas,
	 * a monitor): the request is made in the workspace's prototype library (its own document, never a canvas),
	 * held open without showing it, and the new prototype's page opens once the library lists it (several asked for at
	 * once: the page stays on the list, which shows them all).
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { CanvasState, detachedCanvas } from "@yard/web/lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "@yard/web/lib/library/canvas-hold.ts";
	import { makeOnLibrary } from "@yard/web/lib/library/make-prototype.svelte.ts";
	import SectionOverviewPage from "@yard/web/lib/workspace/SectionOverviewPage.svelte";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";

	const session = useSession();
	const wanted = $derived(session.prototypeRequest);
	const sheet = $derived(session.sheets?.loaded ? null : undefined);
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	/** Requests made from this page still being made, and how many this run of requests made. */
	let pending = 0;
	let madeInRun = 0;

	/** Makes the request, then opens the prototype's page when it is the only one asked for and the list is still on screen. */
	async function make(state: CanvasState, request: NonNullable<typeof session.prototypeRequest>): Promise<void> {
		const list = `${base}/prototypes`;
		pending++;
		let id: string | null = null;
		try {
			const made = await makeOnLibrary(session, state, request);
			if (made) {
				madeInRun++;
				await made.listed;
				id = made.id;
			}
		} finally {
			pending--;
		}
		if (pending > 0 || session.prototypeRequest) return;
		const single = madeInRun === 1;
		madeInRun = 0;
		if (!id || !single || page.url.pathname !== list) return;
		await goto(`${list}/${encodeURIComponent(id)}`);
	}

	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		const sheetId = sheet;
		void viewer;
		if (!wanted || sheetId === undefined) return;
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

	$effect(() => {
		const state = canvas;
		const request = session.prototypeRequest;
		if (!request || !state || state.sync !== "synced") return;
		if (request.links.length > 0 && state.blocks.length === 0) return;
		untrack(() => {
			session.prototypeRequest = null;
			void make(state, request);
		});
	});
</script>

<SectionOverviewPage kind="prototypes" {session} />
