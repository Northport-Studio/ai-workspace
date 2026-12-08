<script lang="ts">
	/* The line above a board tab that has draft monitors: how many, and "Turn on N ready" for the tab. */
	import { DraftsLine } from "@yard/shared/ui";
	import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		/** The open tab; null for the first one. */
		sheetId: string | null;
	}

	let { canvas, sheetId }: Props = $props();

	const monitors = $derived(canvas.monitors);
	const drafts = $derived(monitors.drafts);
	// The lists say which of the tab's monitor blocks are drafts.
	const any = $derived(canvas.blocks.some((block) => block.type === "flow" || block.type === "cron" || block.type === "environment"));
	$effect(() => (any ? monitors.store.use(["flows", "cron", "environments"]) : undefined));
	let busy = $state(false); // ui-state: the request is under way

	async function turnOn() {
		busy = true;
		try {
			const result = await monitors.store.turnOnReady({ sheetId });
			const n = result.turnedOn.length;
			canvas.host.toast(n ? `Turned on ${n} ${n === 1 ? "monitor" : "monitors"}. ${n === 1 ? "It runs" : "They run"} from now on.` : "Nothing was ready to turn on.");
		} catch (err) {
			canvas.host.toast(`The drafts were not turned on: ${(err as Error).message}`, "error");
		} finally {
			busy = false;
		}
	}
</script>

<!-- One primary button on the board: while blocks are selected it is the selection bar's, and this one steps back. -->
<DraftsLine count={drafts.count} ready={drafts.ready} canEdit={monitors.canEdit} {busy} variant={canvas.selection.size > 0 ? "secondary" : "primary"} onturnon={() => void turnOn()} />
