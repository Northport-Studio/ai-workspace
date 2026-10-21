<script lang="ts">
	/*
	 * "Context for this work": everything the agent can read, as one list. Left: the categories (docs, prototypes,
	 * projects, research, repositories, pinned blocks, files) with how many each holds; top: a search and a
	 * "Selected" filter; right: the rows, each a checkbox that is also a drag source. Any dragged item
	 * (a sidebar row, a Files row, a row of this list) can be dropped on the dialog to add it, so nothing has to be
	 * picked by hand. The foot lists what is in the context.
	 */
	import { untrack } from "svelte";
	import { Button, Checkbox, DialogFooter, DialogHeader, Icon, Modal, TextField, dragKinds, refKey, refsOfDrop, setRefDrag, type WorkRef } from "@yard/shared/ui";
	import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { libraryDocsProps } from "#lib/library/nav-props.svelte.ts";
	import { prototypeRows } from "./nav-items.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { CATEGORIES, countsOf, filterItems, withChosen, type CatalogCategory, type CatalogItem } from "./context-catalog.ts";
	import { goalDocIds } from "./goal-docs.ts";
	import { investigationOf } from "./investigations.ts";

	interface Props {
		session: WorkspaceSession;
		title?: string;
		/** What is in the context when it opens. */
		initial: WorkRef[];
		onconfirm: (refs: WorkRef[]) => void;
		onclose: () => void;
	}

	let { session, title = "Context for this work", initial, onconfirm, onclose }: Props = $props();

	const workspace = $derived(session.workspace!);
	const sheets = $derived(session.sheets);
	const sources = $derived(sourcesOf(workspace.id));
	$effect(() => sources.use());
	const files = $derived(chatFilesOf(workspace.id, null));
	$effect(() => files.use());

	let chosen = $state.raw<WorkRef[]>(untrack(() => [...initial]));
	let category = $state<CatalogCategory | "all">("all");
	let query = $state("");
	let onlySelected = $state(false);
	let over = $state(false);

	const has = (ref: WorkRef) => chosen.some((other) => refKey(other) === refKey(ref));
	const toggle = (ref: WorkRef) => (chosen = has(ref) ? chosen.filter((other) => refKey(other) !== refKey(ref)) : [...chosen, ref]);
	const add = (refs: WorkRef[]) => (chosen = [...chosen, ...refs.filter((ref) => !has(ref))]);
	const remove = (ref: WorkRef) => (chosen = chosen.filter((other) => refKey(other) !== refKey(ref)));

	const catalog = $derived.by<CatalogItem[]>(() => {
		const items: CatalogItem[] = [];
		/** Where a doc or prototype is kept, when it is not the workspace's own docs. */
		const where = (home: string | null) => (home ? sheets?.byId(home)?.name : undefined);
		// The docs on screen as they are now (a doc made a moment ago is in), then the rest of the library.
		const open = session.library;
		const openHome = open ? open.library.host.homeId() : undefined;
		// A goal's goal.md is not listed as a doc: it is on its goal's page.
		const seen = goalDocIds(session.goals?.items);
		const docs = [...(open ? libraryDocsProps(open).docs.map((doc) => ({ id: doc.id, title: doc.title, sheetId: openHome ?? null })) : []), ...(sheets?.library.docs ?? [])];
		for (const doc of docs) {
			if (seen.has(doc.id)) continue;
			seen.add(doc.id);
			items.push({ category: "docs", ref: { kind: "doc", id: doc.id, label: doc.title || "Untitled" }, where: where(doc.sheetId) });
		}
		const prototypes = [...(open ? prototypeRows(open, "").map((row) => ({ id: row.id, title: row.title, sheetId: openHome ?? null })) : []), ...(sheets?.library.prototypes ?? [])];
		for (const row of prototypes) {
			if (seen.has(row.id)) continue;
			seen.add(row.id);
			items.push({ category: "prototypes", ref: { kind: "prototype", id: row.id, label: row.title || "Prototype", sheetId: row.sheetId, blockType: "prototype" }, where: where(row.sheetId) });
		}
		for (const sheet of sheets?.investigations ?? []) {
			const item = investigationOf(sheet, sheets);
			if (item) items.push({ category: "research", ref: { kind: "research", id: item.sheetId, label: item.title || "Research" } });
		}
		for (const container of session.containers) items.push({ category: "projects", ref: { kind: "project", id: container.id, label: container.title || container.slug }, kind: container.agentState === "running" ? "Running" : undefined });
		for (const mounted of sources.repos) items.push({ category: "repositories", ref: { kind: "repo", id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName }, where: mounted.repo.fullName });
		for (const entry of session.pinnedIndex.contextual) items.push({ category: "blocks", ref: { kind: "block", id: entry.block.id, label: entry.title, sheetId: entry.sheet.id, blockType: entry.block.type }, where: entry.tab, kind: entry.block.type });
		for (const path of files.paths) items.push({ category: "files", ref: { kind: "file", id: path, path, label: path.split("/").pop() ?? path }, where: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined });
		return withChosen(items, chosen);
	});

	const matching = $derived(filterItems(catalog, query));
	const counts = $derived(countsOf(matching));
	const visibleAll = $derived(matching.filter((item) => (category === "all" || item.category === category) && (!onlySelected || has(item.ref))));
	/** Files can be thousands: show the first rows and ask for a search. */
	const LIMIT = 150;
	const visible = $derived(visibleAll.slice(0, LIMIT));
	const current = $derived(CATEGORIES.find((item) => item.id === category));
	const allOn = $derived(visible.length > 0 && visible.every((item) => has(item.ref)));
	const iconOf = (id: CatalogCategory) => CATEGORIES.find((item) => item.id === id)!.icon;
	const labelOf = (id: CatalogCategory) => CATEGORIES.find((item) => item.id === id)!.label;

	function drop(event: DragEvent) {
		event.preventDefault();
		over = false;
		const refs = refsOfDrop(event.dataTransfer);
		if (refs.length) add(refs);
	}
	const LEFT = "flex min-h-9 w-full min-w-0 items-center gap-2 rounded-control border-none px-2 text-left text-body text-fg max-sm:min-h-11";
</script>

<Modal width={1000} height={660} sheet label={title} onclose={onclose}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={["relative flex min-h-0 flex-1 flex-col", over && "outline outline-2 -outline-offset-2 outline-focus"]}
		data-dialog="context-selector"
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
		<DialogHeader {title} description="Pick from the lists, or drag docs, files, prototypes, projects and research anywhere onto this dialog." />
		<div class="flex flex-none items-center gap-2 border-t border-line px-4 py-2" data-selector-bar>
			<div class="min-w-0 flex-1"><TextField value={query} size="sm" type="search" placeholder="Search by name, canvas or path" oninput={(value) => (query = value)} /></div>
			<Checkbox checked={onlySelected} label="Selected only ({chosen.length})" onchange={() => (onlySelected = !onlySelected)} />
		</div>
		<div class="flex min-h-0 flex-1 border-y border-line max-sm:flex-col">
			<nav aria-label="Categories" class="flex w-[212px] flex-none flex-col gap-0.5 overflow-y-auto border-r border-line p-2 max-sm:max-h-[168px] max-sm:w-full max-sm:border-b max-sm:border-r-0" data-selector-categories>
				<button type="button" class={[LEFT, category === "all" ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={category === "all" ? "true" : undefined} data-selector-category="all" onclick={() => (category = "all")}>
					<Icon name="layers" size={16} class="flex-none text-fg-muted" /><span class="min-w-0 flex-1 truncate">Everything</span><span class="flex-none text-small font-normal text-fg-muted">{matching.length}</span>
				</button>
				{#each CATEGORIES as item (item.id)}
					{@const picked = chosen.filter((ref) => catalog.some((entry) => entry.category === item.id && refKey(entry.ref) === refKey(ref))).length}
					<button type="button" class={[LEFT, category === item.id ? "bg-surface-active font-semibold" : "bg-transparent hover:bg-surface-hover"]} aria-current={category === item.id ? "true" : undefined} data-selector-category={item.id} onclick={() => (category = item.id)}>
						<Icon name={item.icon} size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate">{item.label}</span>
						{#if picked > 0}<span class="flex-none rounded-full bg-accent-subtle px-1.5 text-small font-normal text-fg">{picked}</span>{/if}
						<span class="flex-none text-small font-normal text-fg-muted">{counts[item.id]}</span>
					</button>
				{/each}
			</nav>
			<div class="flex min-h-0 min-w-0 flex-1 flex-col">
				<div class="flex h-10 flex-none items-center gap-2 border-b border-line px-4">
					<h3 class="m-0 min-w-0 flex-1 truncate text-body font-semibold">{current?.label ?? "Everything"}</h3>
					{#if visible.length > 0}
						<span class="flex flex-none" data-selector-all><Button variant="ghost" size="sm" onclick={() => (allOn ? (chosen = chosen.filter((ref) => !visible.some((item) => refKey(item.ref) === refKey(ref)))) : add(visible.map((item) => item.ref)))}>{allOn ? "Clear these" : `Select ${visible.length}`}</Button></span>
					{/if}
				</div>
				<div class="min-h-0 flex-1 overflow-y-auto p-2" data-selector-list>
					{#each visible as item (refKey(item.ref))}
						<div class="flex min-h-11 items-center gap-3 rounded-control px-2 hover:bg-surface-hover" draggable="true" role="listitem" ondragstart={(event) => setRefDrag(event.dataTransfer, item.ref)} data-selector-row={item.ref.id} data-picked={has(item.ref) || undefined}>
							<span class={["min-w-0 flex-1 truncate", item.category === "files" && "font-mono"]}><Checkbox checked={has(item.ref)} label={item.ref.label} onchange={() => toggle(item.ref)} /></span>
							<span class="flex flex-none items-center gap-1 text-small text-fg-muted"><Icon name={iconOf(item.category)} size={14} />{item.kind ?? labelOf(item.category)}</span>
							{#if item.where}<span class="max-w-[200px] flex-none truncate text-small text-fg-muted max-sm:hidden">{item.where}</span>{/if}
						</div>
					{:else}
						<p class="m-0 p-4 text-body text-fg-muted" data-selector-empty>{query ? `Nothing matches “${query}”.` : onlySelected ? "Nothing selected yet." : (current?.empty ?? "Nothing here yet.")}</p>
					{/each}
					{#if visibleAll.length > LIMIT}
						<p class="m-0 p-3 text-small text-fg-muted">Showing {LIMIT} of {visibleAll.length}. Search to narrow the list.</p>
					{/if}
				</div>
			</div>
		</div>
		<DialogFooter justify="between">
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" data-selector-chosen={chosen.length}>
				<span class="text-small text-fg-muted">In context</span>
				{#each chosen as ref (refKey(ref))}
					<span class="inline-flex h-7 min-w-0 max-w-full flex-none items-center gap-1.5 rounded-control border border-line bg-bg-subtle pl-2 pr-1 text-small text-fg" data-selector-chip={ref.id}>
						<Icon name={iconOf(catalog.find((item) => refKey(item.ref) === refKey(ref))?.category ?? "blocks")} size={14} class="flex-none text-fg-muted" />
						<span class="max-w-[180px] truncate">{ref.label}</span>
						<button type="button" aria-label="Remove {ref.label}" class="grid size-5 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:size-7" onclick={() => remove(ref)}><Icon name="close" size={14} /></button>
					</span>
				{:else}
					<span class="text-small text-fg-muted">Nothing yet. Drag things in here.</span>
				{/each}
			</div>
			<div class="flex flex-none items-center gap-2">
				<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
				<span class="flex" data-selector-confirm><Button variant="primary" size="sm" onclick={() => onconfirm(chosen)}>Use {chosen.length} {chosen.length === 1 ? "item" : "items"}</Button></span>
			</div>
		</DialogFooter>
	</div>
</Modal>
