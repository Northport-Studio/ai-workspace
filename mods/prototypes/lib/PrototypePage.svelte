<script lang="ts">
	/*
	 * A prototype's page in the library: its review (`PrototypeReviewBody`: the head with rounds, where it is used, Insert
	 * into a doc, Start work and Write spec, over the grid of its screens or one screen large with its pins, `?screen=`)
	 * inside the library's frame, with the docs' chats on the right and the prototype's own chat shown. "Start work"
	 * opens the work composer, with Refine. On a phone the page has its own head (back, the screen's place, the
	 * prototype's chat) and the chats are full screen.
	 */
	import { goto } from "$app/navigation";
	import { Icon, IconButton } from "@yard/shared/ui";
	import type { LibraryParts } from "@yard/web/lib/library/screen.svelte.ts";
	import LibraryPageFrame, { type LibraryFrame } from "@yard/web/lib/library/LibraryPageFrame.svelte";
	import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import type { PrototypePageState } from "@yard/web/lib/prototypes/prototype-page.svelte.ts";
	import { primaryProject } from "@yard/web/lib/prototypes/projects.ts";
	import PrototypeReviewBody from "@yard/web/lib/prototypes/PrototypeReviewBody.svelte";

	interface Props {
		session: WorkspaceSession;
		parts: LibraryParts;
		proto: PrototypePageState;
		phone: boolean;
	}

	let { session, parts, proto, phone }: Props = $props();

	const library = $derived(parts.library);
	const block = $derived(proto.block);
	const screen = $derived(proto.screen);
	/** "Delete": the layout's confirm dialog asks, then the prototype goes and the page with it. */
	const ondelete = $derived(proto.canEdit && block ? () => (library.deletingPrototype = { id: block.id, title: proto.title }) : undefined);
	const index = $derived(screen ? proto.thumbs.findIndex((t) => t.id === screen.id) + 1 : 0);
	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	/** The project the breadcrumb goes through: the first open one, else the first done one. */
	const project = $derived(primaryProject(proto.projects));

	/** "Start work" in the header opens the work composer with this prototype as a chip: Refine is its mode while a round is open. */
	const work = $derived(session.work);
	function compose() {
		if (!work) return;
		// Implement: the prototype goes in the context, and the overview's composer takes the focus.
		work.start({ mode: "work", specFirst: false, refs: [{ kind: "prototype", id: proto.blockId, label: proto.title || "Prototype", sheetId: library.host.homeId() }] });
	}

	function back() {
		if (screen) proto.openScreen(null);
		else void goto(library.host.href({ doc: library.docId }));
	}

	function step(by: number) {
		const thumbs = proto.thumbs;
		const at = thumbs.findIndex((t) => t.id === screen?.id);
		const next = thumbs[at + by];
		if (next) proto.openScreen(next.id);
	}
</script>

<LibraryPageFrame
	{session}
	{library}
	{phone}
	chats={parts.chats}
	context={() => ({ blocks: [{ sheetId: session.sheetId, blockId: proto.blockId }] })}
	data={{ "data-prototype-page": proto.blockId, "data-round-shown": proto.shown ? String(proto.shown) : undefined, "data-making": proto.making ? String(proto.making) : undefined }}
	barData={{ "data-prototype-bar": "" }}
	{crumbs}
	{phoneHead}
>
	{#snippet children(frame: LibraryFrame)}
		<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-prototype-scroll>
			<PrototypeReviewBody
				{session}
				{proto}
				phone={frame.phone}
				actions={{ oninsert: () => proto.insert(), oncompose: work ? compose : undefined, composeLabel: "Implement", onrefine: proto.canEdit ? () => proto.refineNow() : undefined, onspec: () => proto.writeSpec(), ondelete }}
				onchat={() => {
					proto.showChat();
					if (frame.phone) frame.openChats();
				}}
			/>
		</div>
	{/snippet}
</LibraryPageFrame>

{#snippet crumbs()}
	<a class="truncate text-fg-muted no-underline hover:text-fg" href={library.host.href({ doc: library.docId })}>{library.host.homeName()}</a><span aria-hidden="true">/</span>
	{#if project}
		<!-- In a project: through Work and the project, both links, so the page is a way into it. -->
		<a class="flex-none text-fg-muted no-underline hover:text-fg" href="{base}/projects" data-crumb-work>Projects</a><span aria-hidden="true">/</span>
		<a class="inline-flex min-w-0 items-center gap-1 font-medium text-accent-text no-underline hover:underline" href="{base}/c/{encodeURIComponent(project.slug)}" data-crumb-project={project.slug}><Icon name="layers" size={14} class="flex-none" /><span class="truncate">{project.title || "Project"}</span></a><span aria-hidden="true">/</span>
	{:else}
		<span>Prototypes</span><span aria-hidden="true">/</span>
	{/if}
	{#if screen}
		<button type="button" class="truncate border-none bg-transparent p-0 text-small font-medium text-fg hover:underline" onclick={() => proto.openScreen(null)}>{proto.title}</button><span aria-hidden="true">›</span><span class="truncate font-medium text-fg" data-screen-crumb>{screen.name}</span>
	{:else}
		<span class="truncate font-medium text-fg">{proto.title}</span>
	{/if}
{/snippet}

{#snippet phoneHead(frame: LibraryFrame)}
	<header class="frame-stone flex h-14 flex-none items-center gap-1 bg-bg px-1 text-fg" data-library-phone-head data-tap-region>
		<IconButton label={screen ? "All screens" : `Back to ${library.current?.title || "the docs"}`} size={44} onclick={back}><Icon name="arrow-left" size={18} /></IconButton>
		<div class="flex min-w-0 flex-1 flex-col px-1">
			<span class="truncate text-small text-fg-muted">{screen ? `${proto.title} · round ${proto.pictureRound} · ${index} of ${proto.thumbs.length}` : "Prototype"}</span>
			<span class="truncate text-body font-semibold" data-prototype-title>{screen ? screen.name : proto.title}</span>
		</div>
		{#if screen}
			<IconButton label="Previous screen" size={44} disabled={index <= 1} onclick={() => step(-1)}><Icon name="chevron-left" size={18} /></IconButton>
			<IconButton label="Next screen" size={44} disabled={index >= proto.thumbs.length} onclick={() => step(1)}><Icon name="chevron-right" size={18} /></IconButton>
		{:else}
			<button type="button" class="relative grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg" aria-label="The prototype's chat" data-phone-chats onclick={frame.openChats}><Icon name="message-square" size={18} /></button>
			<IconButton label="Files" size={44} onclick={() => void goto(`${base}/everything?kind=files`)}><Icon name="folder" size={18} /></IconButton>
		{/if}
	</header>
{/snippet}
