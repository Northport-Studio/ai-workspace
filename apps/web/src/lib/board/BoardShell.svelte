<script lang="ts">
	/*
	 * A board on screen: the open doc with the composer floating over it, and the chats (and files opened beside
	 * them) on the right. The side nav is the workspace sidebar's board level (`WorkspaceNavHost`). On a phone the side
	 * nav is a drawer behind ☰, the composer a bottom sheet and the chats full screen.
	 */
	import { BoardNav, DocComposer, Drawer, Icon, IconButton } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { BoardState } from "./board.svelte.ts";
	import type { DocComposerState } from "./composer.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";
	import DocChats from "./DocChats.svelte";
	import DocPage from "./DocPage.svelte";
	import type { BoardNavProps } from "./nav-props.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		board: BoardState;
		page: DocPageState;
		chats: DocChatsState;
		composer: DocComposerState;
		/** The side nav's props, for a phone's drawer. */
		nav: () => BoardNavProps;
	}

	let { session, board, page, chats, composer, nav }: Props = $props();

	let picker = $state<HTMLInputElement>();
	let drawer = $state(false);
	let chatsOpen = $state(false);
	const phone = $derived(viewport.phone);
	const saved = $derived(board.canvas.sync === "synced" ? (session.dirty.length ? "Saved" : "Saved") : board.canvas.sync === "connecting" ? "Opening…" : "Offline");
	const chatCount = $derived(chats.chatsOn(board.docId).length);

	function ask(text: string) {
		composer.mode = "ask";
		composer.text = text;
		void composer.send();
		chatsOpen = phone;
	}
</script>

<div class="relative flex min-h-0 min-w-0 flex-1" data-board-shell data-board-doc={board.docId ?? ""}>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
		{#if phone}
			<div class="flex h-14 flex-none items-center gap-1 border-b border-line bg-bg px-2" data-board-phone-head>
				<IconButton label="Docs and files" size={44} onclick={() => (drawer = true)}><Icon name="menu" size={18} /></IconButton>
				<div class="flex min-w-0 flex-1 flex-col">
					<span class="truncate text-small text-fg-muted" data-phone-board>{board.host.boardName()}{board.picked.count ? ` · ${board.picked.count} picked` : ""}</span>
					<span class={["truncate text-body font-semibold", board.current?.naming !== "named" && "italic text-fg-muted"]}>{board.current?.title || "Untitled"}</span>
				</div>
				<button type="button" class="inline-flex h-11 flex-none items-center gap-1 rounded-control border border-line bg-surface px-3 text-small text-fg" data-phone-chats onclick={() => (chatsOpen = true)}><Icon name="chat" size={14} />{chatCount}</button>
			</div>
		{/if}
		<DocPage {board} docState={page} people={session.everyone} {saved} {phone} picked={{ count: board.picked.count, onclear: () => board.picked.clear() }}>
			{#snippet composer()}{@render composerView()}{/snippet}
		</DocPage>
	</div>

	{#if !phone}
		<div class={["flex min-h-0 flex-none", chats.activeTab?.kind === "file" ? "w-[460px]" : "w-[420px]"]} style="max-width:40vw">
			<DocChats {session} {board} {chats} onask={ask} oninsert={(id) => page.insert(id)} />
		</div>
	{:else if chatsOpen}
		<div class="fixed inset-0 z-50 flex flex-col bg-surface pt-[var(--safe-top)]" data-phone-chats-open>
			<DocChats {session} {board} {chats} onask={ask} oninsert={(id) => page.insert(id)} onclose={() => (chatsOpen = false)} />
		</div>
	{/if}
</div>

{#if phone && drawer}
	<Drawer label="Docs and files" data={{ "data-board-drawer": "" }} onclose={() => (drawer = false)}>
		{@const props = nav()}
		<BoardNav {...props} roomy onback={() => ((drawer = false), props.onback())} ondocopen={(id) => ((drawer = false), props.ondocopen(id))} onfileopen={(id) => ((drawer = false), props.onfileopen(id), (chatsOpen = true))} />
	</Drawer>
{/if}

<input bind:this={picker} type="file" multiple hidden onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	composer.addFiles([...(input.files ?? [])]);
	input.value = "";
}} />

{#snippet composerView()}
	<DocComposer
		text={composer.text}
		ontext={(value) => (composer.text = value)}
		placeholder={composer.placeholder}
		chip={composer.chip}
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
		dictating={composer.dictation.listening}
		ondictate={() => composer.dictate()}
		onfiles={(files) => composer.addFiles(files)}
		{phone}
		disabled={board.readOnly}
	/>
{/snippet}
