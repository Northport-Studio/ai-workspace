<script lang="ts">
	/*
	 * A prototype's page: its head (rounds, where it is used, Insert into a doc, Start work, Write spec) over the grid of
	 * its screens, or one screen large with its pins (`?screen=`); "Start work" floats over the bottom and opens the work composer, with Refine; the
	 * docs' chats are on the right with the prototype's own chat shown. While a round is made, a panel over the screens
	 * says how it stands: the agent at work, its questions to answer (Answer shows its chat), or that it stopped. On a phone the grid is one column, the
	 * comments a sheet and the chats full screen.
	 */
	import { goto } from "$app/navigation";
	import { AvatarStack, Icon, IconButton, Menu, MenuItem, PrototypeHeader, PrototypeProjectStrip, PrototypeProgress, PrototypeScreenCard, PrototypeScreenView, ScreenComments, Spinner } from "@yard/shared/ui";
	import { askInLibrary } from "#lib/library/work-place.ts";
	import type { LibraryParts } from "#lib/library/screen.svelte.ts";
	import DocChats from "#lib/library/DocChats.svelte";
	import BlockFileDialog from "#lib/library/BlockFileDialog.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { PrototypePageState } from "./prototype-page.svelte.ts";
	import { primaryProject } from "./projects.ts";

	interface Props {
		session: WorkspaceSession;
		parts: LibraryParts;
		proto: PrototypePageState;
	}

	let { session, parts, proto }: Props = $props();

	const library = $derived(parts.library);
	const chats = $derived(parts.chats);
	const phone = $derived(viewport.phone);
	const block = $derived(proto.block);
	const screen = $derived(proto.screen);
	/** "Delete": the layout's confirm dialog asks, then the prototype goes and the page with it. */
	const ondelete = $derived(proto.canEdit && block ? () => (library.deletingPrototype = { id: block.id, title: proto.title }) : undefined);
	const saved = $derived(library.canvas.sync === "synced" ? "Saved" : library.canvas.sync === "connecting" ? "Opening…" : "Offline");

	let chatsOpen = $state(false);
	let composerHeight = $state(0);
	$effect(() => {
		if (phone && library.shown) chatsOpen = false;
	});

	let gridWidth = $state(0);
	/** Where a card's comments open: beside it, or to its left when it is in the last column. */
	function cardPlace(i: number): string {
		const cols = Math.max(1, Math.floor((gridWidth + 12) / (210 + 12)));
		const col = i % cols;
		if (cols > 1 && col === cols - 1) return "right:8px;top:calc(100% - 8px)";
		return col === 0 && cols >= 3 ? "left:calc(100% - 24px);top:calc(100% - 8px)" : "left:8px;top:calc(100% - 8px)";
	}
	const index = $derived(screen ? proto.thumbs.findIndex((t) => t.id === screen.id) + 1 : 0);
	const commentTitle = $derived.by(() => {
		const pin = proto.openPinView;
		if (pin) return `Comment ${pin.n}`;
		const id = proto.commentsOf;
		return proto.screensOf(proto.pictureRound).find((s) => s.id === id)?.name ?? "";
	});

	function ask(text: string) {
		void askInLibrary(session, library, chats, { text, blocks: [{ sheetId: session.sheetId, blockId: proto.blockId }], docIds: [], attachments: [], choice: chats.agent.choice });
		chatsOpen = phone;
	}
	/** "Start work" in the header opens the work composer with this prototype as a chip: Refine is its mode while a round is open. */
	const work = $derived(session.work);
	function compose() {
		if (!work) return;
		work.open([{ kind: "prototype", id: proto.blockId, label: proto.title || "Prototype", sheetId: library.host.homeId() }]);
	}

	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	/** The project the breadcrumb goes through: the first open one, else the first done one. */
	const project = $derived(primaryProject(proto.projects));
	/** "Link to a project": a menu of the open projects it is not in, hung from the strip's button. */
	let linking = $state<HTMLElement | null>(null);
	/** On a computer the strip over the head says which project it is in, so the head leaves that stage out. */
	const headStage = $derived(!phone && proto.projects.length ? null : proto.stage);

	/** "Answer" and "Open its log": the prototype's chat, beside the page or full screen on a phone. */
	function openChat() {
		proto.showChat();
		chatsOpen = phone;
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

<svelte:window onkeydown={(event) => event.key === "Escape" && (proto.commentsOf || proto.pin || proto.newPin) && proto.closePopovers()} />

<div class="relative flex min-h-0 min-w-0 flex-1" data-prototype-page={proto.blockId} data-round-shown={proto.shown || undefined} data-making={proto.making ?? undefined}>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg">
		{#if library.shown}
			<BlockFileDialog {session} {library} />
		{/if}
		{#if phone}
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
					<button type="button" class="relative grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg" aria-label="The prototype's chat" data-phone-chats onclick={() => (chatsOpen = true)}><Icon name="chat" size={18} /></button>
					<IconButton label="Files" size={44} onclick={() => void goto(`${base}/files`)}><Icon name="folder" size={18} /></IconButton>
				{/if}
			</header>
		{:else}
			<div class="flex h-12 flex-none items-center gap-2 border-b border-line bg-bg px-4" data-prototype-bar>
				<nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted">
					<a class="truncate text-fg-muted no-underline hover:text-fg" href={library.host.href({ doc: library.docId })}>{library.host.homeName()}</a><span aria-hidden="true">/</span>
					{#if project}
						<!-- In a project: through Work and the project, both links, so the page is a way into it. -->
						<a class="flex-none text-fg-muted no-underline hover:text-fg" href="{base}/projects" data-crumb-work>Work</a><span aria-hidden="true">/</span>
						<a class="inline-flex min-w-0 items-center gap-1 font-medium text-accent-text no-underline hover:underline" href="{base}/c/{encodeURIComponent(project.slug)}" data-crumb-project={project.slug}><Icon name="layers" size={14} class="flex-none" /><span class="truncate">{project.title || "Project"}</span></a><span aria-hidden="true">/</span>
					{:else}
						<span>Prototypes</span><span aria-hidden="true">/</span>
					{/if}
					{#if screen}
						<button type="button" class="truncate border-none bg-transparent p-0 text-small font-medium text-fg hover:underline" onclick={() => proto.openScreen(null)}>{proto.title}</button><span aria-hidden="true">›</span><span class="truncate font-medium text-fg" data-screen-crumb>{screen.name}</span>
					{:else}
						<span class="truncate font-medium text-fg">{proto.title}</span>
					{/if}
				</nav>
				<span class="flex-1"></span>
				<span class="text-small text-fg-muted" role="status">{saved}</span>
				{#if session.everyone.length}<AvatarStack people={session.everyone} />{/if}
			</div>
		{/if}

		<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-prototype-scroll>
			{#if proto.loading}
				<div class="grid h-full place-items-center p-6 text-small text-fg-muted"><span class="flex items-center gap-2"><Spinner size={14} />Opening the prototype…</span></div>
			{:else if !block}
				<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted" data-prototype-missing>This prototype is not on the library any more.</div>
			{:else}
				<div class={["flex flex-col gap-4", phone ? "px-3 pt-3" : "px-6 pt-5"]} style="padding-bottom:{composerHeight + 40}px">
					{#if screen}
						<PrototypeScreenView
							name={screen.name}
							src={session.fileUrl(screen.image)}
							thumbs={proto.thumbs}
							currentId={screen.id}
							pins={proto.pins(screen.id)}
							openPin={proto.openPinView}
							comments={proto.threads(screen.id).length}
							commentsOpen={proto.commentsOf === screen.id}
							kept={screen.kept !== false}
							canEdit={proto.canComment}
							pageHref={proto.pageHref(screen)}
							{phone}
							onall={() => proto.openScreen(null)}
							onscreen={(id) => proto.openScreen(id)}
							onpick={(x, y) => proto.placePin(x, y)}
							onpin={(id) => proto.openPin(id)}
							oncomments={() => proto.toggleComments(screen.id)}
							onkept={(kept) => proto.setKept(screen.id, kept)}
							popover={phone ? undefined : popover}
							draft={proto.screenDraft}
							ondraft={(text) => (proto.screenDraft = text)}
							oncomment={() => proto.commentOnScreen(screen.id)}
						/>
						{#snippet popover(style: string)}{@render comments(screen.id, style)}{/snippet}
					{:else}
						{#if phone}
							<div class="-mx-3 -mt-3 border-b border-line"><PrototypeHeader title={proto.title} subtitle={proto.subtitle} short={proto.short} round={proto.shown} rounds={proto.rounds} making={proto.making} stage={proto.stage} usedIn={proto.usedIn} insertLabel={proto.insertDoc ? `Insert into ${proto.insertDoc.title}` : "Insert into a doc"} canEdit={proto.canEdit} phone onround={(n) => proto.showRound(n)} oninsert={() => proto.insert()} oncompose={work ? compose : undefined} composeLabel={proto.roundChip ? "Refine or start work" : "Start work"} {ondelete} /></div>
						{:else}
							<PrototypeProjectStrip projects={proto.projects} canEdit={proto.canEdit} onopen={(slug) => proto.openUsed(`project:${slug}`)} onlink={(anchor) => (linking = anchor)} onstart={work ? compose : undefined} />
							<PrototypeHeader title={proto.title} subtitle={proto.subtitle} round={proto.shown} rounds={proto.rounds} making={proto.making} stage={headStage} usedIn={proto.usedIn} insertLabel={proto.insertDoc ? `Insert into ${proto.insertDoc.title}` : "Insert into a doc"} canEdit={proto.canEdit} onround={(n) => proto.showRound(n)} onused={(id) => proto.openUsed(id)} oninsert={() => proto.insert()} oncompose={work ? compose : undefined} composeLabel={proto.roundChip ? "Refine or start work" : "Start work"} onspec={() => proto.writeSpec()} {ondelete} />
						{/if}
						{#if proto.progress}
							<PrototypeProgress progress={proto.progress} canEdit={proto.canEdit} onanswer={openChat} onlog={openChat} />
						{/if}
						{#if block.round >= 1}
							<div class={["grid gap-3", phone ? "grid-cols-1" : "grid-cols-[repeat(auto-fill,minmax(210px,1fr))]"]} data-screen-grid bind:clientWidth={gridWidth}>
								{#each proto.cards as card, i (card.id)}
									<PrototypeScreenCard
										{card}
										canEdit={proto.canComment}
										canKeep={proto.canKeep}
										commentsOpen={proto.commentsOf === card.id}
										{phone}
										onopen={() => proto.openScreen(card.id)}
										oncomments={() => proto.toggleComments(card.id)}
										onkept={(kept) => proto.setKept(card.id, kept)}
										popover={!phone && proto.commentsOf === card.id ? cardPopover : undefined}
									/>
									{#snippet cardPopover()}{@render comments(card.id, cardPlace(i))}{/snippet}
								{/each}
							</div>
							{@const log = proto.changes}
							{#if log.changed.length || log.untouched.length}
								<section class="mt-4 flex flex-col gap-3 rounded-lg border border-line p-3 text-small" data-change-log>
									<h2 class="m-0 text-body font-medium">Change log, round {proto.pictureRound}</h2>
									{#if log.changed.length}
										<div>
											<h3 class="m-0 mb-1 text-small font-medium">Deliberately changed</h3>
											<ul class="m-0 flex list-disc flex-col gap-1 pl-5">
												{#each log.changed as item}<li><span>{item.what}</span> <span class="text-fg-muted">— {item.why}</span></li>{/each}
											</ul>
										</div>
									{/if}
									{#if log.untouched.length}
										<div>
											<h3 class="m-0 mb-1 text-small font-medium">Left untouched <span class="font-normal text-fg-muted">(stays as in the app)</span></h3>
											<ul class="m-0 flex list-disc flex-col gap-1 pl-5">
												{#each log.untouched as item}<li><span>{item.what}</span>{#if item.note} <span class="text-fg-muted">— {item.note}</span>{/if}</li>{/each}
											</ul>
										</div>
									{/if}
								</section>
							{/if}
						{/if}
					{/if}
				</div>
			{/if}
		</div>

	</div>

	{#if !phone}
		<div class="flex min-h-0 w-[420px] flex-none" style="max-width:40vw">
			<DocChats {session} {library} {chats} onask={ask} />
		</div>
	{:else if chatsOpen}
		<div class="fixed inset-0 z-50 flex flex-col bg-surface pt-[var(--safe-top)]" data-phone-chats-open>
			<DocChats {session} {library} {chats} onask={ask} onclose={() => (chatsOpen = false)} />
		</div>
	{/if}
</div>

{#if linking}
	<Menu anchor={linking} placement="bottom-end" width={280} label="Link to a project" onclose={() => (linking = null)}>
		{#each proto.linkable as project (project.id)}
			<MenuItem onselect={() => ((linking = null), void proto.linkTo(project))}>
				{#snippet leading()}<Icon name="layers" size={14} class="text-fg-muted" />{/snippet}
				<span class="min-w-0 flex-1 truncate" data-link-project={project.id}>{project.title}</span>
			</MenuItem>
		{:else}
			<span class="px-2.5 py-1.5 text-small text-fg-muted">No open project to link it to</span>
		{/each}
	</Menu>
{/if}

{#if phone && (proto.commentsOf || proto.openPinView)}
	{@const id = proto.commentsOf ?? screen?.id}
	{#if id}{@render comments(id, "", true)}{/if}
{/if}

{#snippet comments(screenId: string, style: string, sheet = false)}
	{@const pin = proto.openPinView}
	{@const name = proto.screensOf(proto.pictureRound).find((s) => s.id === screenId)?.name ?? "this screen"}
	<ScreenComments
		title={commentTitle}
		comments={pin ? (pin.id === "new" ? [] : proto.commentItems(screenId, pin.id)) : proto.commentItems(screenId)}
		placeholder={pin?.id === "new" ? "Comment here" : `Reply, or comment on ${pin ? `Comment ${pin.n}` : name}`}
		draft={proto.draft}
		replyTo={pin ? null : proto.replyingTo}
		canEdit={proto.canComment}
		{sheet}
		{style}
		autofocus={pin?.id === "new"}
		empty={pin?.id === "new" ? "What should change here?" : proto.canComment ? `No comments on ${name} yet.` : "No comments on this round."}
		ondraft={(text) => (proto.draft = text)}
		onsubmit={() => proto.submit(screenId)}
		onreply={pin ? undefined : (id) => proto.reply(id)}
		onclose={() => proto.closePopovers()}
		attached={proto.attached}
		attachFind={proto.canComment ? proto.attachFind : null}
		onfiles={proto.canComment ? (files) => proto.attachFiles(files) : undefined}
		ondropdata={(data) => proto.attachDrop(data)}
		onunattach={(id) => proto.unattach(id)}
		editing={proto.editing}
		onedit={(id) => proto.edit(id)}
		oneditdraft={(text) => proto.setEditing(text)}
		onsave={() => proto.saveEdit()}
		ondelete={(id) => proto.deleteComment(id)}
	/>
{/snippet}


