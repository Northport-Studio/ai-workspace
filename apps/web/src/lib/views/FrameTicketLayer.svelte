<script lang="ts">
	/**
	 * What a ticket frame asked the app to draw (`FrameTicket`): the context picker (`yard.pick`) and each task's
	 * description doc in the Docs editor, fixed over the frame's element and clipped to the frame. The editor's height
	 * goes back to the frame, which sizes its element to it. Reply boxes to a project's agent (`yard.reply`) are drawn
	 * the same way: the shared comment field, with `@` things, files, a screenshot and `/`, and who it goes to.
	 */
	import { Button, Composer } from "@yard/shared/ui";
	import { attachables } from "#lib/chat/attachables.ts";
	import { pageFragment } from "@yard/shared/canvas";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	import { personColor } from "#lib/editor/caret.ts";
	import ContextDialog from "#lib/workspace/ContextDialog.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { FrameTicket } from "./frame-ticket.svelte.ts";
	import { replyPlaceholder, type FrameReplyShown } from "./frame-reply.svelte.ts";

	interface Props {
		ticket: FrameTicket;
		session: WorkspaceSession | null;
	}

	let { ticket, session }: Props = $props();

	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	const user = $derived(session ? { name: session.user.name, color: personColor(session.user.id) } : { name: "You", color: personColor("you") });

	/** The workspace's things `@` and the paperclip's search offer in a reply box: the project's first. */
	function findFor(shown: FrameReplyShown) {
		const found = attachables(
			{ kind: "project", id: shown.project },
			{
				docs: session?.library?.library.docs ?? [],
				blocks: session?.canvasBlocks ? { entries: session.canvasBlocks, sheetId: null, sheetName: "Canvas" } : null,
				projects: (session?.containers ?? []).filter((c) => !c.closedAt).map((c) => ({ id: c.id, title: c.title, links: c.links, repoIds: c.repos.map((repo) => repo.repoId) })),
			},
		);
		return { place: "In this project", items: found.items, onpick: (id: string) => shown.attach([found.refOf(id)].filter((ref) => !!ref)) };
	}

	/** Tells the frame how tall the editor (or box) is, as it grows and shrinks. */
	function measured(el: HTMLElement, shown: { onheight: (height: number) => void }) {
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
	<ContextDialog {session} title={picking.opts.title || "Add context"} initial={[]} more feedback={ticket.feedback} confirm={(count) => `Add ${count} ${count === 1 ? "item" : "items"}`} onconfirm={(refs) => ticket.picked(refs)} onclose={() => ticket.picked([])} />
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

{#each ticket.replies as shown (shown)}
	{#if shown.at && session}
		{@const at = shown.at}
		<div class="pointer-events-none fixed z-10 overflow-hidden" style:left="{at.clip.x}px" style:top="{at.clip.y}px" style:width="{at.clip.w}px" style:height="{at.clip.h}px" data-frame-reply={shown.project}>
			<div class="pointer-events-auto absolute flex flex-col gap-1 text-fg" style:left="{at.rect.x - at.clip.x}px" style:top="{at.rect.y - at.clip.y}px" style:width="{at.rect.w}px" use:measured={shown}>
				{#if shown.opts.to}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-frame-reply-to>To {shown.opts.to}</span>{/if}
				<Composer
					variant="comment"
					value={shown.text}
					placeholder={replyPlaceholder(shown.opts)}
					ariaLabel={shown.opts.to ? `Reply to ${shown.opts.to}` : "Reply to the agent"}
					oninput={(text) => (shown.text = text)}
					onsend={() => void shown.send()}
					attachments={shown.files.items}
					onfiles={(list) => shown.files.addFiles(list)}
					ondropdata={(data) => shown.files.drop(data)}
					onremoveattachment={(id) => shown.files.remove(id)}
					attachFind={findFor(shown)}
					onscreenshot={shown.onscreenshot}
					commands={shown.commands}
				>
					{#snippet actions()}
						<Button variant="primary" size="sm" loading={shown.busy} disabled={!shown.canSend} onclick={() => void shown.send()}>Send</Button>
					{/snippet}
				</Composer>
			</div>
		</div>
	{/if}
{/each}
