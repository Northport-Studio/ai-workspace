<script lang="ts">
	import ChatTabStrip from "#lib/chat/ChatTabStrip.svelte";
	/* A doc's chats in the chat panel's head: a tab per chat and per work started from it, "+", and the history of the library's chats by doc. */
	import { Icon, type ChatTab } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/chat/panel-env.ts";
	import type { LibraryState } from "./library.svelte.ts";
	import { NEW_CHAT, tabKey, type DocChatsState } from "./doc-chats.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		library: LibraryState;
		chats: DocChatsState;
		oncollapse?: (collapsed: boolean) => void;
		collapseShortcut?: string;
		/** Where the history opens, under the head. */
		top: number;
	}

	let { session, chats, oncollapse, collapseShortcut, top }: Props = $props();

	const me = $derived(session.user.id);
	const tab = $derived(chats.activeTab);
	const label = (t: Parameters<DocChatsState["label"]>[0]) => chats.label(t);
	const headHeight = $derived(top);
	const tabList = $derived<ChatTab[]>([
		...(chats.active === NEW_CHAT ? [{ id: NEW_CHAT, label: "New chat", owner: session.user.name, ownerId: me, mine: true, icon: "message-square" as const }] : []),
		...chats.tabs.map((t): ChatTab => {
			const l = label(t);
			return { id: tabKey(t), label: l.text, owner: session.user.name, ownerId: me, mine: true, closable: true, icon: l.icon, spin: l.spin, badge: l.badge, fresh: l.dot };
		}),
	]);
	function selectTab(id: string) {
		const found = chats.tabs.find((t) => tabKey(t) === id);
		if (found) chats.show(found);
	}
</script>

	<div class="flex flex-none items-center" data-doc-chat-tabs>
		<div class="min-w-0 flex-1">
			<ChatTabStrip tabs={tabList} selected={chats.active} onselect={selectTab} onclose={(id) => (id === NEW_CHAT ? undefined : chats.close(id))} onnew={() => chats.newChat()} newAt="end" onhistory={() => (chats.historyOpen = !chats.historyOpen)} historyOpen={chats.historyOpen} historyLabel="All chats by doc" oncollapse={oncollapse ? () => oncollapse(true) : undefined} {collapseShortcut} tall refOf={(id) => {
				const t = chats.tabs.find((other) => tabKey(other) === id);
				return t?.kind === "chat" ? { kind: "chat", id: t.id, label: label(t).text } : t?.kind === "project" ? { kind: "project", id: t.id, label: label(t).text } : null;
			}} />
		</div>
	</div>


	{#if chats.historyOpen}
		<div class="absolute right-2 z-20 flex w-[min(360px,calc(100%-16px))] flex-col overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel) shadow-overlay" style="top:{headHeight + 8}px;max-height:calc(100% - {headHeight + 16}px)" data-chat-history>
			<label class="m-2 flex h-9 flex-none items-center gap-2 rounded-(--r-2) border border-line-strong bg-bg px-3">
				<Icon name="search" size={14} class="text-(--text-2)" />
				<input class="min-w-0 flex-1 border-none bg-transparent text-(length:--text-md)/(--lh) text-fg outline-none" placeholder="Find a chat" aria-label="Find a chat" value={chats.historyQuery} oninput={(event) => (chats.historyQuery = (event.currentTarget as HTMLInputElement).value)} onkeydown={(event) => event.key === "Escape" && (chats.historyOpen = false)} />
			</label>
			<div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
				{#each chats.history as group, g (`${group.docId ?? "none"}:${g}`)}
					<h3 class="m-0 flex items-center gap-1.5 px-2 pb-1 pt-3 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)" data-history-doc={group.docId ?? "none"}>
						<Icon name={group.docId ? "file-text" : "chat"} size={12} />On {group.title}{group.current ? " · open now" : ""}
					</h3>
					{#each group.entries as entry, e (`${entry.chat.id}:${e}`)}
						<button type="button" class={["flex w-full items-center gap-2.5 rounded-(--r-2) border-none px-2 py-1.5 text-left", entry.chat.id === tab?.id ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)"]} data-history-chat={entry.chat.id} onclick={() => chats.show({ kind: "chat", id: entry.chat.id })}>
							<Icon name={entry.working ? "loader" : "chat"} size={14} class={entry.working ? "flex-none animate-spin text-(--text-2)" : "flex-none text-(--text-2)"} />
							<span class="flex min-w-0 flex-1 flex-col"><span class="truncate text-(length:--text-sm)/(--lh) font-medium text-fg">{entry.label}</span><span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{entry.detail}</span></span>
							{#if entry.fresh}<span class="size-1.5 flex-none rounded-full bg-accent-text"></span>{/if}
							{#if entry.open}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">in a tab</span>{/if}
						</button>
					{/each}
				{:else}
					<p class="m-0 px-2 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{chats.historyQuery ? "No chat matches." : "No chats on this library yet."}</p>
				{/each}
			</div>
			<p class="m-0 flex flex-none items-start gap-1.5 border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Icon name="info" size={12} class="mt-0.5 flex-none" />A chat belongs to the doc it was started on, and opens with it.</p>
		</div>
	{/if}

