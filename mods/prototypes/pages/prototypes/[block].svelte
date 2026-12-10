<script lang="ts">
	/*
	 * A prototype's page (`<base>/prototypes/<block>`, `?screen=<id>` for one screen large, `?sheet=<id>` for one kept in a
	 * document of docs kept apart). That document is opened as on the doc page, with the composer's Refine mode for this prototype.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import { Spinner } from "@yard/shared/ui";
	import { CanvasState, detachedCanvas } from "@yard/web/lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "@yard/web/lib/library/canvas-hold.ts";
	import { openLibraryScreen, type LibraryParts } from "@yard/web/lib/library/screen.svelte.ts";
	import PrototypePage from "@yard/web/lib/prototypes/PrototypePage.svelte";
	import { PrototypePageState } from "@yard/web/lib/prototypes/prototype-page.svelte.ts";
	import { viewport } from "@yard/web/lib/state/viewport.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const blockId = $derived(params.block ?? "");
	/** The document that keeps the prototype: the workspace's own unless the address or the library names another. */
	const home = $derived(session.sheets?.homeFor(page.url.searchParams.get("sheet"), blockId));
	const missing = $derived(home === "missing");
	/** The document to open; undefined until it can be told. */
	const sheet = $derived(home === "missing" ? undefined : home);
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		const sheetId = sheet;
		void viewer;
		if (sheetId === undefined) return;
		// The document as its doc page had it open: the page does not load it again.
		const held = untrack(() => {
			if (session.sheetId !== sheetId) session.sheetId = sheetId;
			session.setView("canvas");
			return holdCanvas(session.canvasHost, viewer, () => detachedCanvas(session.canvasHost));
		});
		canvas = held.state;
		return () => {
			held.release();
			canvas = null;
		};
	});

	let parts = $state.raw<LibraryParts | null>(null);
	let proto = $state.raw<PrototypePageState | null>(null);
	$effect(() => {
		const state = canvas;
		const id = blockId;
		if (!state || !id) return;
		const made = untrack(() => {
			let pageState: PrototypePageState | null = null;
			const opened = openLibraryScreen(session, state, {
				base,
				away: true,
				prototypeId: id,
				refine: { blockId: () => id, chip: () => pageState?.roundChip, send: (overall, attachments) => pageState?.refine(overall, attachments) ?? Promise.resolve(false) },
			});
			pageState = new PrototypePageState(opened.parts, session, id, {
				screen: () => page.url.searchParams.get("screen"),
				show: (screenId) => {
					const url = new URL(page.url.href);
					if (screenId) url.searchParams.set("screen", screenId);
					else url.searchParams.delete("screen");
					void goto(`${url.pathname}${url.search}`, { reset: false });
				},
			});
			// The prototype's own chat is the tab shown, named after it.
			opened.parts.chats.show({ kind: "block", id, chatId: null });
			return { opened, pageState };
		});
		parts = made.opened.parts;
		proto = made.pageState;
		return () => {
			made.opened.dispose();
			parts = null;
			proto = null;
		};
	});
</script>

<svelte:head><title>{proto?.block ? proto.title : "Prototype"}</title></svelte:head>

{#if missing}
	<div class="grid flex-1 place-items-center p-6 text-body text-fg-muted" data-prototype-state="missing">This prototype is not there, or you cannot open it.</div>
{:else if parts && proto}
	<PrototypePage {session} phone={viewport.phone} {parts} {proto} />
{:else}
	<div class="grid flex-1 place-items-center"><Spinner size={16} /></div>
{/if}
