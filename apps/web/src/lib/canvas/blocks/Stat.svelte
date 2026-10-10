<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { StatBlock } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"stat">;
		/** Drawn to be picked from (a dialog's copy of the board): nothing on it can be pressed. */
		preview?: boolean;
	}

	let { canvas, block, preview = false }: Props = $props();

	const stats = $derived(canvas.stats);
	const view = $derived(stats.view(block));
	const canEdit = $derived(stats.canEdit && !preview);
</script>

<StatBlock
	title={view.title}
	database={view.database}
	loading={view.loading}
	missing={view.missing}
	working={view.working}
	proposal={view.proposal}
	answer={view.answer}
	error={view.error}
	draft={preview ? null : view.draft}
	busy={view.busy}
	{canEdit}
	onapprove={() => void stats.approve(block)}
	onedit={() => stats.edit(block)}
	ondraft={(sql) => stats.setDraft(block.id, sql)}
	onsave={() => void stats.saveDraft(block)}
	oncancel={() => stats.cancelEdit(block.id)}
	onlog={preview ? undefined : () => stats.openLog(block)}
	onstop={() => void canvas.blockChats.stop(block.id)}
	onfix={() => void stats.fix(block)}
/>
