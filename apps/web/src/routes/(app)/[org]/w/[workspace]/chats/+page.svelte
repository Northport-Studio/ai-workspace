<script lang="ts">
	/*
	 * All chats: every chat of the workspace, grouped by the place it belongs to (the workspace's own, projects, docs,
	 * prototypes, canvases, goals), each with what it is doing. A row opens the chat in its place.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { CHAT_SCOPE_ICONS, CHAT_SCOPE_TAGS, Icon, Spinner, Status } from "@yard/shared/ui";
	import { AllChats, CHAT_GROUPS, chatRows, type ChatRow } from "#lib/chat/all-chats.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { goalHref } from "#lib/workspace/nav-items.svelte.ts";
	import { tabHref } from "#lib/workspace/places.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const all = untrack(() => new AllChats(session.workspace!.id));
	$effect(() => all.follow());
	$effect(() => untrack(() => session.setView("chats")));

	let query = $state("");
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	const docTitle = (id: string) => session.library?.library.docs.find((doc) => doc.id === id)?.title || null;
	const rows = $derived(chatRows(all.chats, docTitle, query, now));
	const groups = $derived(CHAT_GROUPS.filter((group) => group.id === "workspace" || rows[group.id].length > 0));

	/** Opens the chat in its place: the room is selected there, then the place is shown. */
	function open(row: ChatRow) {
		const { chat } = row;
		const place = chat.place;
		if (place.kind === "project" && place.id) {
			session.chats.tabs(place.id).select(chat.id);
			return void goto(`${base}/c/${place.slug}`);
		}
		if (place.kind === "canvas" && place.id) {
			session.chats.tabs(null, place.id).select(chat.id);
			return void goto(tabHref(base, place.id));
		}
		if (place.kind === "investigation" && place.id) return void goto(tabHref(base, place.id));
		if (place.kind === "goal" && place.id) return void goto(goalHref(base, place.id));
		if (place.kind === "prototype" && place.id) return void goto(`${base}/prototypes/${encodeURIComponent(place.id)}`);
		session.chats.tabs(null).select(chat.id);
		if (place.kind === "doc" && place.id) {
			session.docChatSide = "place";
			return void goto(`${base}?doc=${encodeURIComponent(place.id)}`);
		}
		session.openWorkspaceChat();
		void goto(`${base}/home`);
	}
</script>

<svelte:head><title>All chats · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="chats">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<header class="flex flex-wrap items-start gap-x-6 gap-y-3">
				<div class="flex min-w-0 flex-1 basis-[320px] flex-col gap-2">
					<h1 class="m-0 text-h1 font-bold">All chats</h1>
					<p class="m-0 max-w-[70ch] text-body text-fg-muted">Every chat belongs to one place. The workspace has its own chats; each project, doc, prototype, canvas and goal has its own. A chat only reads its place, plus what you attach to it.</p>
				</div>
				<label class="flex h-10 w-full max-w-[260px] flex-none items-center gap-2 rounded-control border border-line-strong bg-bg px-3 max-sm:max-w-none">
					<Icon name="search" size={16} class="flex-none text-fg-muted" />
					<input class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted" placeholder="Search chats" aria-label="Search chats" bind:value={query} data-chats-search />
				</label>
			</header>

			{#if !all.loaded}
				<div class="grid place-items-center py-16 text-fg-muted"><Spinner size={16} /></div>
			{:else if all.error}
				<p class="m-0 text-body text-danger-text" role="alert">{all.error}</p>
			{:else}
				<div class="grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1" data-chat-groups>
					{#each groups as group (group.id)}
						{@const list = rows[group.id]}
						<section class={["flex min-w-0 flex-col overflow-hidden rounded-panel border bg-surface", group.id === "workspace" ? "border-line-strong" : "border-line"]} aria-label={group.label} data-chat-group={group.id}>
							<header class={["flex items-center gap-2 border-b border-line px-4 py-2.5", group.id === "workspace" && "frame-stone bg-surface"]}>
								<span class={["inline-flex h-[22px] flex-none items-center gap-1 rounded-control px-1.5 text-small font-bold", CHAT_SCOPE_TAGS[group.kind]]}><Icon name={CHAT_SCOPE_ICONS[group.kind]} size={13} />{group.kind === "workspace" ? "Workspace" : group.label.replace(/s$/, "")}</span>
								<h2 class="m-0 min-w-0 truncate text-body font-bold">{group.id === "workspace" ? workspace.name : group.label}</h2>
								<span class="flex-none text-small text-fg-muted">· {list.length === 1 ? "1 chat" : `${list.length} chats`}</span>
							</header>
							{#each list as row (row.chat.id)}
								<button type="button" class="flex w-full min-w-0 cursor-pointer items-center gap-3 border-0 border-b border-solid border-line bg-transparent px-4 py-3 text-left last:border-b-0 hover:bg-surface-hover" data-chat-row={row.chat.id} onclick={() => open(row)}>
									<span class="flex min-w-0 flex-1 flex-col gap-0.5">
										<span class="truncate text-body font-medium text-fg">{row.title}</span>
										<span class="truncate text-small text-fg-muted">{row.line}</span>
									</span>
									{#if row.state.tone}
										<span class="flex flex-none items-center gap-1" data-chat-state={row.state.label}><Status variant="plain" label={row.state.label} tone={row.state.tone} /></span>
									{:else}
										<span class="flex-none text-small text-fg-muted" data-chat-state="idle">{row.state.label}</span>
									{/if}
								</button>
							{:else}
								<p class="m-0 px-4 py-3 text-small text-fg-muted">{query ? "No chat here matches." : "No chats yet. Open the workspace chat to start one."}</p>
							{/each}
						</section>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>
