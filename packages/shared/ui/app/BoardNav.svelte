<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** The data type a row carries while it is dragged into a doc: the block's id. */
	export const BLOCK_DRAG_TYPE = "application/x-yard-block";

	/** A chat of a doc, listed under the doc's row when it is unfolded. */
	export interface BoardNavChat {
		id: string;
		label: string;
		/** "now", "working 3/7", "yesterday". */
		state?: string;
		working?: boolean;
		current?: boolean;
	}

	export interface BoardNavDoc {
		id: string;
		title: string;
		/** Still "Untitled": shown in italics. */
		untitled?: boolean;
		/** Waiting to name itself: "naming…" on the right. */
		naming?: boolean;
		/** The doc on screen: the lichen row. */
		open?: boolean;
		/** Picked whole for the composer. */
		ticked?: boolean;
		chats?: BoardNavChat[];
		/** Its chats are listed under it. */
		expanded?: boolean;
		/** Put away: listed under "Archived", not with the board's docs. */
		archived?: boolean;
	}

	export interface BoardNavFile {
		id: string;
		title: string;
		icon: IconName;
		/** A small picture instead of the icon. */
		thumb?: string;
		/** At the right: a size, a branch, "round 4", "open". */
		meta?: string;
		open?: boolean;
		ticked?: boolean;
		/** New in Uploads since the person last looked; or filed by the agent a moment ago. */
		fresh?: boolean;
		/** How deep in its group's folders it is (Research › topic › screenshots). */
		depth?: number;
		/** A folder of the group, not a file: its name and how many it holds. */
		folder?: { count: number };
	}

	export interface BoardNavGroup {
		id: string;
		label: string;
		icon: IconName;
		count: number;
		files: BoardNavFile[];
		folded: boolean;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		workspace: string;
		board: string;
		/** "← <workspace>": the workspace's places, in the same sidebar. */
		onback: () => void;
		/** Collapses the sidebar to its rail; absent where it does not collapse (a drawer). */
		oncollapse?: () => void;
		/** The keys that collapse it, for the button's tooltip. */
		collapseKeys?: string;
		onboardmenu?: (anchor: HTMLElement) => void;
		query: string;
		onquery: (value: string) => void;
		docs: BoardNavDoc[];
		/** "+" beside Docs; absent for someone who may not add one. */
		onadddoc?: () => void;
		ondocopen: (id: string) => void;
		ondoctick: (id: string) => void;
		/** "All docs and projects" above the docs: the board's overview; `overview` when it is on screen. */
		onoverview?: () => void;
		overview?: boolean;
		/** A doc row's ⋯ menu. Each is absent for someone who may not do it. */
		ondocrename?: (id: string, title: string) => void;
		ondocarchive?: (id: string, archived: boolean) => void;
		ondocdelete?: (id: string) => void;
		ondocexpand?: (id: string) => void;
		onchatopen?: (docId: string, chatId: string) => void;
		/** Uploads: how many, how many are new, and where its page is. */
		uploads: { count: number; fresh: number; href: string; current?: boolean };
		onuploads?: (event: MouseEvent) => void;
		groups: BoardNavGroup[];
		onfold: (groupId: string) => void;
		onfileopen: (id: string) => void;
		onfiletick: (id: string) => void;
		/** Files dropped or pasted on the foot (or anywhere on the sidebar): they land in Uploads. Absent: read-only. */
		onfiles?: (files: File[]) => void;
		/** Rows can be dragged into a doc. */
		draggable?: boolean;
		/** Roomier rows, for touch. */
		roomy?: boolean;
	}

	let { workspace, board, onback, oncollapse, collapseKeys, onboardmenu, query, onquery, docs, onadddoc, ondocopen, ondoctick, onoverview, overview = false, ondocrename, ondocarchive, ondocdelete, ondocexpand, onchatopen, uploads, onuploads, groups, onfold, onfileopen, onfiletick, onfiles, draggable = false, roomy = false }: Props = $props();

	let over = $state(false);
	/** The button a doc's ⋯ menu hangs from while it is open, and that doc (kept after it closes, for its items to act on). */
	let docMenu = $state.raw<HTMLElement | null>(null);
	let menuDoc = $state.raw<BoardNavDoc | null>(null);
	/** The doc whose title is being typed anew in its row. */
	let renaming = $state<string | null>(null);
	let archivedOpen = $state(false);
	const hasMenu = $derived(!!(ondocrename || ondocarchive || ondocdelete));

	function commitRename(doc: BoardNavDoc, value: string) {
		renaming = null;
		const title = value.trim();
		if (title && title !== doc.title) ondocrename?.(doc.id, title);
	}
	const row = $derived(roomy ? "min-h-11" : "h-8");

	function drop(event: DragEvent) {
		const files = [...(event.dataTransfer?.files ?? [])];
		over = false;
		if (!files.length || !onfiles) return;
		event.preventDefault();
		onfiles(files);
	}
	function dragOver(event: DragEvent) {
		if (!onfiles || ![...(event.dataTransfer?.types ?? [])].includes("Files")) return;
		event.preventDefault();
		over = true;
	}
	function dragRow(event: DragEvent, id: string) {
		if (!event.dataTransfer) return;
		event.dataTransfer.setData(BLOCK_DRAG_TYPE, id);
		event.dataTransfer.setData("text/plain", id);
		event.dataTransfer.effectAllowed = "copy";
	}
	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length || !onfiles) return;
		event.preventDefault();
		onfiles(files);
	}
	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const live = docs.filter((doc) => !doc.archived);
		if (!q) return { docs: live, archived: docs.filter((doc) => doc.archived), groups };
		return {
			docs: live.filter((doc) => doc.title.toLowerCase().includes(q)),
			archived: docs.filter((doc) => doc.archived && doc.title.toLowerCase().includes(q)),
			groups: groups.map((group) => ({ ...group, folded: false, files: group.files.filter((file) => file.title.toLowerCase().includes(q)) })).filter((group) => group.files.length),
		};
	});
</script>

{#snippet tick(on: boolean, label: string, ontoggle: () => void, light = false)}
	<!-- The box is 18px; what a finger can press around it is the row's height. -->
	<button
		type="button"
		role="checkbox"
		aria-checked={on}
		aria-label={`Tick ${label} for the composer`}
		class={["-mx-1 grid flex-none place-items-center self-stretch border-none bg-transparent px-1 py-0", roomy ? "min-w-11" : ""]}
		data-tick={on ? "on" : "off"}
		onclick={(event) => {
			event.stopPropagation();
			ontoggle();
		}}
	>
		<span class={["grid size-[18px] place-items-center rounded-control border", on ? "border-accent bg-accent text-accent-contrast" : light ? "border-accent-contrast bg-transparent" : "border-line-strong bg-bg"]}>
			{#if on}<Icon name="check" size={12} />{/if}
		</span>
	</button>
{/snippet}

{#snippet docTitle(doc: BoardNavDoc)}
	{#if renaming === doc.id}
		<!-- svelte-ignore a11y_autofocus -->
		<input
			class="h-6 min-w-0 flex-1 rounded-control border border-accent bg-bg px-1.5 text-small text-fg outline-none"
			value={doc.untitled ? "" : doc.title}
			placeholder="Untitled"
			aria-label={`Rename ${doc.title}`}
			autofocus
			data-doc-rename={doc.id}
			onblur={(event) => commitRename(doc, (event.currentTarget as HTMLInputElement).value)}
			onkeydown={(event) => {
				if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
				if (event.key === "Escape") renaming = null;
			}}
		/>
	{:else}
		<button type="button" class="flex min-w-0 flex-1 items-center gap-2 self-stretch border-none bg-transparent p-0 text-left text-inherit" aria-current={doc.open ? "page" : undefined} onclick={() => ondocopen(doc.id)}>
			<Icon name={doc.archived ? "archive" : "file-text"} size={14} class="flex-none" />
			<span class={["min-w-0 flex-1 truncate", doc.untitled && "italic", !doc.open && !doc.archived && "text-fg"]}>{doc.title}</span>
		</button>
	{/if}
{/snippet}

{#snippet docDots(doc: BoardNavDoc)}
	{#if hasMenu && renaming !== doc.id}
		<button
			type="button"
			class={["grid flex-none place-items-center self-stretch rounded-control border-none bg-transparent p-0 focus-visible:opacity-100", roomy ? "w-11" : "w-6", (docMenu && menuDoc?.id === doc.id) || roomy ? "opacity-100" : "opacity-0 group-hover:opacity-100", doc.open && !doc.archived ? "text-accent-contrast" : "text-fg-muted hover:text-fg"]}
			aria-label={`More for ${doc.title}`}
			aria-haspopup="menu"
			data-doc-menu={doc.id}
			onclick={(event) => {
				event.stopPropagation();
				menuDoc = doc;
				docMenu = event.currentTarget as HTMLElement;
			}}
		>
			<Icon name="dots" size={14} />
		</button>
	{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex min-h-0 flex-1 flex-col" data-board-nav ondragover={dragOver} ondragleave={() => (over = false)} ondrop={drop} onpaste={paste}>
	<div class="flex flex-none flex-col gap-1 border-b border-line p-2">
		<div class="flex items-center gap-1">
			<button type="button" class={["flex min-w-0 flex-1 items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-small text-fg-muted hover:bg-surface-hover", roomy ? "min-h-11" : "min-h-8"]} data-board-nav-back onclick={onback}>
				<Icon name="arrow-left" size={14} class="flex-none" /><span class="min-w-0 truncate">{workspace}</span>
			</button>
			{#if oncollapse}<span class="flex" data-board-nav-collapse><IconButton label="Collapse the sidebar" shortcut={collapseKeys} onclick={oncollapse}><Icon name="panel-left" size={16} /></IconButton></span>{/if}
		</div>
		<div class="flex items-center gap-2 px-2 pt-1">
			<Icon name="board" size={16} class="flex-none text-fg-muted" />
			<h2 class="m-0 min-w-0 flex-1 truncate text-body font-semibold" data-board-nav-name>{board}</h2>
			{#if onboardmenu}<IconButton label="Board settings" size={28} onclick={(event: MouseEvent) => onboardmenu(event.currentTarget as HTMLElement)}><Icon name="dots" size={16} /></IconButton>{/if}
		</div>
		<label class="mt-1 flex h-8 min-w-0 items-center gap-2 rounded-control border border-line-strong bg-surface px-3">
			<Icon name="search" size={14} class="flex-none text-fg-muted" />
			<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted" placeholder="Find in this board" aria-label="Find in this board" value={query} oninput={(event) => onquery((event.currentTarget as HTMLInputElement).value)} data-board-find />
		</label>
	</div>

	<nav aria-label="Docs and files" class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden p-2" data-board-nav-scroll>
		<h3 class="m-0 flex items-center px-2 pb-1 pt-1 text-small font-semibold text-fg-muted">
			<span class="flex-1">Docs</span>
			{#if onadddoc}<IconButton label="New doc" size={24} onclick={onadddoc}><Icon name="plus" size={14} /></IconButton>{/if}
		</h3>
		<ul class="m-0 flex list-none flex-col gap-px p-0" data-board-docs>
			{#if onoverview}
				<li>
					<button type="button" class={["flex w-full items-center gap-2 rounded-control border-none pl-2.5 pr-2 text-left text-small", row, overview ? "bg-accent font-semibold text-accent-contrast" : "bg-transparent text-fg hover:bg-surface-hover"]} aria-current={overview ? "page" : undefined} data-board-overview onclick={onoverview}>
						<Icon name="grid" size={14} class="flex-none" />
						<span class="min-w-0 flex-1 truncate">All docs and projects</span>
					</button>
				</li>
			{/if}
			{#each filtered.docs as doc (doc.id)}
				<li class="flex flex-col">
					<div class={["group flex items-center gap-2 rounded-control pl-2.5 pr-2 text-small", row, doc.open ? "bg-accent font-semibold text-accent-contrast" : "hover:bg-surface-hover"]} data-board-doc={doc.id} data-open={doc.open ? "" : undefined}>
						{@render tick(!!doc.ticked, doc.title, () => ondoctick(doc.id), doc.open)}
						{@render docTitle(doc)}
						{#if doc.ticked}<span class={["flex-none text-small font-normal", doc.open ? "text-accent-contrast" : "text-fg-muted"]}>whole doc</span>{/if}
						{#if doc.naming}
							<span class={["flex-none text-small font-normal", doc.open ? "text-accent-contrast" : "text-fg-muted"]} data-doc-naming>naming…</span>
						{:else if doc.chats?.length}
							<button type="button" class={["inline-flex flex-none items-center gap-0.5 border-none bg-transparent p-0 text-small font-normal", doc.open ? "text-accent-contrast" : "text-fg-muted"]} title={`${doc.chats.length} ${doc.chats.length === 1 ? "chat" : "chats"} on ${doc.title}`} aria-expanded={!!doc.expanded} data-doc-chats={doc.chats.length} onclick={() => ondocexpand?.(doc.id)}>
								<Icon name="chat" size={12} />{doc.chats.length}
							</button>
						{/if}
						{@render docDots(doc)}
					</div>
					{#if doc.expanded && doc.chats?.length}
						<ul class="m-0 flex list-none flex-col gap-px p-0" data-doc-chat-list={doc.id}>
							{#each doc.chats as chat (chat.id)}
								<li>
									<button type="button" class={["flex w-full items-center gap-2 rounded-control border-none bg-transparent pl-8 pr-2 text-left text-small", row, chat.current ? "bg-surface-hover" : "hover:bg-surface-hover"]} data-doc-chat={chat.id} onclick={() => onchatopen?.(doc.id, chat.id)}>
										<Icon name={chat.working ? "loader" : "chat"} size={12} class={chat.working ? "flex-none animate-spin text-fg-muted" : "flex-none text-fg-muted"} />
										<span class="min-w-0 flex-1 truncate text-fg">{chat.label}</span>
										{#if chat.state}<span class="flex-none text-small text-fg-muted">{chat.state}</span>{/if}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</li>
			{:else}
				<li class="px-2 py-1 text-small text-fg-muted">{query ? "No doc matches." : "No docs yet."}</li>
			{/each}
		</ul>
		{#if filtered.archived.length}
			<button type="button" class={["mt-1 flex items-center gap-1.5 rounded-control border-none bg-transparent pr-2 text-left text-small text-fg-muted hover:bg-surface-hover", row]} style="padding-left:4px" aria-expanded={archivedOpen || !!query.trim()} data-board-archived-toggle onclick={() => (archivedOpen = !archivedOpen)}>
				<Icon name={archivedOpen || query.trim() ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />
				<span class="min-w-0 flex-1 truncate font-medium">Archived</span>
				<span class="flex-none text-small font-normal">{filtered.archived.length}</span>
			</button>
			{#if archivedOpen || query.trim()}
				<ul class="m-0 flex list-none flex-col gap-px p-0" data-board-archived>
					{#each filtered.archived as doc (doc.id)}
						<li class={["group flex items-center gap-2 rounded-control pl-[26px] pr-2 text-small text-fg-muted", row, doc.open ? "bg-surface-hover" : "hover:bg-surface-hover"]} data-board-doc={doc.id} data-archived>
							{@render docTitle(doc)}
							{@render docDots(doc)}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		<h3 class="m-0 flex items-center px-2 pb-1 pt-4 text-small font-semibold text-fg-muted"><span class="flex-1">Files</span><span class="text-small font-normal">by kind</span></h3>
		<a href={uploads.href} class={["flex items-center gap-2 rounded-control pl-2.5 pr-2 text-small no-underline", row, uploads.current ? "bg-accent text-accent-contrast" : "text-fg hover:bg-surface-hover"]} data-board-uploads onclick={onuploads}>
			<Icon name="download" size={14} class="flex-none" />
			<span class="min-w-0 flex-1 truncate font-medium">Uploads</span>
			{#if uploads.fresh}<span class="inline-flex h-5 flex-none items-center rounded-control bg-accent-subtle px-1.5 text-small font-medium text-accent-text" data-uploads-new>{uploads.fresh} new</span>{/if}
			<span class={["flex-none text-small font-normal", uploads.current ? "text-accent-contrast" : "text-fg-muted"]}>{uploads.count}</span>
		</a>
		<span class="mx-2 my-1 block h-px flex-none bg-line"></span>
		<ul class="m-0 flex list-none flex-col gap-px p-0" data-board-files>
			{#each filtered.groups as group (group.id)}
				<li class="flex flex-col" data-file-group={group.id}>
					<button type="button" class={["flex items-center gap-1.5 rounded-control border-none bg-transparent pr-2 text-left text-small hover:bg-surface-hover", row]} style="padding-left:4px" aria-expanded={!group.folded} onclick={() => onfold(group.id)}>
						<Icon name={group.folded ? "chevron-right" : "chevron-down"} size={14} class="flex-none text-fg-muted" />
						<Icon name={group.icon} size={14} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate font-medium text-fg">{group.label}</span>
						<span class="flex-none text-small font-normal text-fg-muted" data-file-group-count>{group.count}</span>
					</button>
					{#if !group.folded}
						<ul class="m-0 flex list-none flex-col gap-px p-0">
							{#each group.files as file (file.id)}
								{#if file.folder}
									<li class={["flex items-center gap-2 rounded-control pr-2 text-small", row]} style="padding-left:{26 + (file.depth ?? 0) * 16}px" data-board-folder={file.id}>
										<Icon name="folder" size={14} class="flex-none text-fg-muted" />
										<span class="min-w-0 flex-1 truncate text-fg">{file.title}</span>
										{#if file.fresh}<span class="flex-none rounded-control bg-accent-subtle px-1.5 text-small font-medium text-accent-text">New</span>{/if}
										<span class="flex-none text-small text-fg-muted">{file.folder.count}</span>
									</li>
								{:else}
								<li
									class={["group flex items-center gap-2 rounded-control pr-2 text-small", row, file.open ? "bg-accent-subtle" : "hover:bg-surface-hover"]}
									style="padding-left:{26 + (file.depth ?? 0) * 16}px"
									draggable={draggable ? "true" : undefined}
									ondragstart={(event) => dragRow(event, file.id)}
									data-board-file={file.id}
									data-open={file.open ? "" : undefined}
								>
									{@render tick(!!file.ticked, file.title, () => onfiletick(file.id))}
									<button type="button" class="flex min-w-0 flex-1 items-center gap-2 self-stretch border-none bg-transparent p-0 text-left" onclick={() => onfileopen(file.id)}>
										{#if file.thumb}
											<img src={file.thumb} alt="" class="size-5 flex-none rounded-control border border-line object-cover object-left-top" />
										{:else}
											<Icon name={file.icon} size={14} class="flex-none text-fg-muted" />
										{/if}
										<span class="min-w-0 flex-1 truncate text-fg">{file.title}</span>
									</button>
									{#if file.fresh}
										<span class="flex-none rounded-control bg-accent-subtle px-1.5 text-small font-medium text-accent-text">New</span>
									{:else if file.open}
										<span class="flex-none text-small text-fg-muted">open</span>
									{:else if file.meta}
										<span class="flex-none text-small text-fg-muted">{file.meta}</span>
									{/if}
								</li>
								{/if}
							{/each}
						</ul>
					{/if}
				</li>
			{/each}
		</ul>
	</nav>

	{#if onfiles}
		<div class="flex-none p-2">
			<div class={["flex min-h-10 items-center justify-center gap-1.5 rounded-control border border-dashed px-2 py-1.5 text-center text-small leading-5", over ? "border-accent bg-accent-subtle text-accent-text" : "border-line text-fg-muted"]} data-board-drop>
				<Icon name="upload" size={14} />Drop or paste: it lands in Uploads
			</div>
		</div>
	{/if}
</div>

{#if docMenu && menuDoc}
	{@const doc = menuDoc}
	<Menu anchor={docMenu} placement="bottom-end" width={200} label={`Doc ${doc.title}`} onclose={() => (docMenu = null)}>
		<MenuItem onselect={() => ((docMenu = null), ondocopen(doc.id))}>Open</MenuItem>
		{#if ondocrename}<MenuItem onselect={() => ((docMenu = null), (renaming = doc.id))}>Rename</MenuItem>{/if}
		{#if !doc.archived}<MenuItem onselect={() => ((docMenu = null), ondoctick(doc.id))}>{doc.ticked ? "Untick the whole doc" : "Tick the whole doc"}</MenuItem>{/if}
		{#if ondocarchive}<MenuItem onselect={() => ((docMenu = null), ondocarchive(doc.id, !doc.archived))}>{doc.archived ? "Restore" : "Archive"}</MenuItem>{/if}
		{#if ondocdelete}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => ((docMenu = null), ondocdelete(doc.id))}>Delete…</MenuItem>
		{/if}
	</Menu>
{/if}
