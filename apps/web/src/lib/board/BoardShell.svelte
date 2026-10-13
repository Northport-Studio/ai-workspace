<script lang="ts">
	/*
	 * A board on screen: the open doc with the composer floating over it, and the chats (and files opened beside
	 * them) on the right. The side nav is the workspace sidebar's board level (`WorkspaceNavHost`). On a phone the side
	 * nav is a drawer behind ☰, the composer a bottom sheet and the chats full screen.
	 */
	import { Drawer, Icon, IconButton } from "@yard/shared/ui";
	import BoardComposer from "./BoardComposer.svelte";
	import BoardSpecPanel from "#lib/canvas/BoardSpecPanel.svelte";
	import SpecDraftHost from "./SpecDraftHost.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { BoardState } from "./board.svelte.ts";
	import type { DocComposerState } from "./composer.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";
	import DocChats from "./DocChats.svelte";
	import DocPage from "./DocPage.svelte";
	import WorkspaceNavHost from "#lib/workspace/WorkspaceNavHost.svelte";
	import { NavLevel } from "#lib/workspace/nav-level.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		board: BoardState;
		page: DocPageState;
		chats: DocChatsState;
		composer: DocComposerState;
	}

	let { session, board, page, chats, composer }: Props = $props();

	let picker = $state<HTMLInputElement>();
	let drawer = $state(false);
	let chatsOpen = $state(false);
	/** The drawer's own level: the board's docs and files, or "← workspace" for the places. */
	const drawerLevel = new NavLevel();
	// A file opened from the drawer is shown with the chats, full screen.
	$effect(() => {
		if (phone && board.shown) {
			drawer = false;
			chatsOpen = true;
		}
	});
	// Another doc (one opened, or a new one) is shown behind the drawer: the drawer gives way to it.
	let lastDoc: string | null | undefined;
	$effect(() => {
		const id = board.docId;
		if (lastDoc !== undefined && id !== lastDoc) drawer = false;
		lastDoc = id;
	});
	const phone = $derived(viewport.phone);
	const saved = $derived(board.canvas.sync === "synced" ? (session.dirty.length ? "Saved" : "Saved") : board.canvas.sync === "connecting" ? "Opening…" : "Offline");
	const chatCount = $derived(chats.chatsOn(board.docId).length);

	const openSpec = $derived.by(() => {
		const id = board.canvas.specs.openId;
		const block = id ? board.canvas.byId.get(id) : undefined;
		return block?.type === "spec" ? block : null;
	});

	function ask(text: string) {
		composer.mode = "ask";
		composer.text = text;
		void composer.send();
		chatsOpen = phone;
	}
</script>

<div class="relative flex min-h-0 min-w-0 flex-1" data-board-shell={board.docId ?? ""}>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
		{#if phone}
			<header class="frame-stone flex h-14 flex-none items-center gap-1 bg-bg px-1 text-fg" data-board-phone-head data-tap-region>
				<IconButton label="Docs and files" size={44} onclick={() => (drawer = true)}><Icon name="menu" size={18} /></IconButton>
				<div class="flex min-w-0 flex-1 flex-col px-1">
					<span class="truncate text-small text-fg-muted" data-phone-board>{board.host.boardName()}{board.current && board.current.naming !== "named" ? " · naming…" : board.picked.count ? ` · ${board.picked.count} picked` : ""}</span>
					<span class="truncate text-body font-semibold">{board.current?.title || "Untitled"}</span>
				</div>
				<button type="button" class="relative grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg" aria-label={`Chats on this doc: ${chatCount}`} data-phone-chats onclick={() => (chatsOpen = true)}>
					<Icon name="chat" size={18} />
					{#if chatCount}<span class="absolute right-0.5 top-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-small font-semibold leading-5 text-accent-contrast">{chatCount}</span>{/if}
				</button>
				<IconButton label="Docs and files" size={44} onclick={() => (drawer = true)}><Icon name="dots" size={18} /></IconButton>
			</header>
		{/if}
		{#if openSpec}
			<!-- "Edit spec": the spec as a page over the doc, with the spec editor. -->
			<div class="absolute inset-0 z-20 flex flex-col bg-bg" data-spec-page>
				<BoardSpecPanel canvas={board.canvas} block={openSpec} variant="full" />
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
		<WorkspaceNavHost {session} open variant="drawer" base={`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`} place="board" level={drawerLevel} ontoggle={(open) => (drawer = open)} onpeople={() => {}} />
	</Drawer>
{/if}

<input bind:this={picker} type="file" multiple hidden data-composer-files onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	composer.addFiles([...(input.files ?? [])]);
	input.value = "";
}} />

{#snippet composerView()}
	<BoardComposer {composer} onpickfiles={() => picker?.click()} {phone} />
{/snippet}

<SpecDraftHost {session} {board} {composer} files={page.files} />
