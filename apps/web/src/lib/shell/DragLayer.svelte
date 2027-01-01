<script lang="ts">
	/*
	 * The new shell's drag layer (F49): follows the window's drag events into `drag` (drag-to-link), and draws the
	 * ghost by the pointer and a ring on the link zone under it, with its hint ("Link to ENG-12", or why not). The
	 * Mod+L "Link to…" picker opens here too. Stateless: `drag` is the org layout's.
	 */
	import { AttachPicker, Icon } from "@yard/shared/ui";
	import { dropHint } from "@yard/shared/ui/dnd/zones.ts";
	import type { DragLink } from "#lib/links/drag-link.svelte.ts";

	interface Props {
		drag: DragLink;
		/** Inside a catalog frame: no window listeners. */
		contained?: boolean;
	}

	let { drag, contained = false }: Props = $props();

	$effect(() => {
		if (contained || typeof window === "undefined") return;
		const start = (event: DragEvent) => drag.start(event);
		const move = (event: DragEvent) => drag.move(event);
		const drop = (event: DragEvent) => void drag.drop(event);
		const end = () => drag.end();
		window.addEventListener("dragstart", start);
		window.addEventListener("dragover", move);
		window.addEventListener("drop", drop);
		window.addEventListener("dragend", end);
		const offTarget = drag.register();
		return () => {
			window.removeEventListener("dragstart", start);
			window.removeEventListener("dragover", move);
			window.removeEventListener("drop", drop);
			window.removeEventListener("dragend", end);
			offTarget();
		};
	});

	const over = $derived(drag.over);
	const items = $derived(drag.picking && drag.subject ? [...drag.subject.candidates()] : []);
</script>

{#if over}
	<div
		class={["ring", { refused: !!over.refusal, contained }]}
		style="left:{over.rect.left}px;top:{over.rect.top}px;width:{over.rect.width}px;height:{over.rect.height}px"
		data-drop-layer={over.refusal ? "refused" : "takes"}
	>
		<span class="p-drop-hint mid" role="status"><Icon name={over.refusal ? "ban" : "link"} class="p-i" />{over.refusal ?? dropHint(over)}</span>
	</div>
{/if}

{#if drag.ghost}
	<div class={["p-drag-ghost", { contained }]} style="left:{drag.ghost.x + 12}px;top:{drag.ghost.y + 12}px" aria-hidden="true">
		<span class="p-chip lg"><Icon name="link" class="p-i" />{drag.ghost.label}</span>
		{#if drag.ghost.count > 1}<span class="p-count p-drag-badge">{drag.ghost.count}</span>{/if}
	</div>
{/if}

{#if drag.picking && drag.subject}
	<AttachPicker
		{items}
		target={drag.subject.title}
		attached={[]}
		busyKey={drag.busy ? "…" : null}
		error={drag.error}
		onpick={(item) => void drag.linkTo(item.key, item.title)}
		onclose={() => drag.pick(false)}
	/>
{/if}

<style>
	.ring {
		position: fixed;
		z-index: 60;
		pointer-events: none;
		border-radius: var(--r-3);
		background: color-mix(in srgb, var(--accent-soft) 45%, transparent);
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.ring.refused {
		background: color-mix(in srgb, var(--danger-soft) 55%, transparent);
		box-shadow: inset 0 0 0 2px var(--danger);
	}
	.ring .p-drop-hint {
		display: inline-flex;
	}
	.ring.refused .p-drop-hint {
		background: var(--danger);
	}
	.p-drag-ghost {
		position: fixed;
		z-index: 61;
	}
	.ring.contained,
	.p-drag-ghost.contained {
		position: absolute;
	}
</style>
