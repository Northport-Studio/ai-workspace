<script lang="ts">
	/*
	 * The one context dialog: "Context for this work" on the request field, "Add blocks" on a project and in the chat's
	 * Attach menu, the context of a project or a question. Left: the categories (docs, prototypes, projects,
	 * research, repositories, blocks, files), named and drawn as the kind registry names them, with how many each holds;
	 * top: a search and a "Selected" filter; right: the rows, each a checkbox that is also a drag source, or for "Blocks"
	 * the places blocks are picked from (`ContextBlocksPane`). With
	 * `only="blocks"` it is that view alone. Any dragged item (a sidebar row, a Files row, a row of this list) can be
	 * dropped on the dialog to add it. The foot lists what is in the context.
	 */
	import { untrack, type Snippet } from "svelte";
	import { ResourceChip, Button, DialogFooter, DialogHeader, Icon, Modal, PickerBar, ResourceRow, dragKinds, refsOfDrop, setRefDrag, type WorkRef } from "@yard/shared/ui";
	import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { BLOCK_KIND } from "#lib/container/project-page.ts";
	import { libraryDocsProps } from "#lib/library/nav-props.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import ContextBlocksPane from "./ContextBlocksPane.svelte";
	import { repoChoice } from "#lib/code/repo-choice.ts";
	import { api, unwrap } from "#lib/api.ts";
	import { CATEGORIES, choiceKey, ContextChoice, countsOf, filterItems, linkItem, MORE_CATEGORIES, withChosen, type CatalogCategory, type CatalogItem } from "./context-dialog.svelte.ts";

	import { investigationOf } from "./investigations.ts";
	import { prototypeRows } from "./nav-items.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		title?: string;
		description?: string;
		/** What is in the context when it opens. */
		initial: WorkRef[];
		/** Only the "Blocks" view: the block picker of a project or a question. */
		only?: "blocks";
		/** Blocks that cannot be picked because they are in already (a project's linked blocks), and what to say on them. */
		taken?: string[];
		takenLabel?: string;
		/** The primary button's words for a count: "Use 4 blocks". */
		confirm?: (count: number) => string;
		busy?: boolean;
		/** Shown between the heading and the lists: what the context is picked for (the request a prototype is asked with). */
		above?: Snippet;
		/** Also feedback and links (a pasted address): what a ticket's "+ Add context" takes. */
		more?: boolean;
		onconfirm: (refs: WorkRef[]) => void;
		onclose: () => void;
	}

	let {
		session,
		title = "Context for this work",
		description,
		initial,
		only,
		taken = [],
		takenLabel = "In project",
		confirm = (count) => `Use ${count} ${count === 1 ? "item" : "items"}`,
		busy = false,
		above,
		more = false,
		onconfirm,
		onclose,
	}: Props = $props();

	const workspace = $derived(session.workspace!);
	const sheets = $derived(session.sheets);
	const sources = $derived(sourcesOf(workspace.id));
	$effect(() => sources.use());
	const files = $derived(chatFilesOf(workspace.id, null));
	$effect(() => files.use());

	/** The open feedback of the workspace, read once when the dialog is asked for it. */
	let feedback = $state.raw<CatalogItem[]>([]); // server-cache: the workspace's open feedback, for `more`
	$effect(() => {
		if (!more) return;
		const ws = workspace.id;
		let gone = false;
		unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws }, query: { kind: "feedback", where: "Status.state:new|seen|in_progress", limit: 200 } } }))
			.then(({ entities }) => {
				if (gone) return;
				feedback = entities.map((entity): CatalogItem => {
					const title = (entity.components.Title?.data as { text?: string } | undefined)?.text;
					const id = entity.id.startsWith("feedback:") ? entity.id : `feedback:${entity.id}`;
					return { category: "feedback", ref: { kind: "entity", id, label: title || "Feedback" } };
				});
			})
			.catch(() => (feedback = []));
		return () => (gone = true);
	});
	const categories = $derived(more ? CATEGORIES : CATEGORIES.filter((item) => !MORE_CATEGORIES.includes(item.id)));

	const choice = untrack(() => new ContextChoice([...initial]));
	const have = $derived(new Set(taken));
	// The blocks view opens on what is on screen: a canvas as itself, else the workspace's library.
	untrack(() => {
		if (!sheets?.loaded) return;
		const onScreen = session.view === "canvas" ? sheets.byId(session.sheetId) : undefined;
		choice.view = onScreen?.id && onScreen.kind !== "tab" && onScreen.kind !== "investigation" ? { kind: "canvas", sheetId: onScreen.id } : { kind: "library", sheetId: onScreen?.kind === "tab" ? onScreen.id : null };
	});
	let category = $state<CatalogCategory | "all">(untrack(() => (only ? "blocks" : "all"))); // ui-state: the category shown, from where the dialog opened
	let query = $state(""); // ui-state: the search field's text
	let onlySelected = $state(false); // ui-state: the filter picked
	let over = $state(false); // ui-state: a drag is over the dialog

	const catalog = $derived.by<CatalogItem[]>(() => {
		const items: CatalogItem[] = [];
		/** Where a doc or prototype is kept, when it is not the workspace's own docs. */
		const where = (home: string | null) => (home ? sheets?.byId(home)?.name : undefined);
		// The docs on screen as they are now (a doc made a moment ago is in), then the rest of the library.
		const open = session.library;
		const openHome = open ? open.library.host.homeId() : undefined;
		const seen = new Set<string>();
		const docs = [...(open ? libraryDocsProps(open).docs.map((doc) => ({ id: doc.id, title: doc.title, sheetId: openHome ?? null })) : []), ...(sheets?.library.docs ?? [])];
		for (const doc of docs) {
			if (seen.has(doc.id)) continue;
			seen.add(doc.id);
			items.push({ category: "docs", ref: { kind: "doc", id: doc.id, label: doc.title || "Untitled", sheetId: doc.sheetId ?? null }, where: where(doc.sheetId) });
		}
		const prototypes = [...(open ? prototypeRows(open, "").map((row) => ({ id: row.id, title: row.title, sheetId: openHome ?? null })) : []), ...(sheets?.library.prototypes ?? [])];
		for (const row of prototypes) {
			if (seen.has(row.id)) continue;
			seen.add(row.id);
			items.push({ category: "prototypes", ref: { kind: "prototype", id: row.id, label: row.title || "Prototype", sheetId: row.sheetId, blockType: "prototype" }, where: where(row.sheetId) });
		}
		for (const sheet of sheets?.investigations ?? []) {
			const item = investigationOf(sheet, sheets);
			if (item) items.push({ category: "research", ref: { kind: "research", id: item.sheetId, label: item.title || "Research project" } });
		}
		for (const container of session.containers) items.push({ category: "projects", ref: { kind: "project", id: container.id, label: container.title || container.slug }, kind: container.agentState === "running" ? "Running" : undefined });
		// Its clone state, where it is not ready: "Cloning 45%", "Could not be cloned" (a project leaves a failed one out).
		for (const mounted of sources.repos) {
			const choice = repoChoice(mounted);
			items.push({ category: "repositories", ref: { kind: "repo", id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName }, where: choice.tone === "danger" ? `${mounted.repo.fullName}: ${choice.reason}` : mounted.repo.fullName, kind: choice.note ?? undefined });
		}
		for (const entry of session.blockIndex.contextual) items.push({ category: "blocks", ref: { kind: "block", id: entry.block.id, label: entry.title, sheetId: entry.sheet.id, blockType: entry.block.type }, where: entry.tab, kind: entry.block.type });
		for (const path of files.paths) items.push({ category: "files", ref: { kind: "file", id: path, path, label: path.split("/").pop() ?? path }, where: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined });
		if (more) items.push(...feedback);
		return withChosen(items, choice.chosen);
	});

	/** A pasted link is a row of its own, whatever the lists hold. */
	const link = $derived(more ? linkItem(query) : null);
	const matching = $derived(link ? withChosen([link, ...filterItems(catalog, query)], []) : filterItems(catalog, query));
	const counts = $derived(countsOf(matching));
	const visibleAll = $derived(matching.filter((item) => (category === "all" || item.category === category || item === link) && (!onlySelected || choice.has(item.ref))));
	/** Files can be thousands: show the first rows and ask for a search. */
	const LIMIT = 150;
	const visible = $derived(visibleAll.slice(0, LIMIT));
	const current = $derived(CATEGORIES.find((item) => item.id === category));
	const allOn = $derived(visible.length > 0 && visible.every((item) => choice.has(item.ref)));
	const iconOf = (id: CatalogCategory) => CATEGORIES.find((item) => item.id === id)!.icon;
	const labelOf = (id: CatalogCategory) => CATEGORIES.find((item) => item.id === id)!.label;
	const categoryOfRef = (ref: WorkRef) => catalog.find((item) => choiceKey(item.ref) === choiceKey(ref))?.category ?? "blocks";

	const count = $derived(choice.chosen.length);
	/** Nothing picked and nothing to clear: the button says what to do instead of "Add 0 blocks". */
	const nothing = $derived(!!only && count === 0 && initial.length === 0);

	function drop(event: DragEvent) {
		event.preventDefault();
		over = false;
		const refs = refsOfDrop(event.dataTransfer);
		if (refs.length) choice.add(refs);
	}
	function confirmAll() {
		onconfirm(choice.chosen);
	}
	const LEFT = "flex min-h-9 w-full min-w-0 items-center gap-2 rounded-control border-none px-2 text-left text-body text-fg max-sm:min-h-11";
</script>

<Modal width={only ? 1080 : 1000} height={660} sheet label={title} onclose={() => !busy && onclose()}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={["relative flex min-h-0 flex-1 flex-col", over && "outline outline-2 -outline-offset-2 outline-accent"]}
		data-dialog={only ? "context-picker" : "context-selector"}
		ondragover={(event) => {
			if (!dragKinds(event.dataTransfer?.types).items) return;
			event.preventDefault();
			over = true;
		}}
		ondragleave={(event) => {
			if (event.currentTarget === event.target) over = false;
		}}
		ondrop={drop}
	>
		<DialogHeader {title} description={description ?? (only ? "Select the blocks the agent should read." : "Pick from the lists, or drag docs, files, prototypes, projects and research anywhere onto this dialog.")} />
		{#if above}<div class="flex-none px-5 pb-3" data-picker-above>{@render above()}</div>{/if}
		<PickerBar {query} placeholder={only ? undefined : "Search by name, canvas or path"} {onlySelected} count={choice.chosen.length} oninput={(value) => (query = value)} ontoggle={() => (onlySelected = !onlySelected)} />
		<div class="flex min-h-0 flex-1 border-y border-line max-sm:flex-col">
			{#if !only}
				<nav aria-label="Categories" class="flex w-[212px] flex-none flex-col gap-0.5 overflow-y-auto border-r border-line p-2 max-sm:max-h-[168px] max-sm:w-full max-sm:border-b max-sm:border-r-0" data-selector-categories>
					<button type="button" class={[LEFT, category === "all" ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={category === "all" ? "true" : undefined} data-selector-category="all" onclick={() => (category = "all")}>
						<Icon name="layers" size={16} class="flex-none text-fg-muted" /><span class="min-w-0 flex-1 truncate">Everything</span><span class="flex-none text-small font-normal text-fg-muted">{matching.length}</span>
					</button>
					{#each categories as item (item.id)}
						{@const picked = choice.chosen.filter((ref) => categoryOfRef(ref) === item.id).length}
						<button type="button" class={[LEFT, category === item.id ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={category === item.id ? "true" : undefined} data-selector-category={item.id} onclick={() => (category = item.id)}>
							<Icon name={item.icon} size={16} class="flex-none text-fg-muted" />
							<span class="min-w-0 flex-1 truncate">{item.label}</span>
							{#if picked > 0}<span class="flex-none rounded-full bg-accent-subtle px-1.5 text-small font-normal text-fg">{picked}</span>{/if}
							{#if item.id !== "blocks"}<span class="flex-none text-small font-normal text-fg-muted">{counts[item.id]}</span>{/if}
						</button>
					{/each}
				</nav>
			{/if}
			{#if category === "blocks"}
				<ContextBlocksPane {session} {choice} {query} {onlySelected} taken={have} {takenLabel} onclearsearch={() => ((query = ""), (onlySelected = false))} />
			{:else}
				<div class="flex min-h-0 min-w-0 flex-1 flex-col">
					<div class="flex h-10 flex-none items-center gap-2 border-b border-line px-4">
						<h3 class="m-0 min-w-0 flex-1 truncate text-body font-semibold">{current?.label ?? "Everything"}</h3>
						{#if visible.length > 0}
							<span class="flex flex-none" data-selector-all><Button variant="ghost" size="sm" onclick={() => (allOn ? choice.remove(visible.map((item) => choiceKey(item.ref))) : choice.add(visible.map((item) => item.ref)))}>{allOn ? "Clear these" : `Select ${visible.length}`}</Button></span>
						{/if}
					</div>
					<div class="min-h-0 flex-1 overflow-y-auto p-2" data-selector-list>
						{#each visible as item (choiceKey(item.ref))}
							<ResourceRow variant="pick" pickMode="checkbox" label={item.ref.label} tag={item.kind ?? labelOf(item.category)} tagIcon={iconOf(item.category)} aside={[item.where].filter((w): w is string => !!w)} picked={choice.has(item.ref)} pickDrag ondragstart={(event) => setRefDrag(event.dataTransfer, item.ref)} data-selector-row={item.ref.id} data-picked={choice.has(item.ref) || undefined} ontoggle={() => choice.toggle(item.ref)} />
						{:else}
							<p class="m-0 p-4 text-body text-fg-muted" data-selector-empty>{query ? `Nothing matches “${query}”.` : onlySelected ? "Nothing selected yet." : (current?.empty ?? "Nothing here yet.")}</p>
						{/each}
						{#if visibleAll.length > LIMIT}
							<p class="m-0 p-3 text-small text-fg-muted">Showing {LIMIT} of {visibleAll.length}. Search to narrow the list.</p>
						{/if}
					</div>
				</div>
			{/if}
		</div>
		<DialogFooter justify="between">
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" data-picker-chosen={choice.chosen.length}>
				{#if choice.chosen.length > 0}<span class="text-small text-fg-muted">In context</span>{/if}
				{#each choice.chosen as ref (choiceKey(ref))}
					{@const block = ref.kind === "block" || ref.kind === "prototype"}
					<ResourceChip label={ref.label} note={block ? (BLOCK_KIND[ref.blockType ?? ""] ?? "Block") : undefined} icon={block ? undefined : iconOf(categoryOfRef(ref))} removable onremove={() => choice.remove([choiceKey(ref)])} class="min-w-0 flex-none" data-picker-chip={choiceKey(ref)} />
				{:else}
					<span class="text-small text-fg-muted" data-picker-none>{only ? "Nothing selected yet. Tick items in a list, or click blocks on a canvas." : "Nothing yet. Drag things in here."}</span>
				{/each}
			</div>
			<div class="flex flex-none items-center gap-2">
				<Button variant="ghost" size="sm" disabled={busy} onclick={onclose}>Cancel</Button>
				<span class="flex" data-picker-confirm={only ? "" : undefined} data-selector-confirm={only ? undefined : ""}><Button variant="primary" size="sm" loading={busy} disabled={nothing} onclick={confirmAll}>{nothing ? "Pick blocks first" : confirm(count)}</Button></span>
			</div>
		</DialogFooter>
	</div>
</Modal>
