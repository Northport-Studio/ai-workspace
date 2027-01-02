<script lang="ts">
	import { Icon, selectionClick, type Selection } from "@yard/shared/ui";
	import { kindOfBundleName } from "@yard/shared/objects";
	import { COLLECTION_WORDS, type CollectionRow, type FilesCollectionKind } from "./collections.ts";
	import { kindWord, type FolderRow } from "./listing.ts";
	import { FILES_DRAG } from "./move-drag.ts";
	import { bundleType, extLabel, iconOf, nameSplit } from "./row-look.ts";

	/**
	 * One of Files' gathered lists (A14): Recent, Starred or Tray, as Pane's tile grid of the files and objects in it,
	 * each tile with the folder it sits in. Click selects (⌘ adds, ⇧ a range; Ask looks at what is selected), the name or
	 * a double-click opens it, and tiles drag onto Items to attach there. Stateless: rows and selection in;
	 * every change goes out (`onremove` for Tray only).
	 */
	let {
		kind,
		rows,
		loading = false,
		selection = { ids: [], anchor: null, cursor: null },
		thumb = () => null,
		onselectionchange = () => {},
		onopen = () => {},
		onvisible = () => {},
		onremove,
	}: {
		kind: FilesCollectionKind;
		rows: CollectionRow[];
		loading?: boolean;
		selection?: Selection;
		/** An image's thumbnail, once there is one. */
		thumb?: (row: CollectionRow) => string | null;
		onselectionchange?: (selection: Selection) => void;
		onopen?: (row: CollectionRow) => void;
		onvisible?: (row: CollectionRow) => void;
		onremove?: (row: CollectionRow) => void;
	} = $props();

	const words = $derived(COLLECTION_WORDS[kind]);
	const order = $derived(rows.map((r) => r.id));
	const when = (at: string) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

	/** The tile's look, as the folder grid's: a bundle by its name's ending. */
	function look(row: CollectionRow): Pick<FolderRow, "bundle" | "dir" | "kind" | "name"> {
		const bundle = kindOfBundleName(row.name) !== null;
		return { bundle, dir: bundle, kind: kindWord(row.name, bundle), name: row.name };
	}

	function check(row: CollectionRow, on: boolean) {
		const ids = on ? order.filter((id) => id === row.id || selection.ids.includes(id)) : selection.ids.filter((id) => id !== row.id);
		onselectionchange({ ids, anchor: row.id, cursor: row.id });
	}

	function dragstart(event: DragEvent, row: CollectionRow) {
		const paths = selection.ids.includes(row.id) ? selection.ids : [row.id];
		event.dataTransfer?.setData(FILES_DRAG, JSON.stringify(paths));
		event.dataTransfer?.setData("text/plain", paths.join("\n"));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = "copyLink";
	}

	function visible(node: HTMLElement, row: CollectionRow) {
		const seen = new IntersectionObserver((entries) => {
			if (entries.some((e) => e.isIntersecting)) {
				onvisible(row);
				seen.disconnect();
			}
		});
		seen.observe(node);
		return { destroy: () => seen.disconnect() };
	}
</script>

<section class="files-collection" data-files-collection={kind} aria-label={words.title}>
	{#if !rows.length}
		<div class="p-empty">
			<div class="p-empty-title">{loading ? "Loading…" : `Nothing in ${words.title}`}</div>
			{#if !loading}<div class="p-empty-text">{words.empty}</div>{/if}
		</div>
	{:else}
		<div class="p-tiles" role="listbox" aria-multiselectable="true" aria-label={words.title} data-files-collection-grid>
			{#each rows as row (row.id)}
				{@const l = look(row)}
				{@const [name, ext] = nameSplit(l)}
				{@const picked = selection.ids.includes(row.id)}
				{@const src = thumb(row)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					class="p-tile"
					class:is-selected={picked}
					role="option"
					aria-selected={picked}
					tabindex="-1"
					draggable="true"
					title={row.id}
					use:visible={row}
					onclick={(e) => onselectionchange(selectionClick(selection, row.id, { shift: e.shiftKey, mod: e.metaKey || e.ctrlKey }, order, true))}
					ondblclick={() => onopen(row)}
					ondragstart={(e) => dragstart(e, row)}
					data-files-collection-tile={row.id}
				>
					<!-- The tile is the option (aria-selected says it): its tick is a picture that toggles it. -->
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
					<span
						class="p-check"
						aria-hidden="true"
						onclick={(e) => {
							e.stopPropagation();
							check(row, !picked);
						}}
					>
						<span class="p-box" class:on={picked}></span>
					</span>
					{#if l.bundle}<span class="p-badge">{l.kind}</span>{/if}
					<div class="p-tile-thumb">
						{#if src}
							<img {src} alt="" loading="lazy" draggable="false" />
						{:else if l.bundle}
							<Icon name={iconOf(l)} class="p-i" />
							<span class="p-bicon" data-type={bundleType(l)}><Icon name={iconOf(l)} size="sm" /></span>
						{:else}
							<Icon name={iconOf(l)} class="p-i" />
						{/if}
						{#if extLabel(l)}<span class="p-tile-ext">{extLabel(l)}</span>{/if}
					</div>
					<a class="p-tile-name" href={row.href} draggable="false" onclick={(e) => e.stopPropagation()}>{name}{#if ext}<span class="p-ext">{ext}</span>{/if}</a>
					<span class="p-tile-meta">
						<span class="p-ell">{row.folder || "Top folder"}</span>
						{#if row.at}<span>·</span>{when(row.at)}{/if}
						{#if onremove}
							<button type="button" class="p-ib xs end" aria-label={`Take ${row.name} out of the tray`} onclick={(e) => (e.stopPropagation(), onremove(row))}><Icon name="x" size="sm" /></button>
						{/if}
					</span>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.files-collection {
		overflow: auto;
		min-height: 0;
		flex: 1;
	}
	.p-tile {
		cursor: default;
		user-select: none;
	}
	.p-tile-name {
		color: inherit;
		text-decoration: none;
		cursor: pointer;
	}
	.p-tile-name:hover {
		text-decoration: underline;
	}
	.p-tile-thumb img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.end {
		margin-left: auto;
	}
</style>
