<script lang="ts">
	/*
	 * All chats: every room of the workspace, grouped by the place it belongs to, with what each one's agent is doing.
	 * The workspace's own chats come first, in the stone of the frame; one opens in the chat panel. Every other chat
	 * opens on its place's page, where its room is.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import { CHAT_PLACE, Icon, Spinner, Status } from "@yard/shared/ui";
	import { AllChats, type ChatRoomRow } from "#lib/chat/all-chats.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const chats = untrack(() => new AllChats(session));
	let query = $state("");

	$effect(() => {
		untrack(() => {
			session.setView("chats");
			void session.sheets?.loadLibrary();
			void chats.load();
		});
	});

	const groups = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const all = chats.groups(base);
		return q ? all.map((group) => ({ ...group, rows: group.rows.filter((row) => `${row.title} ${row.detail}`.toLowerCase().includes(q)) })).filter((group) => group.rows.length > 0) : all;
	});

	function open(row: ChatRoomRow) {
		if (row.chatId) return session.openWorkspaceChat(row.chatId);
		if (row.href) void goto(row.href);
	}

	const count = (n: number) => (n === 1 ? "1 chat" : `${n} chats`);
</script>

<svelte:head><title>All chats · {workspace.name} · Yard</title></svelte:head>

<div class="work-surface flex h-full min-h-0 flex-col overflow-y-auto bg-bg" data-all-chats>
	<header class="flex flex-none flex-wrap items-start gap-3 border-b border-line px-6 pb-4 pt-5 max-sm:px-4">
		<div class="flex min-w-0 flex-1 flex-col gap-1">
			<h1 class="m-0 text-h2 font-bold">All chats</h1>
			<p class="m-0 max-w-[720px] text-body text-fg-muted">Every chat belongs to one place. The workspace has its own chats; each project, doc, prototype, canvas and goal has its own. A chat only reads its place, plus what you attach to it.</p>
		</div>
		<label class="flex h-9 w-[240px] flex-none items-center gap-2 rounded-control border border-line-strong bg-bg px-3 max-sm:w-full">
			<Icon name="search" size={14} class="flex-none text-fg-muted" />
			<input class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none" placeholder="Search chats" aria-label="Search chats" bind:value={query} data-all-chats-search />
		</label>
	</header>

	{#if !chats.loaded}
		<div class="grid flex-1 place-items-center text-fg-muted"><Spinner size={14} /></div>
	{:else}
		{#if chats.error}<p class="m-0 px-6 pt-4 text-small text-danger-text" role="alert">{chats.error}</p>{/if}
		<div class="grid grid-cols-2 items-start gap-4 p-6 max-lg:grid-cols-1 max-sm:p-4">
			{#each groups as group (group.kind)}
				{@const tag = CHAT_PLACE[group.kind]}
				<section class={["overflow-hidden rounded-panel border bg-surface", group.kind === "workspace" ? "border-line-strong" : "border-line"]} aria-label={group.label} data-chat-group={group.kind}>
					<h2 class={["m-0 flex items-center gap-2 border-b px-4 py-2.5 text-body font-bold", group.kind === "workspace" ? "frame-stone border-line bg-bg text-fg" : "border-line"]}>
						<span
							class={[
								"inline-flex h-[22px] flex-none items-center gap-1 rounded-control px-[7px] text-small font-bold",
								group.kind === "workspace" && "bg-accent text-accent-contrast",
								group.kind === "project" && "bg-info-bg text-info-text",
								group.kind === "prototype" && "bg-accent-subtle text-accent-text",
								group.kind === "goal" && "bg-warn-bg text-warn-text",
								(group.kind === "doc" || group.kind === "canvas") && "border border-line bg-bg-subtle text-fg",
							]}><Icon name={tag.icon} size={13} />{tag.label}</span
						>
						<span class="min-w-0 truncate">{group.label}</span>
						<span class="flex-none text-small font-normal text-fg-muted">· {count(group.rows.length)}</span>
					</h2>
					{#each group.rows as row (row.id)}
						<button type="button" class="flex w-full items-center gap-3 border-0 border-b border-line bg-transparent px-4 py-3 text-left last:border-b-0 hover:bg-surface-hover" data-chat-room-row={row.id} onclick={() => open(row)}>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="truncate text-body font-medium text-fg">{row.title}</span>
								<span class="truncate text-small text-fg-muted">{row.detail}</span>
							</span>
							{#if row.status}<span class="flex flex-none"><Status variant="plain" label={row.status.label} tone={row.status.tone} /></span>{:else if row.when}<span class="flex-none text-small text-fg-muted">{row.when}</span>{/if}
						</button>
					{:else}
						<p class="m-0 px-4 py-3 text-small text-fg-muted">No chats here yet. Start one from the chat panel.</p>
					{/each}
				</section>
			{/each}
		</div>
	{/if}
</div>
