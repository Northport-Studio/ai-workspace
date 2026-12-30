<script lang="ts">
	/*
	 * The workspace chat (round 3 "workspace-chat"): just write. Its agent answers, and makes tickets, projects, mods or
	 * research when the work needs one. One of this person's workspace chats is shown (`?id=`), or a new one that exists
	 * from its first message; History lists the others. The page draws the chat itself (`PageWithChat` with `project inline`, as the mod editor):
	 * the same chat panel, composer and "Who works" picker as everywhere else.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Icon, IconButton, Menu, MenuItem, Spinner } from "@yard/shared/ui";
	import ChatPanel from "#lib/chat/ChatPanel.svelte";
	import type { AgentChoice } from "#lib/chat/chat-model.ts";
	import { WORKSPACE_CHAT_INTRO } from "#lib/chat/chat-room.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import { WorkspaceChats } from "#lib/workspace/workspace-chat.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("chat")));

	const chats = $derived(new WorkspaceChats(workspace.id, () => auth.user?.id ?? null));
	$effect(() => void chats.load());

	const chatId = $derived(page.url.searchParams.get("id"));
	const shown = $derived(chatId ? (chats.entries.find((entry) => entry.id === chatId) ?? null) : null);
	$effect(() => {
		const id = chatId;
		const title = shown?.title ?? "Chat";
		untrack(() => session.openWorkspaceChat(id, title));
	});
	$effect(() => () => session.closeBlockLog());

	const open = (id: string | null) => void goto(id ? `${base}/chat?id=${encodeURIComponent(id)}` : `${base}/chat`);

	/** The first message of a new chat makes it; the page then shows it. */
	async function ask(text: string, choice?: AgentChoice): Promise<boolean> {
		const id = await session.askInWorkspaceChat(text, { choice });
		if (id) open(id);
		return !!id;
	}

	let history = $state<HTMLElement | null>(null); // ui-state: the History menu's anchor
	const room = $derived({ tag: "Workspace chat", name: workspace.name, reads: { what: "the workspace", after: ": its docs, tickets, projects and mods, and what you add." }, intro: WORKSPACE_CHAT_INTRO });
</script>

<svelte:head><title>Chat · {workspace.name} · Yard</title></svelte:head>

{#snippet head()}
	<div class="flex min-h-14 flex-none items-center gap-2 border-b border-line px-4 py-2" data-workspace-chat-head>
		<Icon name="message-square" size={16} class="flex-none text-(--text-2)" />
		<div class="min-w-0 flex-1">
			<h1 class="truncate text-(length:--text-md)/(--lh) font-medium text-fg">{shown?.title ?? (chatId ? "Chat" : "New chat")}</h1>
			<p class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">Just write. It makes tickets, projects, mods or research when it needs to.</p>
		</div>
		<button type="button" class="flex flex-none items-center gap-1 rounded-(--r-2) px-2 py-1 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-haspopup="menu" aria-expanded={!!history} data-workspace-chat-history onclick={(event) => (history = history ? null : event.currentTarget)}>
			History <Icon name="chevron-down" size={12} />
		</button>
		<IconButton label="New chat" disabled={!chatId} onclick={() => open(null)}><Icon name="plus" size={16} /></IconButton>
	</div>
{/snippet}

<PageWithChat {session} project inline single title="Chat" {room} placeholder="Write anything. Plan work, ask a question, add tickets…" {head} {ask} machine={session.work?.machine}>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="workspace-chat" data-workspace-chat={chatId ?? "new"}>
		<ChatPanel {session} pin={session.chatPin} fixed onminimise={() => {}} />
	</div>
</PageWithChat>

{#if history}
	<Menu anchor={history} placement="bottom-end" width={320} label="Your workspace chats" onclose={() => (history = null)}>
		{#each chats.entries as entry (entry.id)}
			<MenuItem checked={entry.id === chatId} hint={entry.detail} onselect={() => ((history = null), open(entry.id))}>
				{#snippet leading()}{#if entry.working}<Spinner size={12} />{:else}<Icon name="message-square" size={14} class="text-(--text-2)" />{/if}{/snippet}
				<span class="min-w-0 flex-1 truncate" data-workspace-chat-entry={entry.id}>{entry.title}</span>
			</MenuItem>
		{:else}
			<span class="px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{chats.loaded ? "No chats yet. What you write here starts one." : "Loading…"}</span>
		{/each}
	</Menu>
{/if}
