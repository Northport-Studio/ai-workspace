<script lang="ts">
	/*
	 * The Files page: every resource of the workspace in one table. A search and chips by kind over it; a row opens on
	 * a press, is picked with its box (or ⌘/Ctrl- or Shift-click, X, Space), dragged into a chat, a composer or a
	 * project by its grip, and has the sidebar's ⋯ menu. What is picked is acted on from the bar at the bottom.
	 */
	import { goto } from "$app/navigation";
	import { BulkMenu, Button, ConfirmDialog, cx, type FileTreeNode, FileTree, type ListItem, Icon, ListRow, ListTable, Menu, MenuDivider, MenuItem, NavItemMenu, Select, SelectionBar, TextField } from "@yard/shared/ui";
	import { modKindLabel } from "#lib/everything/everything-rows.svelte.ts";
	import { modActionLabel } from "#lib/everything/selection.ts";
	import { FILE_KINDS } from "./filters.ts";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { actsOnSelection } from "#lib/workspace/selection-menu.ts";
	import TagMenu from "#lib/everything/TagMenu.svelte";
	import { FIRST_ROWS, KIND_WORD, type FileRow, type FilesList } from "./files-list.svelte.ts";
	import { untrack } from "svelte";
	import type { SearchResult } from "@yard/shared/contract";
	import { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
	import EntityLinkedPanel from "#lib/links/EntityLinkedPanel.svelte";
	import { MessageFilesList, conversationLabel, messageFileName } from "#lib/messages/messages.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { EntitySearch, FILES_KINDS } from "#lib/search/search.svelte.ts";
	import SearchList from "#lib/search/SearchList.svelte";
	import { filePathOf, referenceOf, resultActions, type ResultActionId } from "#lib/search/result-actions.ts";
	import { copyText } from "#lib/format/nav.ts";

	interface Props {
		list: FilesList;
		/** "Browse folders": the workspace's own files as a tree, with the editor. */
		browseHref: string;
		/** An upload arrived: the page may open it. */
		onuploaded?: (path: string) => void;
		/** Inside Search's "Files" filter: Search's own title and field stand in for the page's. */
		embedded?: boolean;
		/** The page's title: "Everything" when the list has more than files. */
		title?: string;
		/** ⌘/Ctrl-click on a row: it opens beside, in a pane of its own (a new tab until panes, plan 9). */
		onopenbeside?: (row: FileRow) => void;
	}

	let { list, browseHref, onuploaded, embedded = false, title = "Files", onopenbeside }: Props = $props();
	const everything = $derived(!!list.entities);
	const kindWord = (row: FileRow) => (row.entityKind ? modKindLabel(row.entityKind).replace(/s$/, "") : KIND_WORD[row.kind]);

	// Files as a tree when the Files filter is on: a folder per kind, each file under it.
	let closedGroups = $state<Set<string>>(new Set()); // ui-state: the groups folded shut
	const GROUP_WORD: Record<string, string> = { upload: "Uploads", sheet: "Sheets", prototype: "Prototypes", repo: "Repositories", research: "Research" };
	const treeNodes = $derived.by<FileTreeNode[]>(() => {
		if (list.filter !== "files") return [];
		const nodes: FileTreeNode[] = [];
		for (const kind of FILE_KINDS) {
			const rows = list.found.filter((row) => row.kind === kind);
			if (!rows.length) continue;
			const open = !closedGroups.has(kind);
			nodes.push({ path: `group:${kind}`, name: GROUP_WORD[kind] ?? kind, depth: 0, dir: true, open, meta: String(rows.length) });
			if (open) for (const row of rows) nodes.push({ path: row.key, name: row.title, depth: 1, dir: false, icon: row.icon });
		}
		return nodes;
	});
	function toggleGroup(path: string) {
		const kind = path.slice("group:".length);
		const next = new Set(closedGroups);
		if (next.has(kind)) next.delete(kind);
		else next.add(kind);
		closedGroups = next;
	}
	const anyFilter = $derived(list.status !== "any" || list.person !== "any" || list.date !== "any" || list.project !== "any");
	let newFolder = $state(""); // ui-state: the new folder's name, being typed

	// "Edited by" shows only when a listed file knows who: a column with nothing in it says nothing.
	const withBy = $derived(list.found.some((row) => !!row.by));
	const COLUMNS = $derived(withBy ? "minmax(0,1fr) 140px 150px 112px" : "minmax(0,1fr) 140px 112px");
	const SHORTCUTS = "Select with X, a range with Shift, all with ⌘A";
	let picker = $state<HTMLInputElement>(); // ui-state: the hidden file input's element
	let newAt = $state<HTMLElement | null>(null); // ui-state: the new folder field is open, hanging from this element
	const menuRow = $derived(list.menu ? list.found.find((row) => row.key === list.menu!.key) : undefined);
	const selected = $derived(list.selection.set);
	const byKey = $derived(new Map(list.found.map((row) => [row.key, row])));

	// What is typed is also looked for inside the files (Search with the "Files" kinds): the same rows as Search.
	const content = new EntitySearch(() => list.workspaceId);
	$effect(() => {
		const q = list.query;
		// Everything looks inside every kind the server searches; the bare Files list inside docs and files.
		untrack(() => content.set(q, everything ? [] : ["doc", ...FILES_KINDS]));
	});
	$effect(() => () => content.stop());
	// Files sent in my conversations: under Messages, by name like the rest.
	const messageFiles = new MessageFilesList(() => list.workspaceId);
	$effect(() => void messageFiles.load());
	const fromMessages = $derived.by(() => {
		if (list.filter !== "all" && list.filter !== "upload" && list.filter !== "message") return [];
		const needle = list.query.trim().toLowerCase();
		return messageFiles.files.filter((file) => !needle || messageFileName(file.path).toLowerCase().includes(needle));
	});

	let linked = $state.raw<Pick<SearchResult, "ref" | "title"> | null>(null); // ui-state: the result whose linked panel is open
	function openLinked(result: SearchResult) {
		linked = linked?.ref === result.ref ? null : result;
	}
	/** An upload as search keys it, for its Linked panel. */
	const fileResult = (path: string, title: string) => ({ ref: `file:${path}`, title });
	const titleOf = (key: string) => content.results.find((other) => other.ref === key)?.title;
	/** The open Linked panel's links and threads, read while it is open. */
	const linkedRef = $derived(linked?.ref ?? null);
	const entity = $derived.by(() => {
		const ws = list.workspaceId;
		const ref = linkedRef;
		return ws && ref ? untrack(() => new EntityLinked(ws, ref, { label: () => linked?.title ?? "", titles: titleOf, toast: list.toast })) : null;
	});
	$effect(() => entity?.start());
	/** A row action of `resultActions`, the same as Search's, on a found row or an upload row. */
	async function act(id: ResultActionId, result: Pick<SearchResult, "ref" | "title">, href?: string) {
		const path = filePathOf(result);
		if (id === "open") void goto(href ?? `${list.base}/everything?path=${encodeURIComponent(path ?? "")}`);
		else if (id === "linked") linked = result;
		else if (id === "download" && path) list.downloadPath(path);
		else if (id === "copy-link") list.notify((await copyText(referenceOf(result))) ? "Link copied" : "Could not copy the link");
	}

	function rowClick(row: FileRow, event: MouseEvent) {
		if ((event.metaKey || event.ctrlKey) && onopenbeside && !event.shiftKey && !list.picked.length) {
			event.preventDefault();
			onopenbeside(row);
		} else if (event.metaKey || event.ctrlKey || event.shiftKey) {
			event.preventDefault();
			list.pick(row, event.shiftKey);
		}
	}

	async function upload(files: FileList | null) {
		const path = await list.upload(files);
		if (picker) picker.value = "";
		if (path) onuploaded?.(path);
	}

	function keys(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === "a" && (event.target as Element | null)?.closest?.("[data-list-table]")) {
			event.preventDefault();
			list.selectAll();
		} else if (event.key === "Escape" && list.picked.length && !list.menu && !list.picking && !newAt) list.selection.clear();
	}
</script>

<svelte:window onkeydown={keys} />

{#snippet cells(item: ListItem)}
	{@const row = byKey.get(item.id)!}
	<span class="truncate text-(--text-2)" data-file-kind>{kindWord(row)}{#if row.status}<span class="text-fg-subtle"> · {row.status}</span>{/if}</span>
	{#if withBy}<span class="truncate text-(--text-2)">{row.by ?? ""}</span>{/if}
{/snippet}

{#snippet renameField(item: ListItem)}
	{@const row = byKey.get(item.id)!}
	<!-- svelte-ignore a11y_autofocus -->
	<input class="h-8 min-w-0 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-2 text-(length:--text-md) text-fg" aria-label={`New name for ${row.title}`} value={row.title} autofocus onclick={(event) => event.stopPropagation()} onkeydown={(event) => (event.stopPropagation(), event.key === "Enter" ? list.rename(row, event.currentTarget.value) : event.key === "Escape" && (list.renaming = null))} onblur={(event) => list.rename(row, event.currentTarget.value)} />
{/snippet}

<div class="flex flex-col gap-4" data-files-list={embedded ? "search" : ""}>
	<div class={cx("flex flex-wrap items-center gap-2", embedded && "hidden")}>
		<h1 class="m-0 min-w-0 flex-1 text-h1 font-bold max-sm:text-h2" data-view-bar>{title}</h1>
		{#if list.canEdit}
			<Button variant="secondary" loading={list.uploading} onclick={() => picker?.click()} data-files-upload-button>{#if !list.uploading}<Icon name="upload" size={16} class="flex-none" />{/if}Upload</Button>
			<input bind:this={picker} type="file" multiple hidden aria-hidden="true" tabindex="-1" onchange={(event) => void upload(event.currentTarget.files)} data-files-upload />
			{#if list.makes.length}
				<Button variant="primary" haspopup="menu" expanded={!!newAt} onclick={(event) => (newAt = newAt ? null : (event.currentTarget as HTMLElement))} data-files-new><Icon name="plus" size={16} class="flex-none" />New file</Button>
			{/if}
		{/if}
	</div>

	<div class="flex flex-wrap items-center gap-2">
		<TextField type="search" size="sm" class={cx("w-[240px] max-sm:w-auto max-sm:flex-1", embedded && "hidden")} ariaLabel={everything ? "Find anything" : "Find a file"} placeholder={everything ? "Find anything" : "Find a file"} value={list.query} oninput={(value) => ((list.query = value), (list.showAll = false))} data={{ "data-files-find": "" }} />
		<Button variant="secondary" size="sm" class="sm:hidden" onclick={() => list.selectAll()}>{list.allState === true ? "Select none" : "Select all"}</Button>
		<!-- On a phone the chips scroll in their own row, cut hard at its edge (no fade: the contract forbids them). -->
		<div class="flex flex-wrap items-center gap-2 max-sm:basis-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:thin]" role="group" aria-label="Kind">
			{#each list.filters as chip (chip.id)}
				<Button variant="secondary" size="sm" class={cx("flex-none", list.filter !== chip.id && "border-(--text-3) text-(--text-2)")} pressed={list.filter === chip.id} onclick={() => ((list.filter = chip.id), (list.showAll = false))} data-files-filter={chip.id}>{chip.label} <span class="font-normal">{chip.id === "message" ? messageFiles.files.length : (list.counts[chip.id] ?? 0)}</span></Button>
			{/each}
		</div>
		{#if everything}
			<!-- Everything's other filters and its order: each a small select, "Any" when it does not narrow. -->
			<div class="flex flex-wrap items-center gap-2 max-sm:basis-full" role="group" aria-label="Filters" data-everything-filters>
				<Select size="sm" label="Status" hideLabel value={list.status} options={[{ value: "any", label: "Any status" }, ...list.facets.statuses.map((s) => ({ value: s, label: s }))]} onchange={(value) => (list.status = value)} />
				<Select size="sm" label="Person" hideLabel value={list.person} options={[{ value: "any", label: "Anyone" }, ...list.facets.people.map((p) => ({ value: p, label: p }))]} onchange={(value) => (list.person = value)} />
				<Select size="sm" label="Date" hideLabel value={list.date} options={[{ value: "any", label: "Any time" }, { value: "today", label: "Today" }, { value: "week", label: "This week" }, { value: "month", label: "This month" }]} onchange={(value) => (list.date = value as typeof list.date)} />
				<Select size="sm" label="Project" hideLabel value={list.project} options={[{ value: "any", label: "Any project" }, ...list.facets.projects.map((p) => ({ value: p.id, label: p.title }))]} onchange={(value) => (list.project = value)} />
				<Select size="sm" label="Sort" hideLabel value={list.order} options={[{ value: "recent", label: "Recent first" }, { value: "name", label: "By name" }, { value: "status", label: "By status" }]} onchange={(value) => (list.order = value as typeof list.order)} />
				{#if anyFilter}<Button variant="ghost" size="sm" onclick={() => ((list.status = "any"), (list.person = "any"), (list.date = "any"), (list.project = "any"))} data-everything-clear-filters>Clear filters</Button>{/if}
			</div>
		{/if}
		<a href={browseHref} class="ml-auto inline-flex h-8 items-center gap-2 rounded-(--r-2) px-2 text-(length:--text-sm) font-medium text-(--text-2) no-underline hover:bg-surface-hover hover:text-fg max-sm:order-last max-sm:ml-0 max-sm:h-11" data-files-browse><Icon name="folder" size={16} />Browse folders</a>
	</div>

	{#if list.folder && list.entities}
		{@const folder = list.entities.folders.find((f) => f.id === list.folder)}
		<div class="flex items-center gap-2 text-(length:--text-md)" data-everything-folder={list.folder}>
			<Icon name="folder" size={16} class="flex-none text-(--text-2)" />
			<b class="min-w-0 truncate font-semibold text-fg">{folder?.title ?? "Folder"}</b>
			<span class="text-(length:--text-sm) text-(--text-2)">Links to things kept where they are</span>
			<Button variant="ghost" size="sm" class="ml-auto" onclick={() => (list.folder = null)}>All of Everything</Button>
		</div>
	{/if}
	{#if everything && list.filter === "files" && treeNodes.length}
		<div class="rounded-(--r-3) border border-line bg-(--panel) p-2" data-everything-tree>
			<FileTree
				icons
				label="Files"
				nodes={treeNodes}
				selection={selected}
				onselect={(path) => {
					const row = byKey.get(path);
					if (row) void goto(row.href);
				}}
				ontoggle={toggleGroup}
				onpick={(node, mods) => {
					const row = byKey.get(node.path);
					if (row && (mods.toggle || mods.range)) list.pick(row, mods.range);
				}}
			/>
		</div>
	{:else if list.filter === "message"}
		{#if !fromMessages.length}<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-6 py-8 text-(length:--text-md) text-(--text-2)" data-files-empty="messages">{list.query.trim() ? `No file sent in your conversations matches "${list.query.trim()}"` : "No files were sent in your conversations yet."}</p>{/if}
	{:else if list.found.length}
		<ListTable label="Files" columns={COLUMNS} heads={[{ label: "Name" }, { label: "Kind" }, ...(withBy ? [{ label: "Edited by" }] : []), { label: "Edited", end: true, sort: list.sort }]} checked={list.allState} onselectall={() => list.selectAll()} onsort={() => (list.sort = list.sort === "desc" ? "asc" : "desc")}>
			{#each list.shown as row, at (row.key)}
				<ListRow
					item={{ id: row.key, title: row.title, icon: row.icon }}
					columns={COLUMNS}
					href={row.href}
					tabbable={at === 0}
					selected={selected.has(row.key)}
					oncheck={(event) => list.pick(row, event.shiftKey)}
					onselect={(event) => rowClick(row, event)}
					onopen={() => void goto(row.href)}
					ondragstart={(event) => list.drag(row, event)}
					ondragover={(event) => list.dropOver(row, event)}
					ondragleave={() => list.dropping === row.key && (list.dropping = null)}
					ondrop={(event) => list.dropOn(row, event)}
					dropping={list.dropping === row.key}
					{cells}
					name={list.renaming === row.key ? renameField : undefined}
					end={list.edited(row)}
					onmenu={(anchor, point) => (list.menu = { key: row.key, anchor, point })}
					menuOpen={list.menu?.key === row.key}
					data={{ "data-file-list-row": row.key, "data-kind": row.kind, "data-nav-doc": row.nav?.id, "data-nav-kind": row.nav ? (row.nav.kind ?? "doc") : undefined }}
				/>
			{/each}
			{#snippet foot()}
				<span>{list.shown.length} of {list.found.length} {list.found.length === 1 ? "file" : "files"}</span>
				{#if list.found.length > FIRST_ROWS}<Button variant="ghost" size="xs" onclick={() => (list.showAll = !list.showAll)}>{list.showAll ? "Show fewer" : `Show all ${list.found.length}`}</Button>{/if}
			{/snippet}
		</ListTable>
	{:else if list.rows.length}
		<!-- A search or a kind with nothing in it: it says so, and offers the way back to every file. -->
		<div class="flex flex-col items-start gap-2 rounded-(--r-3) border border-line bg-(--panel) px-6 py-6" data-files-empty="search">
			<b class="text-(length:--text-md) font-semibold text-fg">{list.query.trim() ? `No files match "${list.query.trim()}"` : "No files of this kind"}</b>
			<span class="text-(length:--text-sm) text-(--text-2)">{list.query.trim() ? "Try fewer words, or look in all kinds." : "Look in all kinds."}</span>
			<Button variant="secondary" size="sm" onclick={() => (list.query.trim() ? (list.query = "") : (list.filter = "all"))} data-files-clear-search>{list.query.trim() ? "Clear the search" : "Show all kinds"}</Button>
		</div>
	{:else}
		<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-6 py-8 text-(length:--text-md) text-(--text-2)" data-files-empty>No files yet. Upload one, or make a doc, a sheet or a prototype.</p>
	{/if}
	{#if fromMessages.length}
		<section class="flex flex-col gap-2" data-files-messages>
			<h2 class="m-0 text-(length:--text-md) font-semibold text-fg">Messages</h2>
			<ul class="m-0 flex list-none flex-col rounded-(--r-3) border border-line bg-(--panel) p-0">
				{#each fromMessages as file (file.messageId + file.path)}
					<li>
						<a class="flex items-center gap-3 px-4 py-2 text-(length:--text-md) text-fg no-underline hover:bg-surface-hover" href={`${list.base}/inbox?c=${file.conversation.id}`} data-message-file={file.path}>
							<Icon name={/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(file.path) ? "image" : "file"} size={16} class="flex-none text-(--text-2)" />
							<span class="min-w-0 flex-1 truncate">{messageFileName(file.path)}</span>
							<span class="truncate text-(length:--text-sm) text-(--text-2)">{conversationLabel(file.conversation)} · {file.by.name.split(" ")[0]} · {relativeTime(file.at)}</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
	{#if list.query.trim()}
		<section class="flex flex-col gap-2" data-files-content>
			<h2 class="m-0 text-(length:--text-md) font-semibold text-fg">Found inside files</h2>
			<SearchList results={content.results} base={list.base} linked={linked?.ref ?? null} onlinked={openLinked} onaction={(id, result) => void act(id, result)} onopen={(href) => void goto(href)} searching={content.searching} more={!!content.cursor} onmore={() => void content.run(true)} empty={`No file says “${list.query.trim()}”.`} />
		</section>
	{/if}
	{#if linked && list.workspaceId}
		<section class="flex flex-col gap-2" data-files-linked-panel>
			<div class="flex items-center gap-2">
				<h2 class="m-0 min-w-0 flex-1 truncate text-(length:--text-md) font-semibold text-fg">Linked · {linked.title}</h2>
				<Button variant="ghost" size="sm" onclick={() => (linked = null)}>Close</Button>
			</div>
			<div class="rounded-(--r-3) border border-line bg-(--panel)">
				{#if entity}
					<EntityLinkedPanel state={entity} title={linked.title || "Untitled"} canEdit={list.canEdit} me={list.me} />
				{/if}
			</div>
		</section>
	{/if}
</div>

{#if list.picked.length}
	<SelectionBar variant="dock" label={`${list.picked.length} files selected`} count={list.picked.length} actions={list.actions} running={list.running} shortcuts={SHORTCUTS} onaction={(id, anchor) => list.ask(id, anchor)} onclear={() => list.selection.clear()} data={{ "data-files-selection": "" }} />
{/if}

{#if newAt}
	<Menu anchor={newAt} placement="bottom-end" width={220} label="New file" onclose={() => (newAt = null)}>
		{#each list.makes as make (make.id)}
			<MenuItem onselect={() => ((newAt = null), make.onselect())}>
				{#snippet leading()}<Icon name={make.icon} size={16} class="flex-none text-(--text-2)" />{/snippet}
				<span data-new-resource={make.id}>{make.label}</span>
			</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem onselect={() => ((newAt = null), void openConnectRepos())}>
			{#snippet leading()}<Icon name="book-marked" size={16} class="flex-none text-(--text-2)" />{/snippet}
			<span data-new-resource="repo">Connect a repository…</span>
		</MenuItem>
		<MenuItem onselect={() => ((newAt = null), void openSettings("repositories"))}>
			{#snippet leading()}<Icon name="settings" size={16} class="flex-none text-(--text-2)" />{/snippet}
			Manage repositories
		</MenuItem>
	</Menu>
{/if}

{#if list.picking?.id === "folder" && list.entities}
	<Menu anchor={list.picking.anchor} placement="top-start" width={280} label="Add to a folder" onclose={() => (list.picking = null)}>
		{#each list.entities.folders as folder (folder.id)}
			<MenuItem onselect={() => void list.toFolder({ id: folder.id })}>
				{#snippet leading()}<Icon name="folder" size={16} class="flex-none text-(--text-2)" />{/snippet}
				<span class="truncate" data-everything-folder-target={folder.id}>{folder.title}</span>
			</MenuItem>
		{/each}
		{#if list.entities.folders.length}<MenuDivider />{/if}
		<form class="flex items-center gap-2 px-2 py-1" onsubmit={(event) => (event.preventDefault(), newFolder.trim() && void list.toFolder({ title: newFolder }), (newFolder = ""))}>
			<input class="h-8 min-w-0 flex-1 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm) text-fg" aria-label="New folder's name" placeholder="New folder…" bind:value={newFolder} onkeydown={(event) => event.stopPropagation()} data-everything-new-folder />
			<Button type="submit" variant="secondary" size="sm" disabled={!newFolder.trim()}>Add</Button>
		</form>
	</Menu>
{:else if list.picking && list.picking.id !== "folder"}
	{@const id = list.picking.id}
	<Menu anchor={list.picking.anchor} placement="top-start" width={280} label={id === "project" ? "Add to a project" : "Move to a project"} onclose={() => (list.picking = null)}>
		{#each list.projects as project (project.id)}
			<MenuItem onselect={() => void (id === "project" ? list.toProject(project) : list.moveTo(project))}>
				{#snippet leading()}<Icon name="layers" size={16} class="flex-none text-(--text-2)" />{/snippet}
				<span class="truncate" data-files-target={project.slug}>{project.title}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}

<TagMenu {list} />

{#if list.preview}
	{@const preview = list.preview}
	<!-- A mod's action over several things: what it will run on, then one run for all of them. -->
	<ConfirmDialog title={`${modActionLabel(preview.action)} for ${preview.rows.length} ${preview.rows.length === 1 ? "thing" : "things"}?`} body={`It runs once, with all of them: ${preview.rows.slice(0, 6).map((row) => row.title).join(", ")}${preview.rows.length > 6 ? ` and ${preview.rows.length - 6} more` : ""}. The run shows on the mod's Runs tab.`} confirmLabel="Run" busy={list.running === `mod:${preview.action}`} onconfirm={() => void list.runPreview()} oncancel={() => (list.preview = null)} />
{/if}

{#if list.menu && menuRow}
	{@const row = menuRow}
	{@const close = () => (list.menu = null)}
	{#if actsOnSelection(row.key, { ids: list.picked.map((r) => r.key), actionable: list.actions.length > 0 })}
		<BulkMenu anchor={list.menu.anchor} point={list.menu.point} count={list.picked.length} text={`${list.picked.length} files selected`} actions={list.actions} running={list.running} onaction={(id, anchor) => list.ask(id, anchor)} ondeselect={() => list.selection.toggle(row.key)} onclear={() => list.selection.clear()} onclose={close} />
	{:else if row.nav}
		{@const model = list.navMenu(row)}
		{#if model}
			<NavItemMenu anchor={list.menu.anchor} point={list.menu.point} href={row.href} title={row.title} icon={row.icon} onclose={close} {...model} selected={selected.has(row.key)} onselect={() => list.pick(row, false)} />
		{/if}
	{:else}
		<Menu anchor={list.menu.anchor} point={list.menu.point} placement="bottom-end" width={228} label={`Actions for ${row.title}`} onclose={close}>
			{#if row.path}
				{@const result = fileResult(row.path, row.title)}
				{#each resultActions(result) as action (action.id)}
					<MenuItem onselect={() => (close(), void act(action.id, result, row.href))}><span data-result-action={action.id}>{action.label}</span></MenuItem>
				{/each}
			{:else}
				<MenuItem onselect={() => void goto(row.href)}>Open</MenuItem>
			{/if}
			{#if list.canAddAsContext(row)}
				<MenuItem onselect={() => (close(), list.addAsContext(row))}><span data-add-context>Add as context</span></MenuItem>
			{/if}
			<MenuItem onselect={() => list.copyPath(row)}>Copy path</MenuItem>
			<MenuItem onselect={() => list.togglePin(row)}>{list.isPinned(row) ? "Unpin" : "Pin"}</MenuItem>
			<MenuItem onselect={() => list.pick(row, false)}>{selected.has(row.key) ? "Deselect" : "Select"}</MenuItem>
			{#if list.canEdit}
				<MenuDivider />
				<MenuItem tone="danger" onselect={() => list.remove(row)}>Delete</MenuItem>
			{/if}
		</Menu>
	{/if}
{/if}

