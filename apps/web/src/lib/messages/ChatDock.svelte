<script lang="ts">
	/*
	 * The floating chat button at the bottom right (plan 8) with how many messages are unread, its list, and the chat
	 * boxes docked beside it. The list has the projects open in a pane (a project's chat is a column in its pane:
	 * pressing one focuses that pane, or opens the project as a pane), then people and groups, which open as boxes.
	 * Boxes sit side by side from the right; with no room, or minimised, they are tabs over the button. Any row, box or
	 * tab drags into a pane to keep that chat open there (the box then leaves the dock).
	 */
	import { tick } from "svelte";
	import { page } from "$app/state";
	import { Avatar, Icon, IconButton, setItemDrag } from "@yard/shared/ui";
	import { conversationDragItem, droppedSomewhere, projectDragItem, workspaceBase } from "./chat-drag.ts";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import MessageComposer from "./MessageComposer.svelte";
	import { conversationLabel } from "./messages.svelte.ts";
	import { placeBoxes, type ChatList, type ChatListProject } from "./chat-list.ts";
	import type { ChatBoxes } from "./chat-boxes.svelte.ts";

	interface Props {
		boxes: ChatBoxes;
		list: ChatList;
		/** A project row pressed: focus its pane, or open it as a pane. */
		onproject: (project: ChatListProject) => void;
		/** A box back into a tab of its own (the conversation's page). */
		onopentab: (id: string) => void;
		/** Lifted over the bottom bar of a phone, with a floating button of its own. On a desktop the button is the footer's
		 * "Chats", and the boxes and list sit just above the footer. */
		phone?: boolean;
	}

	let { boxes, list, onproject, onopentab, phone = false }: Props = $props();

	/** The window's width: how many boxes fit. */
	let width = $state(1280); // ui-state: measured window width
	const placed = $derived(placeBoxes(boxes.boxes, width));
	const labelOf = (id: string) => {
		const found = boxes.messages?.byId(id);
		return found ? conversationLabel(found) : "Conversation";
	};
	const unreadOf = (id: string) => boxes.messages?.byId(id)?.unread ?? 0;
	let button = $state<HTMLElement | null>(null); // ui-state: the button's element

	// Drag a chat into a pane to keep it open there: a conversation as its tab, a project as its own.
	const base = $derived(workspaceBase(page.params.org ?? "", page.params.workspace ?? ""));
	const dragConversation = (event: DragEvent, id: string) => setItemDrag(event.dataTransfer, conversationDragItem(base, id, labelOf(id)));
	/** A box dropped on a pane is kept open there: it leaves the dock. */
	const dragEnded = (event: DragEvent, id: string) => droppedSomewhere(event) && boxes.close(id);

	function keys(event: KeyboardEvent) {
		if (event.key === "Escape" && boxes.listOpen) {
			event.preventDefault();
			boxes.listOpen = false;
			void tick().then(() => button?.querySelector("button")?.focus());
		}
	}

	const scrollEnd = (node: HTMLElement, count: number) => {
		node.scrollTop = node.scrollHeight;
		return { update: () => void tick().then(() => (node.scrollTop = node.scrollHeight)) };
	};
</script>

{#snippet row(id: string, label: string, unread: number, icon: "user" | "users")}
	<li>
		<button type="button" class="flex w-full items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 py-1.5 text-left text-(length:--text-md)/(--lh) text-fg hover:bg-(--hover)" draggable="true" title="Open, or drag into a pane to keep it open" ondragstart={(event) => dragConversation(event, id)} onclick={() => boxes.open(id)} data-chat-list-conversation={id}>
			<Icon name={icon} size={14} class="flex-none text-(--text-2)" />
			<span class="min-w-0 flex-1 truncate">{label}</span>
			{#if unread}<span class="flex-none rounded-full bg-accent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-contrast">{unread}</span>{/if}
		</button>
	</li>
{/snippet}

<svelte:window onkeydown={keys} bind:innerWidth={width} />

<div class={["pointer-events-none fixed right-4 z-40 flex items-end gap-2", phone ? "bottom-20" : "bottom-11"]} data-chat-dock>
	<!-- The boxes, newest at the right, next to the button. -->
	{#each [...placed.shown].reverse() as id (id)}
		{@const view = boxes.views[id]}
		{@const label = labelOf(id)}
		<section class="pointer-events-auto flex h-[420px] max-h-[70vh] w-[320px] flex-col overflow-hidden rounded-t-(--r-3) rounded-b-(--r-3) border border-line bg-bg shadow-overlay" aria-label={`Chat with ${label}`} data-chat-box={id}>
			<header class="flex flex-none items-center gap-1 border-b border-line px-2 py-1.5">
				<button type="button" class="flex min-w-0 flex-1 cursor-grab items-center gap-2 border-none bg-transparent p-0 text-left" draggable="true" title="Drag into a pane to keep it open" ondragstart={(event) => dragConversation(event, id)} ondragend={(event) => dragEnded(event, id)} onclick={() => boxes.minimise(id)} aria-label={`Minimise ${label}`} data-chat-box-handle>
					<Icon name="message-square" size={14} class="flex-none text-(--text-2)" />
					<h2 class="m-0 min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{label}</h2>
				</button>
				<IconButton label="Open as a tab" size={26} variant="bare" onclick={() => onopentab(id)}><Icon name="external-link" size={13} /></IconButton>
				<IconButton label="Minimise" size={26} variant="bare" onclick={() => boxes.minimise(id)}><Icon name="minus" size={13} /></IconButton>
				<IconButton label={`Close ${label}`} size={26} variant="bare" onclick={() => boxes.close(id)} data-chat-box-close><Icon name="x" size={13} /></IconButton>
			</header>
			<div class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 py-2" use:scrollEnd={view?.messages.length ?? 0} data-chat-box-messages>
				{#if view?.more}<button type="button" class="self-center border-none bg-transparent text-(length:--text-sm)/(--lh) text-accent-text" onclick={() => view.load(view.messages[0]?.seq)}>Earlier messages</button>{/if}
				<div class="flex-1"></div>
				{#each (view?.messages ?? []).filter((m) => !m.threadRootId || m.alsoInChannel) as m (m.id)}
					<article class="flex gap-2 px-1 py-1">
						<Avatar name={m.author.name} seed={m.author.id} size={22} src={m.author.image ?? undefined} />
						<div class="min-w-0 flex-1">
							<div class="flex items-baseline gap-1.5 text-(length:--text-sm)/(--lh)"><span class="font-medium">{m.agent ? m.agent.label : m.author.name}</span><span class="text-(--text-2)">{relativeTime(m.createdAt)}</span></div>
							{#if m.deletedAt}<p class="m-0 text-(length:--text-md)/(--lh) italic text-(--text-2)">Message deleted</p>{:else}<div class="break-words text-(length:--text-md)/(--lh)"><AgentReply text={m.body} /></div>{/if}
						</div>
					</article>
				{:else}
					{#if view?.loaded}<p class="m-0 px-1 text-(length:--text-md)/(--lh) text-(--text-2)">No messages yet.</p>{/if}
				{/each}
			</div>
			{#if view}
				<footer class="flex-none border-t border-line p-2">
					{#if view.error}<p class="mb-1 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</p>{/if}
					<MessageComposer value={view.draft} placeholder={`Message ${label}`} mentions={null} oninput={(value) => (view.draft = value)} onsend={() => void view.send()} attachments={view.attachments} uploading={view.uploading} onfiles={(files) => void view.attach(files)} ondetach={(path) => view.detach(path)} />
				</footer>
			{/if}
		</section>
	{/each}

	<div class="pointer-events-auto flex flex-col items-end gap-2" bind:this={button}>
		{#if placed.tabs.length}
			<!-- Boxes with no room, or minimised: tabs over the button. -->
			<ul class="m-0 flex list-none flex-col items-end gap-1 p-0" aria-label="Minimised chats">
				{#each placed.tabs as id (id)}
					<li class="flex items-center rounded-full border border-line bg-bg shadow-overlay" data-chat-box-tab={id}>
						<button type="button" class="flex max-w-[200px] items-center gap-1.5 border-none bg-transparent py-1 pl-3 pr-1 text-(length:--text-sm)/(--lh) text-fg" draggable="true" ondragstart={(event) => dragConversation(event, id)} ondragend={(event) => dragEnded(event, id)} onclick={() => boxes.open(id)}>
							<span class="min-w-0 truncate">{labelOf(id)}</span>
							{#if unreadOf(id)}<span class="rounded-full bg-accent px-1.5 text-accent-contrast">{unreadOf(id)}</span>{/if}
						</button>
						<IconButton label={`Close ${labelOf(id)}`} size={24} variant="bare" onclick={() => boxes.close(id)}><Icon name="x" size={11} /></IconButton>
					</li>
				{/each}
			</ul>
		{/if}

		{#if boxes.listOpen}
			<section class="flex max-h-[60vh] w-[300px] flex-col overflow-hidden rounded-(--r-3) border border-line bg-bg shadow-overlay max-sm:w-[calc(100vw-32px)]" aria-label="Chats" data-chat-list>
				<header class="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
					<h2 class="m-0 flex-1 text-(length:--text-md)/(--lh) font-semibold">Chats</h2>
					<IconButton label="Close the list" size={26} variant="bare" onclick={() => (boxes.listOpen = false)}><Icon name="x" size={13} /></IconButton>
				</header>
				<div class="min-h-0 flex-1 overflow-y-auto p-1">
					{#if list.projects.length}
						<h3 class="m-0 px-2 pb-0.5 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Open projects</h3>
						<ul class="m-0 list-none p-0">
							{#each list.projects as project (project.key)}
								<li>
									<button type="button" class="flex w-full items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 py-1.5 text-left text-(length:--text-md)/(--lh) text-fg hover:bg-(--hover)" draggable="true" ondragstart={(event) => setItemDrag(event.dataTransfer, projectDragItem(base, project.slug, project.label))} onclick={() => ((boxes.listOpen = false), onproject(project))} data-chat-list-project={project.slug}>
										<Icon name="folder" size={14} class="flex-none text-(--text-2)" />
										<span class="min-w-0 flex-1 truncate">{project.label}</span>
										{#if project.pane}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{project.pane.label}</span>{/if}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
					{#if list.people.length}
						<h3 class="m-0 px-2 pb-0.5 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">People</h3>
						<ul class="m-0 list-none p-0">{#each list.people as person (person.id)}{@render row(person.id, person.label, person.unread, "user")}{/each}</ul>
					{/if}
					{#if list.groups.length}
						<h3 class="m-0 px-2 pb-0.5 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Groups</h3>
						<ul class="m-0 list-none p-0">{#each list.groups as group (group.id)}{@render row(group.id, group.label, group.unread, "users")}{/each}</ul>
					{/if}
					{#if !list.projects.length && !list.people.length && !list.groups.length}
						<p class="m-0 px-2 py-2 text-(length:--text-md)/(--lh) text-(--text-2)">No chats yet. Open a project, or message someone from People.</p>
					{/if}
				</div>
			</section>
		{/if}

		{#if phone}<button type="button" class="relative flex size-12 items-center justify-center rounded-full border border-line bg-bg text-fg shadow-overlay hover:bg-(--hover)" aria-label={`Chats${list.unread ? `, ${list.unread} unread` : ""}`} aria-expanded={boxes.listOpen} onclick={() => (boxes.listOpen = !boxes.listOpen)} data-chat-button>
			<Icon name="message-square" size={20} />
			{#if list.unread}<span class="absolute -right-1 -top-1 min-w-5 rounded-full bg-accent px-1 text-center text-(length:--text-sm)/(--lh) font-medium text-accent-contrast" data-chat-button-unread>{list.unread}</span>{/if}
		</button>{/if}
	</div>
</div>
