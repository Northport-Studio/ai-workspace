<script lang="ts">
	/**
	 * What a ticket frame asked the app to draw (`FrameTicket`): the context picker (`yard.pick`) and each task's
	 * description doc in the Docs editor, fixed over the frame's element and clipped to the frame. The editor's height
	 * goes back to the frame, which sizes its element to it.
	 */
	import { pageFragment } from "@yard/shared/canvas";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	import { personColor } from "#lib/editor/caret.ts";
	import ContextDialog from "#lib/workspace/ContextDialog.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { FrameDocShown, FrameTicket } from "./frame-ticket.svelte.ts";

	interface Props {
		ticket: FrameTicket;
		session: WorkspaceSession | null;
	}

	let { ticket, session }: Props = $props();

	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	const user = $derived(session ? { name: session.user.name, color: personColor(session.user.id) } : { name: "You", color: personColor("you") });

	/** Tells the frame how tall the editor is, as it grows and shrinks. */
	function measured(el: HTMLElement, shown: FrameDocShown) {
		let last = -1;
		const observer = new ResizeObserver(() => {
			const height = Math.ceil(el.getBoundingClientRect().height);
			if (height !== last) shown.onheight((last = height));
		});
		observer.observe(el);
		return { destroy: () => observer.disconnect() };
	}
</script>

{#if ticket.picking && session}
	{@const picking = ticket.picking}
	<ContextDialog {session} title={picking.opts.title || "Add context"} initial={[]} confirm={(count) => `Add ${count} ${count === 1 ? "item" : "items"}`} onconfirm={(refs) => ticket.picked(refs)} onclose={() => ticket.picked([])} />
{/if}

{#each ticket.docs as shown (shown)}
	{@const room = ticket.room}
	{#if shown.at && room}
		{@const at = shown.at}
		<div class="pointer-events-none fixed z-10 overflow-hidden" style:left="{at.clip.x}px" style:top="{at.clip.y}px" style:width="{at.clip.w}px" style:height="{at.clip.h}px" data-frame-doc={shown.docId}>
			<div class="paper pointer-events-auto absolute text-fg" style:left="{at.rect.x - at.clip.x}px" style:top="{at.rect.y - at.clip.y}px" style:width="{at.rect.w}px" use:measured={shown}>
				{#if LoadedEditor}<LoadedEditor label="Description" fragment={pageFragment(room.doc, shown.docId)} provider={room.provider} {user} editable={!!session} plus />{/if}
			</div>
		</div>
	{/if}
{/each}
