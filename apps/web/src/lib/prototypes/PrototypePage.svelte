<script lang="ts">
	/*
	 * A prototype's page: its head (rounds, where it is used, Insert into a doc, Start work, Write spec) over the grid of
	 * its screens, or one screen large with its pins (`?screen=`); the composer floats over the bottom with Refine; the
	 * board's chats are on the right with the prototype's own chat shown. On a phone the grid is one column, the
	 * comments a sheet and the chats full screen.
	 */
	import { goto } from "$app/navigation";
	import { AvatarStack, DocComposer, Drawer, Icon, IconButton, PrototypeHeader, PrototypeScreenCard, PrototypeScreenView, ScreenComments, Spinner } from "@yard/shared/ui";
	import type { BoardParts } from "#lib/board/screen.svelte.ts";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import DocChats from "#lib/board/DocChats.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import WorkspaceNavHost from "#lib/workspace/WorkspaceNavHost.svelte";
	import { NavLevel } from "#lib/workspace/nav-level.svelte.ts";
	import type { PrototypePageState } from "./prototype-page.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		parts: BoardParts;
		proto: PrototypePageState;
	}

	let { session, parts, proto }: Props = $props();

	const board = $derived(parts.board);
	const chats = $derived(parts.chats);
	const composer = $derived(parts.composer);
	const phone = $derived(viewport.phone);
	const block = $derived(proto.block);
	const screen = $derived(proto.screen);
	const saved = $derived(board.canvas.sync === "synced" ? "Saved" : board.canvas.sync === "connecting" ? "Opening…" : "Offline");

	let picker = $state<HTMLInputElement>();
	let drawer = $state(false);
	let chatsOpen = $state(false);
	let composerHeight = $state(0);
	const drawerLevel = new NavLevel();
	$effect(() => {
		if (phone && board.shown) {
			drawer = false;
			chatsOpen = true;
		}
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
		composer.mode = "ask";
		composer.text = text;
		void composer.send();
		chatsOpen = phone;
	}

	function back() {
		if (screen) proto.openScreen(null);
		else void goto(board.host.href({ doc: board.docId }));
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
		{#if phone}
			<header class="frame-stone flex h-14 flex-none items-center gap-1 bg-bg px-1 text-fg" data-board-phone-head data-tap-region>
				<IconButton label={screen ? "All screens" : `Back to ${board.current?.title || "the board"}`} size={44} onclick={back}><Icon name="arrow-left" size={18} /></IconButton>
				<div class="flex min-w-0 flex-1 flex-col px-1">
					<span class="truncate text-small text-fg-muted">{screen ? `${proto.title} · round ${proto.pictureRound} · ${index} of ${proto.thumbs.length}` : "Prototype"}</span>
					<span class="truncate text-body font-semibold" data-prototype-title>{screen ? screen.name : proto.title}</span>
				</div>
				{#if screen}
					<IconButton label="Previous screen" size={44} disabled={index <= 1} onclick={() => step(-1)}><Icon name="chevron-left" size={18} /></IconButton>
					<IconButton label="Next screen" size={44} disabled={index >= proto.thumbs.length} onclick={() => step(1)}><Icon name="chevron-right" size={18} /></IconButton>
				{:else}
					<button type="button" class="relative grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg" aria-label="The prototype's chat" data-phone-chats onclick={() => (chatsOpen = true)}><Icon name="chat" size={18} /></button>
					<IconButton label="Docs and files" size={44} onclick={() => (drawer = true)}><Icon name="dots" size={18} /></IconButton>
				{/if}
			</header>
		{:else}
			<div class="flex h-12 flex-none items-center gap-2 border-b border-line bg-bg px-4" data-prototype-bar>
				<nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted">
					<a class="truncate text-fg-muted no-underline hover:text-fg" href={board.host.href({ doc: board.docId })}>{board.host.boardName()}</a><span aria-hidden="true">/</span><span>Prototypes</span><span aria-hidden="true">/</span>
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
				<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted" data-prototype-missing>This prototype is not on the board any more.</div>
			{:else}
				<div class={["flex flex-col gap-4", phone ? "px-3 pt-3" : "px-6 pt-5"]} style="padding-bottom:{composerHeight + 40}px">
					{#if screen}
						<PrototypeScreenView
							name={screen.name}
							src={session.fileUrl(screen.image)}
							{index}
							total={proto.thumbs.length}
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
							<div class="-mx-3 -mt-3 border-b border-line"><PrototypeHeader title={proto.title} subtitle={proto.subtitle} short={proto.short} round={proto.shown} rounds={proto.rounds} making={proto.making} stage={proto.stage} usedIn={proto.usedIn} insertLabel={proto.insertDoc ? `Insert into ${proto.insertDoc.title}` : "Insert into a doc"} canEdit={proto.canEdit} phone onround={(n) => proto.showRound(n)} oninsert={() => proto.insert()} onstart={() => proto.startWork()} /></div>
						{:else}
							<PrototypeHeader title={proto.title} subtitle={proto.subtitle} round={proto.shown} rounds={proto.rounds} making={proto.making} stage={proto.stage} usedIn={proto.usedIn} insertLabel={proto.insertDoc ? `Insert into ${proto.insertDoc.title}` : "Insert into a doc"} canEdit={proto.canEdit} onround={(n) => proto.showRound(n)} onused={(id) => proto.openUsed(id)} oninsert={() => proto.insert()} onstart={() => proto.startWork()} onspec={() => proto.writeSpec()} />
						{/if}
						{#if block.round < 1}
							<p class="m-0 flex items-center gap-2 text-small text-fg-muted" data-prototype-first><Spinner size={14} />The first round is being made. Its screens show here as they come in.</p>
						{:else}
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
						{/if}
					{/if}
				</div>
			{/if}
		</div>

		{#if block}
			<div class={["pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center", phone ? "px-2 pb-2" : "px-6 pb-5"]} data-doc-composer-dock>
				<div class="pointer-events-auto w-full max-w-[720px]" bind:clientHeight={composerHeight}>{@render composerView()}</div>
			</div>
		{/if}
	</div>

	{#if !phone}
		<div class={["flex min-h-0 flex-none", chats.activeTab?.kind === "file" ? "w-[460px]" : "w-[420px]"]} style="max-width:40vw">
			<DocChats {session} {board} {chats} onask={ask} oninsert={(id) => parts.page.insert(id)} />
		</div>
	{:else if chatsOpen}
		<div class="fixed inset-0 z-50 flex flex-col bg-surface pt-[var(--safe-top)]" data-phone-chats-open>
			<DocChats {session} {board} {chats} onask={ask} oninsert={(id) => parts.page.insert(id)} onclose={() => (chatsOpen = false)} />
		</div>
	{/if}
</div>

{#if phone && (proto.commentsOf || proto.openPinView)}
	{@const id = proto.commentsOf ?? screen?.id}
	{#if id}{@render comments(id, "", true)}{/if}
{/if}

{#if phone && drawer}
	<Drawer label="Docs and files" data={{ "data-board-drawer": "" }} onclose={() => (drawer = false)}>
		<WorkspaceNavHost {session} open variant="drawer" base={`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`} place="board" level={drawerLevel} ontoggle={(open) => (drawer = open)} onpeople={() => {}} />
	</Drawer>
{/if}

<input bind:this={picker} type="file" multiple hidden onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	composer.addFiles([...(input.files ?? [])]);
	input.value = "";
}} />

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
	/>
{/snippet}

{#snippet composerView()}
	<DocComposer
		text={composer.text}
		ontext={(value) => (composer.text = value)}
		placeholder={composer.placeholder}
		chip={composer.chip}
		roundChip={proto.roundChip}
		context={composer.context}
		contextOpen={composer.contextOpen}
		oncontextopen={(open) => ((composer.contextOpen = open), open && ((composer.attachOpen = false), composer.openSearch(false)))}
		onremovecontext={(id) => composer.removeContext(id)}
		notRead={composer.notRead}
		attachments={composer.attachmentViews}
		onremoveattachment={(id) => composer.removeAttachment(id)}
		onretry={(id) => composer.retry(id)}
		transcribed={composer.transcribed}
		attachOpen={composer.attachOpen}
		onattachopen={(open) => ((composer.attachOpen = open), open && (composer.contextOpen = false))}
		onattach={(kind) => void composer.attachFrom(kind, () => picker?.click())}
		search={{ open: composer.search.open, query: composer.search.query, items: composer.searchItems, active: composer.search.active }}
		onsearch={(open) => composer.openSearch(open)}
		onsearchquery={(query) => (composer.search = { ...composer.search, query, active: 0 })}
		onsearchpick={(id) => composer.pick(id)}
		onsearchmove={(by) => composer.moveSearch(by)}
		modes={composer.modes}
		mode={composer.mode}
		onmode={(mode) => (composer.mode = mode)}
		specify={{ open: composer.specifyOpen, prefs: composer.prefs, summary: composer.specifySummary }}
		onspecify={(open) => (composer.specifyOpen = open)}
		onprefs={(prefs) => composer.setPrefs(prefs)}
		canSend={composer.canSend}
		sending={composer.sending}
		onsend={() => void composer.send()}
		onstop={() => void composer.stop()}
		offline={!composer.online}
		queued={composer.queued && composer.online}
		expanded={composer.expanded}
		onexpand={() => (composer.expanded = !composer.expanded)}
		modelLabel={composer.takesModel ? chats.agent.label : undefined}
		onpickmodel={(anchor) => (composer.modelAnchor = composer.modelAnchor ? null : anchor)}
		dictating={composer.dictation.listening}
		ondictate={() => composer.dictate()}
		onfiles={(files) => composer.addFiles(files)}
		{phone}
		disabled={board.readOnly}
	/>
{/snippet}

{#if composer.modelAnchor}<AgentPickerPopover agent={chats.agent} anchor={composer.modelAnchor} onclose={() => (composer.modelAnchor = null)} />{/if}

